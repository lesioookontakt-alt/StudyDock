"use strict";

const STORAGE_KEY = "studydock-data-v1";
const DAY = 24 * 60 * 60 * 1000;
const localISO = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
const todayISO = () => localISO();
const makeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const escapeHTML = (value = "") => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);
const blankState = () => ({
  name: "Student", tasks: [], subjects: [], sessions: [], notes: [],
  timer: { workMinutes: 25, breakMinutes: 5, completed: 0 }
});

function loadState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return blankState();
    const parsed = JSON.parse(saved);
    const base = blankState();
    return {
      ...base, ...parsed,
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      subjects: Array.isArray(parsed.subjects) ? parsed.subjects : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      notes: Array.isArray(parsed.notes) ? parsed.notes : [],
      timer: { ...base.timer, ...(parsed.timer || {}) }
    };
  } catch (error) {
    console.error("StudyDock could not load saved data.", error);
    return blankState();
  }
}

let state = loadState();
let activePage = "dashboard";
let taskFilter = "all";
let noteSearch = "";
let timerInterval = null;
let timerRemaining = state.timer.workMinutes * 60;
let timerRunning = false;
let timerMode = "work";

const $ = selector => document.querySelector(selector);
const pageContent = $("#page-content");
const dialog = $("#item-dialog");
const pageNames = { dashboard: "Overview", tasks: "Tasks", study: "Study tracker", focus: "Focus timer", notes: "Notes", statistics: "Statistics" };

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.error("StudyDock could not save data.", error);
    toast("Could not save your changes. Check browser storage settings.");
  }
}
function toast(message) {
  const item = document.createElement("div");
  item.className = "toast";
  item.textContent = message;
  $("#toast-region").append(item);
  window.setTimeout(() => item.remove(), 3000);
}
function formatMinutes(minutes) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hours ? `${hours}h ${mins}m` : `${mins}m`;
}
function dateLabel(date, options = { month: "short", day: "numeric" }) {
  if (!date) return "No deadline";
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, options);
}
function weekDates() {
  const now = new Date();
  const mondayOffset = (now.getDay() + 6) % 7;
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - mondayOffset);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + index);
    return localISO(date);
  });
}
function minutesForDate(date) {
  return state.sessions.filter(session => session.date === date).reduce((sum, session) => sum + Number(session.minutes || 0), 0);
}
function totalStudyMinutes() {
  return state.sessions.reduce((sum, session) => sum + Number(session.minutes || 0), 0);
}
function completedTasks() {
  return state.tasks.filter(task => task.completed).length;
}
function priorityHTML(priority = "low") {
  return `<span class="task-priority"><i class="priority-dot ${escapeHTML(priority)}"></i>${escapeHTML(priority[0].toUpperCase() + priority.slice(1))}</span>`;
}
function emptyState(title, text) {
  return `<div class="empty-state"><strong>${escapeHTML(title)}</strong><span>${escapeHTML(text)}</span></div>`;
}
function panelHeader(title, subtitle = "", action = "") {
  return `<div class="panel-header"><div><h2 class="section-title">${title}</h2>${subtitle ? `<p class="section-subtitle">${subtitle}</p>` : ""}</div>${action}</div>`;
}
function taskRow(task, compact = false) {
  const deadline = task.deadline ? dateLabel(task.deadline) : "No deadline";
  return `<div class="task-row">
    <button class="check-button ${task.completed ? "checked" : ""}" data-action="toggle-task" data-id="${escapeHTML(task.id)}" aria-label="${task.completed ? "Mark incomplete" : "Mark complete"}">${task.completed ? "✓" : ""}</button>
    <div class="task-main"><div class="task-name ${task.completed ? "done" : ""}">${escapeHTML(task.title)}</div><div class="task-meta"><span>${escapeHTML(task.category || "General")}</span><span>·</span><span>${escapeHTML(deadline)}</span></div></div>
    ${compact ? "" : priorityHTML(task.priority)}
    ${compact ? "" : `<div class="row-actions"><button class="row-action" data-action="edit-task" data-id="${escapeHTML(task.id)}" aria-label="Edit task">✎</button><button class="row-action delete" data-action="delete-task" data-id="${escapeHTML(task.id)}" aria-label="Delete task">×</button></div>`}
  </div>`;
}
function weekBars(compact = false) {
  const days = weekDates();
  const values = days.map(minutesForDate);
  const max = Math.max(...values, 60);
  return `<div class="${compact ? "week-bars" : "chart-area"}">${days.map((day, index) => {
    const height = values[index] ? Math.max(7, Math.round(values[index] / max * 100)) : 3;
    const todayClass = day === todayISO() ? "today" : "";
    return `<div class="${compact ? "week-day" : "chart-column"}">${compact ? "" : `<span class="chart-value">${values[index] ? formatMinutes(values[index]) : ""}</span>`}<div class="bar-track"><div class="bar-fill ${todayClass}" style="height:${height}%"></div></div><span>${new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" })}</span></div>`;
  }).join("")}</div>`;
}
function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function renderDashboard() {
  const todayTasks = state.tasks.filter(task => task.deadline === todayISO());
  const pendingToday = todayTasks.filter(task => !task.completed).length;
  const weekTotal = weekDates().reduce((sum, day) => sum + minutesForDate(day), 0);
  const upcoming = state.tasks.filter(task => !task.completed).sort((a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999")).slice(0, 5);
  return `<div class="page-heading"><div><div class="eyebrow">${new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</div><h1>${greeting()}, ${escapeHTML(state.name)} <span aria-hidden="true">✦</span></h1><p>A little progress each day adds up to big results.</p></div><button class="btn btn-primary" data-action="new-task">＋ New task</button></div>
    <div class="stats-strip">
      <article class="card metric-card"><div class="metric-top"><span>Today's study</span><span class="metric-icon">◷</span></div><div class="metric-value">${formatMinutes(minutesForDate(todayISO()))}</div><div class="metric-foot">Time invested today</div></article>
      <article class="card metric-card"><div class="metric-top"><span>Tasks due today</span><span class="metric-icon">☷</span></div><div class="metric-value">${pendingToday}</div><div class="metric-foot">${todayTasks.length - pendingToday} completed</div></article>
      <article class="card metric-card"><div class="metric-top"><span>Focus sessions</span><span class="metric-icon">◎</span></div><div class="metric-value">${state.timer.completed}</div><div class="metric-foot">Sessions completed all-time</div></article>
      <article class="card metric-card"><div class="metric-top"><span>This week</span><span class="metric-icon">↗</span></div><div class="metric-value">${formatMinutes(weekTotal)}</div><div class="metric-foot">Study time this week</div></article>
    </div>
    <div class="dashboard-grid">
      <div class="left-column">
        <section class="card panel">${panelHeader("Upcoming tasks", "Stay on top of what matters", `<button class="text-link" data-page="tasks">View all →</button>`)}
          <div class="task-list">${upcoming.length ? upcoming.map(task => taskRow(task, true)).join("") : emptyState("Nothing on your list yet", "Add a task to give your day some direction.")}</div>
        </section>
        <section class="card panel" style="margin-top:15px">${panelHeader("Study activity", "Your minutes, day by day", `<button class="text-link" data-page="statistics">Details →</button>`)}
          ${weekBars(true)}<div class="study-summary"><span>Weekly total</span><strong>${formatMinutes(weekTotal)}</strong></div>
        </section>
      </div>
      <div class="right-column">
        <section class="card panel">${panelHeader("Quick access", "Pick up where you left off")}
          <div class="quick-grid">
            <button class="quick-card" data-page="focus"><span>◎</span><span>Start focus</span></button>
            <button class="quick-card" data-page="study"><span>◷</span><span>Log study time</span></button>
            <button class="quick-card" data-page="notes"><span>▤</span><span>Write a note</span></button>
            <button class="quick-card" data-page="statistics"><span>▥</span><span>See progress</span></button>
          </div>
        </section>
        <section class="card focus-card" style="margin-top:15px">
          <div class="timer-mode">${timerRunning ? `${timerMode === "work" ? "FOCUS" : "BREAK"} IN PROGRESS` : "READY WHEN YOU ARE"}</div><div class="timer-value">${formatTimer(timerRunning ? timerRemaining : state.timer.workMinutes * 60)}</div>
          <div class="timer-controls"><button class="btn btn-primary" data-page="focus">Open timer</button></div>
          <div class="focus-foot">A focused session is just one click away.</div>
        </section>
        <section class="card panel" style="margin-top:15px">${panelHeader("Your subjects", "", `<button class="text-link" data-page="study">Manage →</button>`)}
          ${state.subjects.length ? state.subjects.slice(0, 4).map(subject => `<div class="study-log"><span class="subject-dot" style="background:${escapeHTML(subject.color || "#9c8bfa")}"></span><div class="log-details"><strong>${escapeHTML(subject.name)}</strong><small>${formatMinutes(state.sessions.filter(s => s.subjectId === subject.id).reduce((sum, s) => sum + s.minutes, 0))} studied</small></div></div>`).join("") : emptyState("No subjects yet", "Add your first subject to track study time.")}
        </section>
      </div>
    </div>`;
}

function renderTasks() {
  const filtered = state.tasks.filter(task => {
    if (taskFilter === "pending") return !task.completed;
    if (taskFilter === "completed") return task.completed;
    if (taskFilter === "high") return task.priority === "high" && !task.completed;
    return true;
  }).sort((a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999"));
  return `<div class="page-heading"><div><div class="eyebrow">Make space for what matters</div><h1>Tasks</h1><p>Plan your work, set priorities, and check things off.</p></div><button class="btn btn-primary" data-action="new-task">＋ Add task</button></div>
    <div class="filters"><select class="filter-select" id="task-filter" aria-label="Filter tasks"><option value="all">All tasks</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="high">High priority</option></select><span class="filter-spacer"></span><span class="tag">${state.tasks.filter(t => !t.completed).length} pending</span><span class="tag">${completedTasks()} done</span></div>
    <section class="card task-table"><div class="task-list">${filtered.length ? filtered.map(task => taskRow(task)).join("") : emptyState("No tasks in this view", "Try another filter or add a new task.")}</div></section>`;
}

function renderStudy() {
  const weekTotal = weekDates().reduce((sum, day) => sum + minutesForDate(day), 0);
  const goal = Number(state.studyGoal || 10);
  const goalPercent = Math.min(100, Math.round(weekTotal / (goal * 60) * 100));
  const logs = [...state.sessions].sort((a, b) => b.createdAt - a.createdAt).slice(0, 8);
  return `<div class="page-heading"><div><div class="eyebrow">Build a rhythm that lasts</div><h1>Study tracker</h1><p>Track your effort and celebrate the consistency.</p></div><button class="btn btn-primary" data-action="log-study">＋ Log study</button></div>
    <div class="stats-strip">
      <article class="card metric-card"><div class="metric-top"><span>Today</span><span class="metric-icon">◷</span></div><div class="metric-value">${formatMinutes(minutesForDate(todayISO()))}</div><div class="metric-foot">Study time logged</div></article>
      <article class="card metric-card"><div class="metric-top"><span>This week</span><span class="metric-icon">↗</span></div><div class="metric-value">${formatMinutes(weekTotal)}</div><div class="metric-foot">${goalPercent}% of weekly goal</div></article>
      <article class="card metric-card"><div class="metric-top"><span>All-time</span><span class="metric-icon">⌁</span></div><div class="metric-value">${formatMinutes(totalStudyMinutes())}</div><div class="metric-foot">${state.sessions.length} study logs</div></article>
      <article class="card metric-card"><div class="metric-top"><span>Weekly goal</span><span class="metric-icon">◎</span></div><div class="metric-value">${goal}h</div><div class="metric-foot"><button class="text-link" data-action="edit-goal">Change goal</button></div></article>
    </div>
    <section class="card panel" style="margin-bottom:15px">${panelHeader("Your subjects", "Set a weekly target for each subject.", `<button class="btn" data-action="new-subject">＋ Add subject</button>`)}
      <div class="subject-grid">${state.subjects.length ? state.subjects.map(subject => {
        const total = state.sessions.filter(s => s.subjectId === subject.id).reduce((sum, s) => sum + s.minutes, 0);
        const thisWeek = state.sessions.filter(s => s.subjectId === subject.id && weekDates().includes(s.date)).reduce((sum, s) => sum + s.minutes, 0);
        const target = Number(subject.goal || 3) * 60;
        const percent = Math.min(100, Math.round(thisWeek / target * 100));
        return `<article class="card subject-card"><div class="subject-card-head"><span class="subject-dot" style="background:${escapeHTML(subject.color || "#9c8bfa")}"></span><button class="row-action delete" data-action="delete-subject" data-id="${escapeHTML(subject.id)}" aria-label="Delete subject">×</button></div><h3 class="subject-name">${escapeHTML(subject.name)}</h3><div class="subject-total">${formatMinutes(total)}</div><div class="subject-small">total study time</div><div class="progress-track"><div class="progress-fill" style="width:${percent}%;background:${escapeHTML(subject.color || "#9c8bfa")}"></div></div><div class="subject-foot"><span>${formatMinutes(thisWeek)} this week</span><span>${subject.goal || 3}h goal</span></div></article>`;
      }).join("") : `<div class="empty-state">${emptyState("Your study starts here", "Add a subject to organize your sessions.")}</div>`}</div>
    </section>
    <section class="card panel">${panelHeader("Recent study history", "Your latest logged sessions.")}<div>${logs.length ? logs.map(session => {
      const subject = state.subjects.find(item => item.id === session.subjectId);
      return `<div class="study-log"><div class="log-date">${new Date(`${session.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</div><div class="log-details"><strong>${escapeHTML(subject?.name || "Unassigned")}</strong><small>${escapeHTML(session.note || "Study session")}</small></div><span class="log-duration">${formatMinutes(session.minutes)}</span><button class="row-action delete" data-action="delete-session" data-id="${escapeHTML(session.id)}" aria-label="Delete study log">×</button></div>`;
    }).join("") : emptyState("No study sessions logged", "Log time manually or finish a focus timer session.")}</div></section>`;
}

function formatTimer(seconds) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
function renderFocus() {
  const minutes = timerMode === "work" ? state.timer.workMinutes : state.timer.breakMinutes;
  return `<div class="page-heading"><div><div class="eyebrow">Protect your attention</div><h1>Focus timer</h1><p>Work in calm, intentional intervals. Your finished sessions are logged automatically.</p></div></div>
    <div class="dashboard-grid">
      <section class="card focus-card" style="padding:40px 20px">
        <div class="filters" style="justify-content:center;margin-bottom:26px"><button class="btn ${timerMode === "work" ? "btn-primary" : ""}" data-action="timer-mode" data-mode="work">Focus</button><button class="btn ${timerMode === "break" ? "btn-primary" : ""}" data-action="timer-mode" data-mode="break">Break</button></div>
        <div class="timer-mode">${timerMode === "work" ? "TIME TO FOCUS" : "TAKE A BREATHER"}</div><div class="timer-value" id="timer-display">${formatTimer(timerRemaining)}</div>
        <div class="timer-controls"><button class="btn btn-primary" id="timer-start">${timerRunning ? "Pause" : "Start focus"}</button><button class="btn" data-action="timer-reset">Reset</button></div>
        <div class="focus-foot">${timerMode === "work" ? `${minutes} minute focus interval` : `${minutes} minute break interval`}</div>
      </section>
      <div>
        <section class="card panel">${panelHeader("Session settings", "Choose durations that suit your routine.")}
          <form id="timer-settings" class="form-grid"><div class="field"><label for="work-duration">Focus duration (minutes)</label><input id="work-duration" name="workMinutes" type="number" min="1" max="180" value="${state.timer.workMinutes}" required></div><div class="field"><label for="break-duration">Break duration (minutes)</label><input id="break-duration" name="breakMinutes" type="number" min="1" max="60" value="${state.timer.breakMinutes}" required></div><button class="btn" type="submit">Save durations</button></form>
        </section>
        <section class="card panel" style="margin-top:15px">${panelHeader("Your focus", "Consistency matters more than a perfect streak.")}<div class="metric-value">${state.timer.completed}</div><div class="metric-foot">completed focus sessions</div><div class="study-summary"><span>Tracked focus time</span><strong>${formatMinutes(state.sessions.filter(s => s.source === "focus").reduce((sum, s) => sum + s.minutes, 0))}</strong></div></section>
      </div>
    </div>`;
}

function renderNotes() {
  const notes = state.notes.filter(note => `${note.title} ${note.body} ${note.category || ""}`.toLowerCase().includes(noteSearch.toLowerCase())).sort((a, b) => b.updatedAt - a.updatedAt);
  return `<div class="page-heading"><div><div class="eyebrow">Keep your ideas close</div><h1>Notes</h1><p>Quick thoughts, class notes, and things worth remembering.</p></div><button class="btn btn-primary" data-action="new-note">＋ New note</button></div>
    <div class="filters"><input class="search-input" id="note-search" type="search" placeholder="Search your notes..." value="${escapeHTML(noteSearch)}" aria-label="Search notes"><span class="filter-spacer"></span><span class="tag">${state.notes.length} notes</span></div>
    <div class="notes-grid">${notes.length ? notes.map(note => `<article class="card note-card" data-action="edit-note" data-id="${escapeHTML(note.id)}" tabindex="0" role="button" aria-label="Edit note: ${escapeHTML(note.title)}"><div class="note-top"><span>${escapeHTML(note.category || "Uncategorized")}</span><button class="row-action delete" data-action="delete-note" data-id="${escapeHTML(note.id)}" aria-label="Delete note">×</button></div><h3>${escapeHTML(note.title)}</h3><div class="note-preview">${escapeHTML(note.body)}</div><small>Updated ${dateLabel(localISO(new Date(note.updatedAt)), { month: "short", day: "numeric" })}</small></article>`).join("") : emptyState(noteSearch ? "No matching notes" : "A clean page", noteSearch ? "Try another search phrase." : "Create a note to capture an idea.")}</div>`;
}

function renderStatistics() {
  const weekTotal = weekDates().reduce((sum, day) => sum + minutesForDate(day), 0);
  const activeDays = new Set(state.sessions.map(session => session.date)).size;
  const subjectTotals = state.subjects.map(subject => ({
    name: subject.name,
    minutes: state.sessions.filter(session => session.subjectId === subject.id).reduce((sum, session) => sum + session.minutes, 0)
  })).sort((a, b) => b.minutes - a.minutes);
  return `<div class="page-heading"><div><div class="eyebrow">Small steps, visible progress</div><h1>Statistics</h1><p>A clear look at how you have been spending your study time.</p></div></div>
    <div class="stats-strip">
      <article class="card metric-card"><div class="metric-top"><span>Total study time</span><span class="metric-icon">◷</span></div><div class="metric-value">${formatMinutes(totalStudyMinutes())}</div><div class="metric-foot">Across all your subjects</div></article>
      <article class="card metric-card"><div class="metric-top"><span>Tasks completed</span><span class="metric-icon">☷</span></div><div class="metric-value">${completedTasks()}</div><div class="metric-foot">Of ${state.tasks.length} total tasks</div></article>
      <article class="card metric-card"><div class="metric-top"><span>Focus sessions</span><span class="metric-icon">◎</span></div><div class="metric-value">${state.timer.completed}</div><div class="metric-foot">Completed work intervals</div></article>
      <article class="card metric-card"><div class="metric-top"><span>Days studied</span><span class="metric-icon">✦</span></div><div class="metric-value">${activeDays}</div><div class="metric-foot">Unique days with a log</div></article>
    </div>
    <div class="stats-grid">
      <section class="card panel">${panelHeader("Study time this week", `${formatMinutes(weekTotal)} across the last 7 days`)}${weekBars(false)}</section>
      <section class="card panel">${panelHeader("By the numbers", "Your productivity at a glance")}<div class="stat-list"><div class="stat-list-item"><span>Today</span><strong>${formatMinutes(minutesForDate(todayISO()))}</strong></div><div class="stat-list-item"><span>This week</span><strong>${formatMinutes(weekTotal)}</strong></div><div class="stat-list-item"><span>Study logs</span><strong>${state.sessions.length}</strong></div><div class="stat-list-item"><span>Notes created</span><strong>${state.notes.length}</strong></div><div class="stat-list-item"><span>Subjects tracked</span><strong>${state.subjects.length}</strong></div></div></section>
    </div>
    <div class="recent-activity"><section class="card panel">${panelHeader("Subject breakdown", "Where your study time goes.")}<div class="stat-list">${subjectTotals.length ? subjectTotals.map(item => `<div class="stat-list-item"><span>${escapeHTML(item.name)}</span><strong>${formatMinutes(item.minutes)}</strong></div>`).join("") : emptyState("No subject data yet", "Add subjects and log study sessions.")}</div></section><section class="card panel">${panelHeader("Keep it going", "Your work adds up.")}<div class="empty-state"><strong>${weekTotal ? "You're building momentum." : "Your next session starts it all."}</strong><span>${weekTotal ? `You have studied ${formatMinutes(weekTotal)} this week. Keep showing up.` : "Start a focus session or log study time to see your progress here."}</span><button class="btn" data-page="focus">Go to focus timer</button></div></section></div>`;
}

const renderers = { dashboard: renderDashboard, tasks: renderTasks, study: renderStudy, focus: renderFocus, notes: renderNotes, statistics: renderStatistics };
function render() {
  $("#page-title").textContent = pageNames[activePage];
  document.title = `${pageNames[activePage]} — StudyDock`;
  document.querySelectorAll(".nav-link").forEach(link => link.classList.toggle("active", link.dataset.page === activePage));
  $("#nav-task-count").textContent = state.tasks.filter(task => !task.completed).length;
  $("#user-name").textContent = state.name;
  $("#user-avatar").textContent = state.name.charAt(0).toUpperCase();
  $("#top-avatar").textContent = state.name.charAt(0).toUpperCase();
  $("#top-date").textContent = new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" });
  pageContent.innerHTML = renderers[activePage]();
  const filter = $("#task-filter");
  if (filter) filter.value = taskFilter;
}

function openDialog(title, subtitle, content, submitLabel = "Save") {
  dialog.innerHTML = `<form method="dialog" class="modal-content" id="modal-form"><div class="modal-head"><div><h2>${title}</h2><p>${subtitle}</p></div><button class="modal-close" type="button" data-action="close-dialog" aria-label="Close">×</button></div>${content}<div class="modal-actions"><span class="modal-actions-left"></span><div class="modal-actions-right"><button class="btn" type="button" data-action="close-dialog">Cancel</button><button class="btn btn-primary" type="submit">${submitLabel}</button></div></div></form>`;
  dialog.showModal();
}
function closeDialog() { if (dialog.open) dialog.close(); }
function field(label, name, value = "", type = "text", extra = "") {
  return `<div class="field"><label for="field-${name}">${label}</label><input id="field-${name}" name="${name}" type="${type}" value="${escapeHTML(value)}" ${extra}></div>`;
}
function taskForm(task = {}) {
  openDialog(task.id ? "Edit task" : "Create a task", "Give it a title and decide what matters most.", `<div class="form-grid">${field("Task title", "title", task.title || "", "text", 'placeholder="e.g. Review lecture notes" required maxlength="100"')}<div class="form-two">${field("Due date", "deadline", task.deadline || "", "date")}<div class="field"><label for="field-priority">Priority</label><select id="field-priority" name="priority"><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></div></div>${field("Category", "category", task.category || "", "text", 'placeholder="e.g. Coursework" maxlength="40"')}</div>`);
  $("#field-priority").value = task.priority || "medium";
  $("#modal-form").addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get("title") || "").trim();
    if (!title) return toast("Please enter a task title.");
    if (task.id) Object.assign(state.tasks.find(item => item.id === task.id), { title, deadline: data.get("deadline"), priority: data.get("priority"), category: String(data.get("category") || "").trim() || "General" });
    else state.tasks.push({ id: makeId(), title, deadline: data.get("deadline"), priority: data.get("priority"), category: String(data.get("category") || "").trim() || "General", completed: false, createdAt: Date.now() });
    saveState(); closeDialog(); render(); toast(task.id ? "Task updated." : "Task added.");
  });
}
function subjectForm() {
  openDialog("Add a subject", "Organize your time around the things you're learning.", `<div class="form-grid">${field("Subject name", "name", "", "text", 'placeholder="e.g. Biology" required maxlength="50"')}<div class="form-two">${field("Weekly goal (hours)", "goal", "3", "number", 'min="1" max="80" required')}<div class="field"><label for="field-color">Color</label><input id="field-color" name="color" type="color" value="#9c8bfa"></div></div></div>`);
  $("#modal-form").addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") || "").trim();
    const goal = Number(data.get("goal"));
    if (!name || !Number.isInteger(goal) || goal < 1 || goal > 80) return toast("Enter a name and a weekly goal from 1 to 80 hours.");
    if (state.subjects.some(subject => subject.name.toLowerCase() === name.toLowerCase())) return toast("That subject already exists.");
    state.subjects.push({ id: makeId(), name, goal, color: data.get("color") });
    saveState(); closeDialog(); render(); toast("Subject added.");
  });
}
function studyForm() {
  const options = state.subjects.map(subject => `<option value="${escapeHTML(subject.id)}">${escapeHTML(subject.name)}</option>`).join("");
  openDialog("Log study time", "Record time spent learning, even without a timer.", `<div class="form-grid">${state.subjects.length ? `<div class="field"><label for="field-subjectId">Subject</label><select id="field-subjectId" name="subjectId" required>${options}</select></div>` : `<p class="section-subtitle">No subjects yet. You can still add a general study session.</p>`}<div class="form-two">${field("Duration (minutes)", "minutes", "30", "number", 'min="1" max="1440" required')}${field("Date", "date", todayISO(), "date", "required")}</div>${field("What did you work on?", "note", "", "text", 'placeholder="Optional" maxlength="120"')}</div>`);
  $("#modal-form").addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const minutes = Number(data.get("minutes"));
    const date = String(data.get("date") || "");
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440 || !date) return toast("Enter a duration from 1 to 1440 minutes and a date.");
    state.sessions.push({ id: makeId(), subjectId: String(data.get("subjectId") || ""), minutes, date, note: String(data.get("note") || "").trim(), source: "manual", createdAt: Date.now() });
    saveState(); closeDialog(); render(); toast("Study time logged.");
  });
}
function noteForm(note = {}) {
  openDialog(note.id ? "Edit note" : "Create a note", "Your thoughts are saved locally on this device.", `<div class="form-grid">${field("Title", "title", note.title || "", "text", 'placeholder="A useful title" maxlength="100" required')}${field("Subject or category", "category", note.category || "", "text", 'placeholder="e.g. Biology" maxlength="50"')}<div class="field"><label for="field-body">Note</label><textarea id="field-body" name="body" placeholder="Write something worth remembering..." maxlength="10000" required>${escapeHTML(note.body || "")}</textarea></div></div>`);
  $("#modal-form").addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get("title") || "").trim();
    const body = String(data.get("body") || "").trim();
    if (!title || !body) return toast("Add a title and some note content.");
    if (note.id) Object.assign(state.notes.find(item => item.id === note.id), { title, body, category: String(data.get("category") || "").trim(), updatedAt: Date.now() });
    else state.notes.push({ id: makeId(), title, body, category: String(data.get("category") || "").trim(), updatedAt: Date.now() });
    saveState(); closeDialog(); render(); toast(note.id ? "Note updated." : "Note saved.");
  });
}
function confirmAction(message, callback) {
  openDialog("Are you sure?", message, `<p class="section-subtitle">This can't be undone.</p>`, "Delete");
  const form = $("#modal-form");
  form.querySelector(".btn-primary").classList.add("btn-danger");
  form.addEventListener("submit", event => { event.preventDefault(); callback(); closeDialog(); saveState(); render(); });
}

function switchPage(page) {
  if (!renderers[page]) return;
  activePage = page;
  $("#sidebar").classList.remove("open");
  render();
  pageContent.focus({ preventScroll: true });
}
function toggleTask(id) {
  const task = state.tasks.find(item => item.id === id);
  if (!task) return;
  task.completed = !task.completed;
  task.completedAt = task.completed ? Date.now() : null;
  saveState(); render();
}
function handleAction(action, id, element) {
  if (action === "new-task") taskForm();
  if (action === "edit-task") { const task = state.tasks.find(item => item.id === id); if (task) taskForm(task); }
  if (action === "toggle-task") toggleTask(id);
  if (action === "delete-task") confirmAction("Delete this task?", () => { state.tasks = state.tasks.filter(task => task.id !== id); });
  if (action === "new-subject") subjectForm();
  if (action === "delete-subject") confirmAction("Delete this subject? Existing study logs will remain but become unassigned.", () => { state.subjects = state.subjects.filter(subject => subject.id !== id); });
  if (action === "log-study") studyForm();
  if (action === "delete-session") confirmAction("Delete this study log?", () => { state.sessions = state.sessions.filter(session => session.id !== id); });
  if (action === "new-note") noteForm();
  if (action === "edit-note" && !element.closest(".row-action")) { const note = state.notes.find(item => item.id === id); if (note) noteForm(note); }
  if (action === "delete-note") confirmAction("Delete this note?", () => { state.notes = state.notes.filter(note => note.id !== id); });
  if (action === "close-dialog") closeDialog();
  if (action === "timer-reset") resetTimer();
  if (action === "timer-mode") changeTimerMode(element.dataset.mode);
  if (action === "edit-goal") {
    openDialog("Weekly study goal", "Set a goal that feels ambitious and achievable.", `${field("Hours per week", "goal", state.studyGoal || 10, "number", 'min="1" max="100" required')}`);
    $("#modal-form").addEventListener("submit", e => {
      e.preventDefault(); const goal = Number(new FormData(e.currentTarget).get("goal"));
      if (!Number.isInteger(goal) || goal < 1 || goal > 100) return toast("Choose a weekly goal from 1 to 100 hours.");
      state.studyGoal = goal; saveState(); closeDialog(); render();
    });
  }
}

function changeTimerMode(mode) {
  if (mode !== "work" && mode !== "break") return;
  stopTimer();
  timerMode = mode;
  timerRemaining = (mode === "work" ? state.timer.workMinutes : state.timer.breakMinutes) * 60;
  render();
}
function resetTimer() {
  stopTimer();
  timerRemaining = (timerMode === "work" ? state.timer.workMinutes : state.timer.breakMinutes) * 60;
  render();
}
function stopTimer() {
  if (timerInterval) window.clearInterval(timerInterval);
  timerInterval = null;
  timerRunning = false;
}
function startTimer() {
  if (timerRunning) { stopTimer(); render(); return; }
  timerRunning = true;
  $("#timer-start").textContent = "Pause";
  timerInterval = window.setInterval(() => {
    timerRemaining -= 1;
    const display = $("#timer-display");
    if (display) display.textContent = formatTimer(timerRemaining);
    if (timerRemaining <= 0) completeTimer();
  }, 1000);
}
function completeTimer() {
  stopTimer();
  if (timerMode === "work") {
    state.timer.completed += 1;
    state.sessions.push({ id: makeId(), subjectId: "", minutes: state.timer.workMinutes, date: todayISO(), note: "Focus timer session", source: "focus", createdAt: Date.now() });
    toast("Focus session complete. Take a well-earned break!");
    try { if ("Notification" in window && Notification.permission === "granted") new Notification("StudyDock", { body: "Focus session complete. Time for a break." }); } catch (error) { console.error("Could not show timer notification.", error); }
    timerMode = "break";
    timerRemaining = state.timer.breakMinutes * 60;
  } else {
    toast("Break complete. Ready for another focus session?");
    timerMode = "work";
    timerRemaining = state.timer.workMinutes * 60;
  }
  saveState(); render();
}

document.addEventListener("click", event => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) { event.preventDefault(); switchPage(pageButton.dataset.page); return; }
  const actionElement = event.target.closest("[data-action]");
  if (actionElement) {
    event.stopPropagation();
    handleAction(actionElement.dataset.action, actionElement.dataset.id, actionElement);
    return;
  }
  if (event.target.closest("#timer-start")) startTimer();
  if (event.target.closest("#edit-name, #top-avatar")) {
    const name = window.prompt("What should StudyDock call you?", state.name);
    if (name !== null && name.trim()) { state.name = name.trim().slice(0, 40); saveState(); render(); }
  }
});
document.addEventListener("submit", event => {
  if (event.target.id !== "timer-settings") return;
  event.preventDefault();
  const data = new FormData(event.target);
  const workMinutes = Number(data.get("workMinutes"));
  const breakMinutes = Number(data.get("breakMinutes"));
  if (!Number.isInteger(workMinutes) || workMinutes < 1 || workMinutes > 180 || !Number.isInteger(breakMinutes) || breakMinutes < 1 || breakMinutes > 60) return toast("Focus must be 1–180 min and break 1–60 min.");
  state.timer.workMinutes = workMinutes; state.timer.breakMinutes = breakMinutes;
  resetTimer(); saveState(); render(); toast("Timer durations saved.");
});
document.addEventListener("change", event => {
  if (event.target.id === "task-filter") { taskFilter = event.target.value; render(); }
});
document.addEventListener("input", event => {
  if (event.target.id === "note-search") { noteSearch = event.target.value; const cursor = event.target.selectionStart; render(); const replacement = $("#note-search"); replacement.focus(); replacement.setSelectionRange(cursor, cursor); }
});
document.addEventListener("keydown", event => {
  if (event.target.matches(".note-card") && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); const note = state.notes.find(item => item.id === event.target.dataset.id); if (note) noteForm(note); }
});
$("#menu-button").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
dialog.addEventListener("click", event => { if (event.target === dialog) closeDialog(); });
document.addEventListener("visibilitychange", () => {
  if (document.hidden && timerRunning) {
    const title = document.title;
    document.title = `Focus in progress — ${title}`;
    window.setTimeout(() => { if (document.title.startsWith("Focus in progress")) document.title = `${pageNames[activePage]} — StudyDock`; }, 2000);
  }
});

render();
