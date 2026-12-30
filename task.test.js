const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs");
const express = require("express");
const jwt = require("jsonwebtoken");

test("dashboard contains the task editor", () => {
  const html = fs.readFileSync("dashboard.html", "utf8");
  assert.match(html, /id="editor"/);
});

test("only the owner can read, update or delete a task", async (t) => {
  process.env.JWT_SECRET = "local-test-only";
  let task = { userId: "owner", title: "Original" };
  const doc = {
    get: async () => ({ exists: !!task, data: () => task }),
    update: async (changes) => Object.assign(task, changes),
    delete: async () => {
      task = null;
    },
  };
  // Substitute Firestore before importing the router to keep tests offline.
  require.cache[require.resolve("./config/firebase")] = {
    loaded: true,
    exports: {
      collection: (name) => ({
        doc: () =>
          name === "users"
            ? {
                get: async () => ({
                  data: () => ({ email: "test@example.test" }),
                }),
              }
            : doc,
      }),
    },
  };
  const app = express();
  app.use(express.json());
  app.use("/api/tasks", require("./routes/tasks"));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");

  function request(method, id) {
    const token = jwt.sign({ id }, process.env.JWT_SECRET);
    return fetch(
      "http://127.0.0.1:" + server.address().port + "/api/tasks/example",
      {
        method,
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body:
          method === "PUT" ? JSON.stringify({ title: "Edited" }) : undefined,
      },
    );
  }

  for (const method of ["GET", "PUT", "DELETE"]) {
    const response = await request(method, "other");
    assert.equal(response.status, 404, method);
    assert.deepEqual(await response.json(), { message: "Task not found" });
    assert.deepEqual(task, { userId: "owner", title: "Original" });
  }
  assert.equal((await request("GET", "owner")).status, 200);
  assert.equal((await request("PUT", "owner")).status, 200);
  assert.equal(task.title, "Edited");
  assert.equal((await request("DELETE", "owner")).status, 200);
  assert.equal(task, null);
  assert.equal((await request("GET", "owner")).status, 404);
});

test("AI preview and email reminders use configured providers", async (t) => {
  const inbox = [];
  Object.assign(process.env, {
    AI_URL: "https://provider.test/chat",
    AI_KEY: "test",
    AI_MODEL: "test",
    MAIL_FROM: "test@example.test",
    APP_URL: "http://localhost",
  });
  require.cache[require.resolve("./mail")] = {
    loaded: true,
    exports: () => ({ sendMail: (m) => inbox.push(m) }),
  };
  const user = { email: "test@example.test", emailVerified: false };
  const row = {
    userId: "owner",
    title: "Due today",
    dueDate: { toDate: () => new Date() },
  };
  const snap = {
    data: () => row,
    ref: { update: (data) => Object.assign(row, data) },
  };
  const db = require("./config/firebase");
  t.mock.method(db, "collection", (name) =>
    name === "users"
      ? { doc: () => ({ get: () => ({ data: () => user }) }) }
      : { where: () => ({ get: () => ({ docs: [snap] }) }) },
  );
  db.runTransaction = (fn) =>
    fn({ get: (r) => r.get(), update: (_, d) => Object.assign(user, d) });
  const { router, remind } = require("./extras");
  await remind();
  assert.equal(inbox.length, 0);
  user.emailVerified = true;
  await remind();
  await remind();
  assert.equal(inbox.length, 1);
  assert.match(inbox[0].text, /Due today/);
  const app = express();
  app.use(express.json(), router);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const client = global.fetch;
  t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(url, process.env.AI_URL);
    assert.equal(JSON.parse(options.body).messages[1].content, "Study");
    return {
      ok: true,
      json: () => ({
        choices: [{ message: { content: JSON.stringify(["Read", "Review"]) } }],
      }),
    };
  });
  const response = await client(
    "http://127.0.0.1:" + server.address().port + "/plan",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization:
          "Bearer " + jwt.sign({ id: "owner" }, process.env.JWT_SECRET),
      },
      body: JSON.stringify({ goal: "Study", days: 2 }),
    },
  );
  assert.deepEqual(await response.json(), { items: ["Read", "Review"] });
});
