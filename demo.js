const db = require("./config/firebase");
const { session } = require("./accounts");
async function create(req, res) {
  const now = new Date(),
    ref = db.collection("users").doc();
  const user = {
    demo: true,
    email: null,
    name: "Explorer",
    createdAt: now,
    demoExpires: Date.now() + 86400000,
  };
  const batch = db.batch();
  batch.create(ref, user);
  for (const [title, status, priority, category, offset] of [
    ["Plan a weekend trip", "todo", "medium", "Personal", 1],
    ["Polish portfolio homepage", "doing", "high", "Coding", 0],
    ["Organize lecture notes", "done", "low", "College", 0],
    ["Review project milestones", "todo", "medium", "Work", 3],
  ]) {
    const dueDate = new Date(now);
    dueDate.setUTCHours(0, 0, 0, 0);
    dueDate.setUTCDate(dueDate.getUTCDate() + offset);
    const completed = status === "done";
    batch.create(db.collection("tasks").doc(), {
      title,
      status,
      priority,
      category,
      dueDate,
      completed,
      completedAt: completed ? now : null,
      userId: ref.id,
      description: "",
      createdAt: now,
      updatedAt: now,
    });
  }
  await batch.commit();
  session(res, ref.id, user);
}
async function cleanup() {
  const expired = await db
    .collection("users")
    .where("demoExpires", "<=", Date.now())
    .get();
  for (const d of expired.docs) {
    if (d.data().demo !== true || !Number.isFinite(d.data().demoExpires))
      continue;
    // Delete the owner last so an interrupted pass is retryable.
    while (true) {
      const tasks = await db
        .collection("tasks")
        .where("userId", "==", d.id)
        .limit(400)
        .get();
      if (tasks.empty) break;
      const batch = db.batch();
      for (const task of tasks.docs) batch.delete(task.ref);
      await batch.commit();
    }
    await d.ref.delete();
  }
}
module.exports = { create, cleanup };
