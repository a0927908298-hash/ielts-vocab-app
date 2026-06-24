/* IELTS 每日單字 — app logic (no backend, all client-side) */

const TOPICS = {
  work:          { emoji: "💼", name: "工作與職場" },
  housing:       { emoji: "🏠", name: "住房與居住" },
  travel:        { emoji: "✈️", name: "旅遊與交通" },
  health:        { emoji: "🩺", name: "健康與生活" },
  environment:   { emoji: "🌱", name: "環境與自然" },
  education:     { emoji: "🎓", name: "教育與學習" },
  technology:    { emoji: "💻", name: "科技與網路" },
  shopping:      { emoji: "🛍️", name: "購物與消費" },
  relationships: { emoji: "🤝", name: "人際關係" },
  finance:       { emoji: "💰", name: "金錢與理財" },
  food:          { emoji: "🍽️", name: "飲食" },
  opinion:       { emoji: "💡", name: "觀點與論述" },
};

const BOX_INTERVALS = [1, 2, 4, 9, 18]; // days, indexed by box level 0..4
const STORAGE_KEY = "ielts_progress_v1";

let WORDS = [];          // full word list, each gets an `id`
let progress = null;     // persisted progress object
let session = null;      // { ids: [...], index: 0, topicMode: bool, newCount, reviewCount }

// ---------- persistence ----------

function loadProgress() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try { return JSON.parse(raw); } catch (e) { /* fall through */ }
  }
  return {
    cards: {},          // id -> { box, due }
    streak: 0,
    lastStudyDate: null,
    dailyGoal: 20,
    reminderTime: "20:00",
    notifEnabled: false,
    deckOrder: null,
  };
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
}

function formatDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(dateStr, n) {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + n);
  return formatDate(d);
}

function today() { return formatDate(new Date()); }

// ---------- data loading ----------

async function loadWords() {
  const res = await fetch("data/words.json");
  const raw = await res.json();
  WORDS = raw.map((w, i) => ({ ...w, id: i }));
}

function ensureDeckOrder() {
  if (progress.deckOrder && progress.deckOrder.length === WORDS.length) return;
  const ids = WORDS.map(w => w.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  progress.deckOrder = ids;
  saveProgress();
}

// ---------- spaced repetition ----------

function cardState(id) {
  return progress.cards[id] || null;
}

function dueIdsToday() {
  const t = today();
  return Object.keys(progress.cards)
    .map(Number)
    .filter(id => progress.cards[id].due <= t);
}

function buildDailySession() {
  ensureDeckOrder();
  const due = dueIdsToday();
  const goal = progress.dailyGoal || 20;
  const newNeeded = Math.max(0, goal - due.length);
  const newIds = [];
  for (const id of progress.deckOrder) {
    if (newIds.length >= newNeeded) break;
    if (!progress.cards[id]) newIds.push(id);
  }
  const ids = [...due, ...newIds];
  shuffleInPlace(ids);
  return { ids, newCount: newIds.length, reviewCount: due.length };
}

function buildTopicSession(topicKey) {
  const ids = WORDS.filter(w => w.t === topicKey).map(w => w.id);
  shuffleInPlace(ids);
  return { ids, newCount: ids.filter(id => !progress.cards[id]).length, reviewCount: 0 };
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function recordAnswer(id, knew) {
  const existing = progress.cards[id] || { box: 0, due: today() };
  let box = existing.box;
  if (knew) box = Math.min(box + 1, BOX_INTERVALS.length - 1);
  else box = 0;
  const interval = BOX_INTERVALS[box];
  progress.cards[id] = { box, due: addDays(today(), interval) };
  saveProgress();
}

function touchStreak() {
  const t = today();
  if (progress.lastStudyDate === t) return;
  const yesterday = addDays(t, -1);
  progress.streak = (progress.lastStudyDate === yesterday) ? progress.streak + 1 : 1;
  progress.lastStudyDate = t;
  saveProgress();
}

function masteredCount(topicKey) {
  return Object.entries(progress.cards).filter(([id, c]) => {
    if (c.box < 4) return false;
    if (!topicKey) return true;
    return WORDS[Number(id)].t === topicKey;
  }).length;
}

// ---------- views ----------

const $ = sel => document.querySelector(sel);
const views = {
  home: $("#view-home"),
  study: $("#view-study"),
  topic: $("#view-topic"),
};

function showView(name) {
  Object.values(views).forEach(v => v.classList.remove("active"));
  views[name].classList.add("active");
}

function renderHome() {
  $("#streakNum").textContent = progress.streak || 0;
  $("#dueNum").textContent = dueIdsToday().length;
  $("#masteredNum").textContent = masteredCount();

  const grid = $("#topicGrid");
  grid.innerHTML = "";
  Object.entries(TOPICS).forEach(([key, info]) => {
    const total = WORDS.filter(w => w.t === key).length;
    const mastered = masteredCount(key);
    const tile = document.createElement("div");
    tile.className = "topic-tile";
    tile.innerHTML = `
      <div class="t-emoji">${info.emoji}</div>
      <div class="t-name">${info.name}</div>
      <div class="t-count">已掌握 ${mastered} / ${total}</div>
    `;
    tile.addEventListener("click", () => openTopic(key));
    grid.appendChild(tile);
  });
}

function openTopic(key) {
  const info = TOPICS[key];
  $("#topicTitle").textContent = `${info.emoji} ${info.name}`;
  const list = $("#topicWordList");
  list.innerHTML = "";
  WORDS.filter(w => w.t === key).forEach(w => {
    const row = document.createElement("div");
    row.className = "word-row";
    row.innerHTML = `
      <div class="w-head">
        <span class="w-word">${w.w}</span>
        <span class="w-pos">${w.p}</span>
      </div>
      <div class="w-zh">${w.z}</div>
      <div class="w-ex">${w.e}</div>
    `;
    list.appendChild(row);
  });
  $("#studyTopicBtn").onclick = () => startSession(buildTopicSession(key));
  showView("topic");
}

// ---------- flashcard study ----------

function startSession(sessionData) {
  if (sessionData.ids.length === 0) {
    alert("這個範圍目前沒有單字可以複習,太棒了!");
    return;
  }
  session = { ...sessionData, index: 0 };
  showView("study");
  renderCard();
}

function renderCard() {
  const id = session.ids[session.index];
  const w = WORDS[id];
  const card = $("#flashcard");
  card.classList.remove("flipped");
  $("#cardTopic").textContent = TOPICS[w.t] ? `${TOPICS[w.t].emoji} ${TOPICS[w.t].name}` : w.t;
  $("#cardWord").textContent = w.w;
  $("#cardPos").textContent = w.p;
  $("#cardZh").textContent = w.z;
  $("#cardExample").textContent = w.e;
  $("#progressText").textContent = `${session.index + 1}/${session.ids.length}`;
  $("#progressFill").style.width = `${(session.index / session.ids.length) * 100}%`;
}

function answerCurrent(knew) {
  const id = session.ids[session.index];
  recordAnswer(id, knew);
  session.index++;
  if (session.index >= session.ids.length) {
    finishSession();
  } else {
    renderCard();
  }
}

function finishSession() {
  touchStreak();
  $("#progressFill").style.width = "100%";
  $("#sessionSummary").textContent =
    `複習了 ${session.ids.length} 個單字(新單字 ${session.newCount} 個)。連續學習 ${progress.streak} 天 🔥`;
  $("#sessionDone").classList.remove("hidden");
  session = null;
}

// ---------- settings ----------

function openSettings() {
  $("#dailyGoal").value = String(progress.dailyGoal || 20);
  $("#reminderTime").value = progress.reminderTime || "20:00";
  $("#notifStatus").textContent = notifStatusText();
  $("#settingsModal").classList.remove("hidden");
}

function notifStatusText() {
  if (!("Notification" in window)) return "此瀏覽器不支援通知功能。";
  if (Notification.permission === "granted" && progress.notifEnabled) return "已開啟每日提醒(App 開啟時偵測)。";
  if (Notification.permission === "denied") return "通知權限被拒絕,請至 Safari 設定中開啟。";
  return "尚未開啟提醒通知。";
}

async function enableNotifications() {
  if (!("Notification" in window)) {
    $("#notifStatus").textContent = "此瀏覽器不支援通知功能。";
    return;
  }
  const perm = await Notification.requestPermission();
  progress.notifEnabled = perm === "granted";
  saveProgress();
  $("#notifStatus").textContent = notifStatusText();
}

function maybeFireReminder() {
  if (!progress.notifEnabled || Notification.permission !== "granted") return;
  if (progress.lastStudyDate === today()) return; // already studied today
  const [h, m] = (progress.reminderTime || "20:00").split(":").map(Number);
  const now = new Date();
  if (now.getHours() < h || (now.getHours() === h && now.getMinutes() < m)) return;
  const lastFired = localStorage.getItem("ielts_last_notif_date");
  if (lastFired === today()) return;
  new Notification("📚 雅思單字提醒", {
    body: "今天還沒複習單字喔,花 3 分鐘背幾個字吧!",
    tag: "ielts-daily-reminder",
  });
  localStorage.setItem("ielts_last_notif_date", today());
}

function resetProgress() {
  if (!confirm("確定要重置所有學習進度嗎?此動作無法復原。")) return;
  progress = loadProgress();
  progress.cards = {};
  progress.streak = 0;
  progress.lastStudyDate = null;
  ensureDeckOrder();
  saveProgress();
  renderHome();
  $("#settingsModal").classList.add("hidden");
}

// ---------- wire up ----------

function bindEvents() {
  $("#settingsBtn").addEventListener("click", openSettings);
  $("#closeSettingsBtn").addEventListener("click", () => $("#settingsModal").classList.add("hidden"));
  $("#dailyGoal").addEventListener("change", e => { progress.dailyGoal = Number(e.target.value); saveProgress(); });
  $("#reminderTime").addEventListener("change", e => { progress.reminderTime = e.target.value; saveProgress(); });
  $("#enableNotifBtn").addEventListener("click", enableNotifications);
  $("#resetProgressBtn").addEventListener("click", resetProgress);

  $("#startStudyBtn").addEventListener("click", () => startSession(buildDailySession()));
  $("#flashcard").addEventListener("click", () => $("#flashcard").classList.toggle("flipped"));
  $("#knowBtn").addEventListener("click", () => answerCurrent(true));
  $("#dontKnowBtn").addEventListener("click", () => answerCurrent(false));
  $("#exitStudyBtn").addEventListener("click", () => { session = null; showView("home"); renderHome(); });

  $("#backFromTopicBtn").addEventListener("click", () => showView("home"));
  $("#closeSummaryBtn").addEventListener("click", () => {
    $("#sessionDone").classList.add("hidden");
    showView("home");
    renderHome();
  });
}

async function init() {
  progress = loadProgress();
  await loadWords();
  ensureDeckOrder();
  bindEvents();
  renderHome();
  maybeFireReminder();
  setInterval(maybeFireReminder, 60 * 1000);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("service-worker.js").catch(() => {});
  }
}

init();
