const router = require("express").Router();
const db = require("../config/firebase");
const tasks = () => db.collection("tasks");
router.use(require("../middleware/authMiddleware"));
router.use((req, res, next) => {
  if (req.user.demo && req.body?.remind)
    return res.status(403).json({ message: "Email is unavailable in demos." });
  next();
});
function validate(ok) {
  if (!ok)
    throw Object.assign(new Error("Invalid task fields"), { status: 400 });
}
function fields(b, old) {
  const data = { updatedAt: new Date() };
  for (const [key, max] of Object.entries({
    title: 180,
    description: 5000,
    category: 40,
  })) {
    if (key in b) {
      validate(typeof b[key] === "string" && b[key].length <= max);
      data[key] = b[key].trim();
    }
  }
  if (!old || "title" in b) validate(data.title);
  for (const [key, choices] of Object.entries({
    priority: ["low", "medium", "high"],
    status: ["todo", "doing", "done"],
    repeat: ["none", "daily", "weekly"],
  })) {
    if (key in b) {
      validate(choices.includes(b[key]));
      data[key] = b[key];
    }
  }
  if ("dueDate" in b) {
    const d = b.dueDate ? new Date(b.dueDate) : null;
    validate(
      !d || (Number.isFinite(+d) && d.toISOString().slice(0, 10) === b.dueDate),
    );
    data.dueDate = d;
  }
  if ("subtasks" in b) {
    validate(Array.isArray(b.subtasks) && b.subtasks.length <= 50);
    data.subtasks = b.subtasks.map((s) => {
      validate(
        typeof s?.title === "string" && s.title.trim() && s.title.length <= 180,
      );
      return { title: s.title.trim(), done: s.done === true };
    });
  }
  for (const k of ["deleted", "remind", "completed"])
    if (k in b) {
      validate(typeof b[k] === "boolean");
      data[k] = b[k];
    }
  if (!old || "status" in b || "completed" in b) {
    data.status = b.status || (b.completed ? "done" : "todo");
    data.completed = data.status === "done";
    data.completedAt = data.completed
      ? (old?.completed && old.completedAt) || new Date()
      : null;
  }
  const oldDate = old?.dueDate?.toDate?.() || old?.dueDate;
  if (
    ("dueDate" in b && Number(data.dueDate) !== Number(oldDate)) ||
    ("remind" in b && data.remind !== old?.remind)
  )
    data.remindedAt = null;
  const merged = { ...old, ...data };
  validate(
    merged.dueDate ||
      (!merged.remind && (!merged.repeat || merged.repeat === "none")),
  );
  return data;
}
router.get("/", async (req, res) => {
  const result = await tasks().where("userId", "==", req.user.id).get();
  res.json({
    success: true,
    tasks: result.docs.map((d) => ({ ...d.data(), id: d.id })),
  });
});
router.post("/", async (req, res) => {
  const data = fields(req.body || {});
  const ref = await tasks().add({
    priority: "medium",
    description: "",
    dueDate: null,
    createdAt: new Date(),
    userId: req.user.id,
    userEmail: req.user.email,
    ...data,
  });
  res.status(201).json({ success: true, id: ref.id });
});
router
  .route("/:id")
  .all(async (req, res, next) => {
    const ref = tasks().doc(req.params.id),
      snap = await ref.get();
    if (!req.user.id || !snap.exists || snap.data().userId !== req.user.id)
      return res.status(404).json({ message: "Task not found" });
    req.task = snap.data();
    req.ref = ref;
    req.version = snap.updateTime;
    next();
  })
  .get((req, res) =>
    res.json({ success: true, task: { ...req.task, id: req.ref.id } }),
  )
  .put(async (req, res) => {
    const old = req.task,
      data = fields(req.body || {}, old),
      merged = { ...old, ...data };
    if (
      !old.completed &&
      data.completed &&
      ["daily", "weekly"].includes(merged.repeat) &&
      !old.nextId
    ) {
      const date = merged.dueDate.toDate?.() || new Date(merged.dueDate);
      date.setUTCDate(date.getUTCDate() + (merged.repeat === "daily" ? 1 : 7));
      const batch = db.batch(),
        next = tasks().doc();
      batch.create(next, {
        ...merged,
        createdAt: new Date(),
        dueDate: date,
        completed: false,
        status: "todo",
        completedAt: null,
        remindedAt: null,
        subtasks: (merged.subtasks || []).map((s) => ({ ...s, done: false })),
      });
      batch.update(
        req.ref,
        { ...data, nextId: next.id },
        { lastUpdateTime: req.version },
      );
      await batch.commit();
    } else await req.ref.update(data, { lastUpdateTime: req.version });
    res.json({ success: true });
  })
  .delete(async (req, res) => {
    await req.ref.delete({ lastUpdateTime: req.version });
    res.json({ success: true });
  });
module.exports = router;
