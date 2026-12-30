require("dotenv").config({ quiet: true });
const express = require("express"),
  app = express();
const extras = require("./extras");
if (process.env.RENDER === "true") app.set("trust proxy", 1);
app.use(express.json());
app.use("/api", extras.router);
app.use("/api/auth", require("./routes/auth"));
app.use("/api/tasks", require("./routes/tasks"));
// Keep existing task bookmarks working with the dashboard editor.
app.get("/taskdetail.html", (req, res) => {
  const id = typeof req.query.id === "string" ? req.query.id : "";
  res.redirect("/dashboard.html" + (id ? "?id=" + encodeURIComponent(id) : ""));
});
app.get("/", (req, res) => res.sendFile(__dirname + "/index.html"));
for (const file of [
  "index.html",
  "dashboard.html",
  "flow.css",
  "flow.js",
  "api.js",
])
  app.get("/" + file, (req, res) => res.sendFile(__dirname + "/" + file));
app.use((err, req, res, next) => {
  const status = err.code === 9 ? 409 : err.status === 400 ? 400 : 500;
  res.status(status).json({
    message:
      status === 409
        ? "Task changed. Refresh and retry."
        : status === 400
          ? "Check the fields and supply a date for repeats or reminders."
          : "Request failed. Please try again.",
  });
});
if (require.main === module) {
  app.listen(process.env.PORT || 5000, () =>
    console.log("TaskFlow running on port " + (process.env.PORT || 5000)),
  );
  const run = () =>
    extras.remind().catch(() => console.error("Reminder check failed"));
  const clean = () =>
    require("./demo")
      .cleanup()
      .catch(() => console.error("Demo cleanup failed"));
  clean();
  setInterval(clean, 900000);
  run();
  setInterval(run, 900000);
}
module.exports = app;
