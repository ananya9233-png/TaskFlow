if (!localStorage.token) location.replace("index.html");
const $ = (id) => document.getElementById(id),
  user = JSON.parse(localStorage.user || "{}"),
  key = "flow-" + user.id;
const prefs = JSON.parse(localStorage.getItem(key) || "{}");
const save = () => localStorage.setItem(key, JSON.stringify(prefs));
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt() + ";");
const dialog = document.querySelector("dialog"),
  form = $("editor");
const pages = {
  Dashboard: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  "My tasks": "M3 6l2 2 4-4 M12 6h9 M3 13l2 2 4-4 M12 13h9 M4 20h4 M12 20h9",
  Calendar: "M3 5h18v16H3z M3 10h18 M8 3v4 M16 3v4 M8 14h1 M14 14h1 M8 17h1",
  Board: "M3 4h18v16H3z M8 8v8 M12 8v4 M16 8v6",
  Analytics: "M3 3v18h18 M8 16v-4 M13 16V5 M18 16V9",
  Focus: "M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 13V8 M10 1h4 M18 6l2-2",
  Trash: "M3 6h18 M6 6l1 15h10l1-15 M9 6V3h6v3 M10 10v7 M14 10v7",
};
const states = { todo: "To do", doing: "In progress", done: "Done" },
  cats = ["College", "Coding", "Personal", "Work"];
const dateKey = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
const today = () => dateKey(new Date());
function plus(day, n) {
  const d = new Date(day + "T12:00");
  d.setDate(d.getDate() + n);
  return dateKey(d);
}
const stamp = (v) => new Date(v?._seconds != null ? v._seconds * 1000 : v);
const dateLabel = (d) =>
  new Date(d + "T12:00").toLocaleDateString("en", {
    day: "numeric",
    month: "short",
  });
const btn = (act, label, val = "", css = "") =>
  '<button type="button" class="' +
  css +
  '" data-act="' +
  act +
  '" data-val="' +
  esc(val) +
  '">' +
  label +
  "</button>";
const opts = (values, selected) =>
  Object.entries(values)
    .map(
      ([k, v]) =>
        '<option value="' +
        esc(k) +
        '" ' +
        (selected === k ? "selected" : "") +
        ">" +
        esc(v) +
        "</option>",
    )
    .join("");
const priority = { high: "High", medium: "Medium", low: "Low" };
let tasks = [],
  page = "Dashboard",
  category = "",
  search = "",
  filter = "",
  rank = "",
  month = today().slice(0, 7) + "-01",
  features = {},
  notice,
  editId,
  parts = [],
  plan = [],
  period = 7;
function toast(msg) {
  clearTimeout(notice);
  $("toast").textContent = msg;
  $("toast").hidden = false;
  notice = setTimeout(() => ($("toast").hidden = true), 4500);
}
function fail(e) {
  if (dialog.open && $("error")) $("error").textContent = e.message;
  else toast(e.message);
}
function modal(title, html, submit, fn) {
  form.innerHTML =
    '<div class="line"><h2>' +
    esc(title) +
    '</h2><div class="spacer"></div>' +
    btn("close", "×") +
    "</div>" +
    html +
    '<p id="error" role="alert"></p>' +
    (submit ? '<button class="primary">' + submit + "</button>" : "");
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (form.dataset.busy) return;
    form.dataset.busy = "yes";
    const button = e.submitter || form.querySelector(".primary");
    const original = button?.textContent;
    if (button) {
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      button.textContent =
        title === "Plan a goal" ? "Preparing plan..." : "Saving...";
    }
    $("error").textContent = "";
    try {
      await fn?.(new FormData(form));
    } catch (err) {
      fail(err);
    } finally {
      delete form.dataset.busy;
      if (button) {
        button.disabled = false;
        button.removeAttribute("aria-busy");
        button.textContent = original;
      }
    }
  };
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  dialog.classList.toggle("review", !!form.querySelector(".daily-title"));
  for (const el of form.querySelectorAll(".daily-title")) {
    el.oninput = () => {
      el.style.height = "auto";
      el.style.height = el.scrollHeight + 2 + "px";
    };
    el.oninput();
  }
}
const active = () => tasks.filter((t) => !t.deleted);
async function load() {
  tasks = (await request("/tasks")).tasks
    .map((t) => ({
      ...t,
      status: t.status || (t.completed ? "done" : "todo"),
      date: t.dueDate ? stamp(t.dueDate).toISOString().slice(0, 10) : "",
      subtasks: t.subtasks || [],
    }))
    .sort(
      (a, b) =>
        Number(a.completed) - Number(b.completed) ||
        (a.date || "z").localeCompare(b.date || "z") ||
        stamp(b.createdAt) - stamp(a.createdAt),
    );
  render();
}
function go(next, cat = "") {
  page = next;
  category = cat;
  filter = rank = search = "";
  document.body.classList.remove("open");
  render();
}
function render() {
  const a = active(),
    done = a.filter((t) => t.completed).length,
    due = a.filter((t) => !t.completed && t.date && t.date <= today());
  document.body.classList.toggle("dark", !!prefs.dark);
  const name = prefs.name || user.name || "Friend";
  $("avatar").innerHTML = prefs.photo
    ? '<img alt="Profile" src="' + esc(prefs.photo) + '">'
    : esc(name[0].toUpperCase());
  $("today").textContent = new Date().toLocaleDateString("en", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  $("bell").textContent = "Due · " + due.length;
  document.querySelector("nav").innerHTML = Object.entries(pages)
    .map(([p, i]) =>
      btn(
        "go",
        '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
          i +
          '"/></svg>' +
          p,
        p,
        page === p && !category ? "selected" : "",
      ),
    )
    .join("");
  $("cats").innerHTML = cats
    .map((c) =>
      btn("category", "<em></em>" + c, c, category === c ? "selected" : ""),
    )
    .join("");
  const home = page === "Dashboard",
    hour = new Date().getHours();
  $("title").textContent = home
    ? "Good " +
      (hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening") +
      ", " +
      name.split(" ")[0] +
      "!"
    : category || page;
  $("subtitle").textContent = home
    ? due.length
      ? due.length + " pending today or overdue."
      : "You’re all caught up on deadlines today."
    : "Your workspace  /  " + page;
  let html = "";
  if (home) {
    const pct = a.length ? Math.round((done * 100) / a.length) : 0;
    html =
      '<div class="stats">' +
      [
        ["All tasks", a.length, ""],
        ["Pending", a.length - done, "pending"],
        ["Completed", done, "done"],
      ]
        .map(([l, n, f]) =>
          btn(
            "filter",
            "<span>" + l + "</span><strong>" + n + "</strong>",
            f,
            "stat",
          ),
        )
        .join("") +
      '<div class="progress"><div style="--pct:' +
      pct +
      '%"><b>' +
      pct +
      "%</b></div><span>Overall progress<br><strong>" +
      streak() +
      "-day streak</strong></span></div></div>";
  }
  if (home || page === "My tasks" || page === "Trash" || page === "Board") {
    html +=
      '<div class="tools"><input placeholder="Search tasks…" aria-label="Search tasks" id="search" value="' +
      esc(search) +
      '">' +
      (page === "Board"
        ? ""
        : '<select id="filter" aria-label="Status">' +
          opts({ "": "All statuses", pending: "Pending", ...states }, filter) +
          "</select>") +
      '<select id="rank" aria-label="Priority">' +
      opts({ "": "All priorities", ...priority }, rank) +
      '</select></div><div id="list"></div>';
  } else if (page === "Calendar") html = calendar();
  else if (page === "Analytics") html = analytics();
  else html = focusView();
  $("view").innerHTML = html;
  if ($("list")) {
    for (const id of ["search", "filter", "rank"])
      if ($(id))
        $(id).oninput = () => {
          search = $("search").value;
          filter = $("filter")?.value || "";
          rank = $("rank").value;
          list();
        };
    list();
  }
  tick();
}
function list() {
  const items = tasks.filter(
    (t) =>
      !!t.deleted === (page === "Trash") &&
      (!category || t.category === category) &&
      (!filter ||
        filter === t.status ||
        (filter === "pending" && !t.completed)) &&
      (!rank || rank === t.priority) &&
      (t.title + " " + t.description)
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const empty =
    '<div class="empty"><i>✓</i><h2>' +
    (page === "Trash"
      ? "Trash is empty"
      : search || filter || rank
        ? "No matching tasks"
        : "A fresh start") +
    "</h2>" +
    (page === "Trash"
      ? "Deleted tasks will appear here."
      : btn("add", "＋ Create a task", "", "soft")) +
    "</div>";
  $("list").innerHTML =
    page === "Board"
      ? '<div class="board">' +
        Object.keys(states)
          .map(
            (k) =>
              '<div class="lane" data-lane="' +
              k +
              '"><h3>' +
              states[k] +
              "</h3>" +
              items
                .filter((t) => t.status === k)
                .map(card)
                .join("") +
              btn("add", "＋ Add task", k) +
              "</div>",
          )
          .join("") +
        "</div>"
      : items.length
        ? items.map(card).join("")
        : empty;
}
function card(t) {
  const sub = t.subtasks,
    board = page === "Board";
  return (
    '<article draggable="' +
    board +
    '" data-id="' +
    esc(t.id) +
    '" class="' +
    (t.completed ? "done" : "") +
    '">' +
    (t.deleted ? "" : btn("toggle", t.completed ? "✓" : "", t.id, "check")) +
    '<div class="details"><button class="task" data-act="' +
    (t.deleted ? "restore" : "edit") +
    '" data-val="' +
    esc(t.id) +
    '">' +
    esc(t.title) +
    '</button><div class="meta"><span class="' +
    esc(t.priority) +
    '">' +
    esc(t.priority) +
    "</span>" +
    esc(t.category || "") +
    (t.date
      ? '<b class="' +
        (!t.completed && t.date < today() ? "late" : "") +
        '">' +
        dateLabel(t.date) +
        "</b>"
      : "") +
    (sub.length
      ? " ☑ " + sub.filter((s) => s.done).length + "/" + sub.length
      : "") +
    (t.repeat && t.repeat !== "none" ? " ↻ " + esc(t.repeat) : "") +
    "</div></div>" +
    (t.deleted
      ? btn("restore", "Restore", t.id) +
        btn("purge", "Delete forever", t.id, "late")
      : '<select aria-label="Task status" data-status="' +
        esc(t.id) +
        '">' +
        opts(states, t.status) +
        "</select>" +
        btn("edit", "Edit", t.id) +
        btn("trash", "Trash", t.id)) +
    "</article>"
  );
}
function calendar() {
  const d = new Date(month + "T12:00"),
    start = plus(month, -d.getDay());
  return (
    '<div class="panel"><div class="line">' +
    btn("month", "‹", "-1") +
    "<h2>" +
    d.toLocaleDateString("en", { month: "long", year: "numeric" }) +
    "</h2>" +
    btn("month", "›", "1") +
    btn("now", "Today") +
    '</div><div class="calendar">' +
    ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
      .map((x) => "<b>" + x + "</b>")
      .join("") +
    Array.from({ length: 42 }, (_, i) => {
      const day = plus(start, i);
      return (
        '<div class="' +
        (day === today()
          ? "current"
          : day.slice(0, 7) !== month.slice(0, 7)
            ? "muted"
            : "") +
        '">' +
        btn("add", Number(day.slice(-2)), day) +
        active()
          .filter((t) => t.date === day)
          .map((t) =>
            btn(
              "edit",
              esc(t.title),
              t.id,
              t.completed ? "chip finished" : "chip",
            ),
          )
          .join("") +
        "</div>"
      );
    }).join("") +
    "</div></div>"
  );
}
function historyDays() {
  return active()
    .filter((t) => t.completed && t.completedAt)
    .map((t) => dateKey(stamp(t.completedAt)));
}
function streak() {
  const days = new Set(historyDays());
  let n = 0,
    d = days.has(today()) ? today() : plus(today(), -1);
  while (days.has(d)) {
    n++;
    d = plus(d, -1);
  }
  return n;
}
function analytics() {
  const days = historyDays(),
    bars = Array.from({ length: period }, (_, i) => {
      const day = plus(today(), i - period + 1);
      return [day, days.filter((x) => x === day).length];
    });
  const max = Math.max(1, ...bars.map((b) => b[1]));
  return (
    '<div class="panel"><div class="line"><h2>Tasks completed</h2>' +
    [7, 30]
      .map((n) => btn("period", n + " days", n, n === period ? "soft" : ""))
      .join("") +
    "</div><p>" +
    bars.reduce((n, b) => n + b[1], 0) +
    " completed · " +
    streak() +
    '-day streak</p><div class="chart">' +
    bars
      .map(
        ([d, n]) =>
          '<div title="' +
          dateLabel(d) +
          '"><b>' +
          n +
          '</b><i style="height:' +
          (4 + (145 * n) / max) +
          'px"></i>' +
          Number(d.slice(-2)) +
          "</div>",
      )
      .join("") +
    "</div><p>" +
    dateLabel(bars[0][0]) +
    " – " +
    dateLabel(today()) +
    " · Based on dated completions.</p></div>"
  );
}
const field = (label, html) => "<label>" + label + html + "</label>";
function edit(t = {}, val = "") {
  editId = t.id;
  parts = t.subtasks?.map((s) => ({ ...s })) || [];
  modal(
    editId ? "Edit task" : "New task",
    field(
      "Title",
      '<input required maxlength="180" name="title" value="' +
        esc(t.title) +
        '">',
    ) +
      '<div class="pair">' +
      field(
        "Priority",
        '<select name="priority">' +
          opts(priority, t.priority || "medium") +
          "</select>",
      ) +
      field(
        "Category",
        '<select name="category">' +
          opts(
            { "": "Unsorted", ...Object.fromEntries(cats.map((c) => [c, c])) },
            t.category ?? category,
          ) +
          "</select>",
      ) +
      field(
        "Due date",
        '<input type="date" name="dueDate" value="' +
          esc(t.date || (/^\d/.test(val) ? val : "")) +
          '">',
      ) +
      field(
        "Repeat",
        '<select name="repeat">' +
          opts({ none: "Never", daily: "Daily", weekly: "Weekly" }, t.repeat) +
          "</select>",
      ) +
      "</div>" +
      field(
        "Status",
        '<select name="status">' + opts(states, t.status || val) + "</select>",
      ) +
      '<label><input type="checkbox" name="remind" ' +
      (t.remind ? "checked " : "") +
      (features.email && user.verified ? "" : "disabled") +
      "> Email on due date " +
      (!features.email
        ? "(Email unavailable)"
        : !user.verified
          ? "(verify in Settings)"
          : "") +
      "</label>" +
      field(
        "Notes",
        '<textarea maxlength="5000" name="description">' +
          esc(t.description) +
          "</textarea>",
      ) +
      '<div class="line">Subtasks ' +
      btn("part", "＋ Add") +
      '</div><div id="parts"></div>',
    editId ? "Save changes" : "Create task",
    async (fd) => {
      const data = {
        ...Object.fromEntries(fd),
        subtasks: parts,
        remind: form.elements.remind.disabled ? !!t.remind : fd.has("remind"),
      };
      if ((data.repeat !== "none" || data.remind) && !data.dueDate)
        throw Error("Select a due date for reminders and repeats.");
      if (!editId && data.status === "done" && data.repeat !== "none")
        throw Error("Create a pending recurring task first.");
      await request(
        "/tasks" + (editId ? "/" + editId : ""),
        editId ? "PUT" : "POST",
        data,
      );
      dialog.close();
      await load();
      toast("Task saved");
    },
  );
  showParts();
}
function showParts() {
  $("parts").innerHTML = parts
    .map(
      (s, i) =>
        '<div class="line"><input aria-label="Done" type="checkbox" data-part="' +
        i +
        '" ' +
        (s.done ? "checked" : "") +
        '><input aria-label="Subtask" data-part="' +
        i +
        '" required maxlength="180" value="' +
        esc(s.title) +
        '">' +
        btn("remove", "×", i) +
        "</div>",
    )
    .join("");
}
form.oninput = (e) => {
  const i = e.target.dataset.part;
  if (i !== undefined) {
    if (e.target.type === "checkbox") parts[i].done = e.target.checked;
    else parts[i].title = e.target.value;
  }
};
function settings() {
  modal(
    "Settings",
    field(
      "Display name",
      '<input name="name" required maxlength="45" value="' +
        esc(prefs.name || user.name) +
        '">',
    ) +
      field(
        "Profile picture",
        '<input type="file" name="image" accept="image/*">',
      ) +
      "<p>Profile and theme are saved on this browser.</p>" +
      btn("theme", "Switch theme", "", "soft") +
      "<h3>Deadline emails</h3>" +
      (features.email
        ? user.verified
          ? "Email verified"
          : btn("verify", "Send verification code") +
            '<input id="code" placeholder="6-digit code">' +
            btn("confirm", "Verify")
        : "Email delivery is not configured.") +
      "<p>" +
      (user.demo
        ? "Temporary 24-hour demo - no email or AI"
        : esc(user.email)) +
      (user.googleOnly
        ? " - Google sign-in only. Manage your password with Google."
        : "") +
      "</p>",
    "Save profile",
    async (fd) => {
      const file = fd.get("image");
      if (file.size) {
        const img = await createImageBitmap(file),
          canvas = document.createElement("canvas");
        canvas.width = canvas.height = 128;
        const n = Math.min(img.width, img.height);
        canvas
          .getContext("2d")
          .drawImage(
            img,
            (img.width - n) / 2,
            (img.height - n) / 2,
            n,
            n,
            0,
            0,
            128,
            128,
          );
        prefs.photo = canvas.toDataURL("image/jpeg", 0.8);
        img.close();
      }
      prefs.name = fd.get("name").trim();
      save();
      dialog.close();
      render();
    },
  );
}
function planner() {
  modal(
    "Plan a goal",
    field(
      "Goal",
      '<input name="goal" maxlength="130" required placeholder="Prepare for a developer interview">',
    ) +
      '<div class="pair">' +
      field(
        "Days",
        '<input type="number" name="days" min="1" max="14" value="7" required>',
      ) +
      field(
        "Start",
        '<input type="date" name="start" value="' + today() + '" required>',
      ) +
      "</div>" +
      (features.ai && user.verified && !user.demo
        ? '<label><input name="ai" type="checkbox"> Send goal to the configured AI provider</label>'
        : user.demo
          ? "<p>Template mode. AI is unavailable in demos.</p>"
          : features.ai
            ? "<p>Template mode. Verify your email in Settings to enable AI.</p>"
            : "<p>Template mode · Connect an AI provider for custom plans.</p>"),
    "Preview plan",
    async (fd) => {
      const goal = fd.get("goal").trim(),
        days = Number(fd.get("days"));
      if (!goal) throw Error("Enter a goal.");
      const steps = /interview|DSA/i.test(goal)
        ? [
            "Review arrays and strings",
            "Practice linked lists and stacks",
            "Solve graph problems",
            "Write SQL queries",
            "Review networking and OS concepts",
            "Rehearse project explanations",
            "Run a mock interview",
          ]
        : [
            "Define success and gather resources",
            "Outline milestones",
            "Build a first draft",
            "Test the hardest part",
            "Improve the draft",
            "Ask for feedback",
            "Review and finish",
          ];
      const titles = fd.has("ai")
        ? (await request("/plan", "POST", { goal, days })).items
        : Array.from({ length: days }, (_, i) =>
            days === 1
              ? goal
              : goal + " · " + steps[Math.round((i * 6) / (days - 1))],
          );
      plan = titles.map((title, i) => ({
        title,
        dueDate: plus(fd.get("start"), i),
        category,
      }));
      preview();
    },
  );
}
function preview() {
  modal(
    "Review daily tasks",
    plan
      .map((t, i) =>
        field(
          dateLabel(t.dueDate),
          '<textarea class="daily-title" required maxlength="180" rows="1" name="' +
            i +
            '">' +
            esc(t.title) +
            "</textarea>",
        ),
      )
      .join(""),
    "Add " + plan.length + " tasks",
    async (fd) => {
      plan.forEach((t, i) => (t.title = fd.get(String(i))));
      try {
        while (plan.length) {
          await request("/tasks", "POST", plan[0]);
          plan.shift();
        }
      } catch (e) {
        preview();
        throw e;
      }
      dialog.close();
      go("My tasks");
      await load();
    },
  );
}
let timer = prefs.timer || { seconds: 1500, end: 0, rest: false };
function storeTimer() {
  prefs.timer = timer;
  save();
}
function focusView() {
  return (
    '<div class="panel focus"><h2>' +
    (timer.rest ? "Short break" : "Focus session") +
    '</h2><strong id="clock"></strong>' +
    btn("run", timer.end ? "Pause" : "Start", "", "primary") +
    btn("reset", "Reset") +
    btn("switch", timer.rest ? "Focus · 25 min" : "Break · 5 min") +
    "<p>Keep this tab open for the end-of-session alert.</p></div>"
  );
}
function reset(rest) {
  timer = { rest, seconds: rest ? 300 : 1500, end: 0 };
  storeTimer();
  render();
}
function tick() {
  if (timer.end) {
    timer.seconds = Math.max(0, Math.ceil((timer.end - Date.now()) / 1000));
    if (!timer.seconds) {
      toast(
        timer.rest
          ? "Break over. Ready to focus?"
          : "Session complete. Take five!",
      );
      reset(!timer.rest);
      return;
    }
  }
  if ($("clock"))
    $("clock").textContent =
      String(Math.floor(timer.seconds / 60)).padStart(2, "0") +
      ":" +
      String(timer.seconds % 60).padStart(2, "0");
}
setInterval(tick, 1000);
async function change(id, data) {
  await request("/tasks/" + id, data ? "PUT" : "DELETE", data);
  await load();
}
document.onchange = (e) => {
  if (e.target.dataset.status)
    change(e.target.dataset.status, { status: e.target.value }).catch(fail);
};
document.ondragstart = (e) => {
  const row = e.target.closest("article");
  if (row) e.dataTransfer.setData("text/plain", row.dataset.id);
};
document.ondragover = (e) => {
  if (e.target.closest(".lane")) e.preventDefault();
};
document.ondrop = (e) => {
  const lane = e.target.closest(".lane"),
    id = e.dataTransfer.getData("text/plain");
  if (lane && active().some((t) => t.id === id)) {
    e.preventDefault();
    change(id, { status: lane.dataset.lane }).catch(fail);
  }
};
document.onclick = async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const { act, val } = b.dataset,
    t = tasks.find((x) => x.id === val);
  try {
    switch (act) {
      case "go":
        go(val);
        break;
      case "category":
        go("My tasks", val);
        break;
      case "menu":
        document.body.classList.toggle(innerWidth < 820 ? "open" : "compact");
        break;
      case "settings":
        settings();
        break;
      case "theme":
        prefs.dark = !prefs.dark;
        save();
        render();
        break;
      case "logout":
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        location.replace("index.html");
        break;
      case "filter":
        go("My tasks");
        filter = val;
        render();
        break;
      case "close":
        dialog.close();
        break;
      case "add":
        edit({ subtasks: [] }, val);
        break;
      case "edit":
        dialog.close();
        edit(t);
        break;
      case "part":
        if (parts.length < 50) {
          parts.push({ title: "", done: false });
          showParts();
          $("parts").lastChild.children[1].focus();
        }
        break;
      case "remove":
        parts.splice(Number(val), 1);
        showParts();
        break;
      case "toggle":
        await change(val, { completed: !t.completed });
        break;
      case "trash":
      case "restore":
        await change(val, { deleted: act === "trash" });
        break;
      case "purge":
        if (confirm("Permanently delete this task?")) await change(val);
        break;
      case "period":
        period = Number(val);
        render();
        break;
      case "month": {
        const d = new Date(month + "T12:00");
        d.setMonth(d.getMonth() + Number(val));
        month = dateKey(d);
        render();
        break;
      }
      case "now":
        month = today().slice(0, 7) + "-01";
        render();
        break;
      case "planner":
        planner();
        break;
      case "alerts":
        modal(
          "Due today or overdue",
          active()
            .filter((x) => !x.completed && x.date && x.date <= today())
            .map((x) =>
              btn(
                "edit",
                dateLabel(x.date) + " · " + esc(x.title),
                x.id,
                "soft",
              ),
            )
            .join("") || "<p>No pending deadlines today.</p>",
        );
        break;
      case "run":
        timer.end = timer.end ? 0 : Date.now() + timer.seconds * 1000;
        storeTimer();
        render();
        break;
      case "reset":
        reset(timer.rest);
        break;
      case "switch":
        reset(!timer.rest);
        break;
      case "verify":
        $("error").textContent = (await request("/verify", "POST", {})).message;
        break;
      case "confirm":
        await request("/verify", "POST", { code: $("code").value.trim() });
        user.verified = true;
        localStorage.user = JSON.stringify(user);
        settings();
        break;
    }
  } catch (err) {
    fail(err);
  }
};
async function init() {
  features = await request("/features");
  if (user.demo) {
    features.ai = false;
    features.email = false;
    $("today").title = "Temporary demo";
  }
  await load();
  const id = new URLSearchParams(location.search).get("id");
  if (id) {
    history.replaceState(null, "", location.pathname);
    const t = active().find((t) => t.id === id);
    if (t) edit(t);
    else toast("Task unavailable");
  }
}
if (localStorage.token)
  init().catch((e) => {
    $("view").textContent =
      "Could not load workspace. Start node server.js and refresh.";
    fail(e);
  });
