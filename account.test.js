const { test, before, after } = require("node:test");
const assert = require("node:assert/strict"),
  bcrypt = require("bcryptjs");
const db = require("./fake-db");
require.cache[require.resolve("./config/firebase")] = {
  loaded: true,
  exports: db,
};
Object.assign(process.env, {
  JWT_SECRET: "unit-test",
  RENDER: "true",
  MAIL_FROM: "test@example.test",
  APP_URL: "https://example.test",
  AI_KEY: "mock",
  AI_MODEL: "mock",
  AI_URL: "https://mock.test",
  GOOGLE_CLIENT_ID: "mock",
});
const inbox = [];
require.cache[require.resolve("./mail")] = {
  loaded: true,
  exports: () => ({ sendMail: (m) => inbox.push(m) }),
};
const users = db.collection("users"),
  tasks = db.collection("tasks");
const app = require("./server");
let server;
before(async () => {
  for (const [id, email, pw] of [
    ["one", "Old@Example.test", "short"],
    ["two", "old@example.test", "other"],
  ])
    users.doc(id).set({ email, password: await bcrypt.hash(pw, 4) });
  server = app.listen(0, "127.0.0.1");
  await require("events").once(server, "listening");
});
after(() => server.close());
const client = fetch;
async function post(path, body = {}, token = "", ip = "127.0.0.2") {
  const r = await client(
    "http://127.0.0.1:" + server.address().port + "/api/" + path,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": ip,
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    },
  );
  return { status: r.status, ...(await r.json()) };
}
const password = "a good long password";
test("legacy accounts, email normalization and password rules", async () => {
  assert.equal(app.get("trust proxy"), 1);
  for (const [pw, id] of [
    ["short", "one"],
    ["other", "two"],
  ])
    assert.equal(
      (await post("auth/login", { email: " OLD@example.test ", password: pw }))
        .user.id,
      id,
    );
  const reg = (email, pw = password) =>
    post("auth/register", { name: "Ada", email, password: pw });
  assert.equal((await reg("old@example.test")).status, 400);
  for (const pw of ["12345678901", "😺".repeat(19)])
    assert.equal((await reg("new@example.test", pw)).status, 400);
  assert.equal((await reg(" NEW@example.test ")).status, 201);
  assert.equal(
    (await post("auth/login", { email: "new@example.test", password })).user
      .email,
    "new@example.test",
  );
  for (const route of ["register", "login"]) {
    let result;
    for (let i = 0; i < 13; i++)
      result = await post("auth/" + route, {}, "", "192.0.2.10");
    assert.equal(result.status, 429);
  }
});
test("Google validates audience, isolates unverified tasks and preserves verified owners", async (t) => {
  const { OAuth2Client } = require("google-auth-library");
  t.mock.method(
    OAuth2Client.prototype,
    "verifyIdToken",
    async ({ idToken, audience }) => {
      assert.equal(audience, "mock");
      if (idToken === "bad") throw Error();
      return {
        getPayload: () => ({
          email_verified: true,
          sub: idToken,
          email: idToken + "@gmail.com",
        }),
      };
    },
  );
  const google = (credential) => post("auth/google", { credential });
  assert.equal((await google("bad")).status, 400);
  for (const verified of [true, false]) {
    const key = verified ? "linked" : "isolated",
      email = key + "@gmail.com";
    const ref = users.doc(key);
    ref.set({
      email,
      password: await bcrypt.hash(password, 4),
      emailVerified: verified,
    });
    const old = await post("auth/login", { email, password });
    tasks.doc(key).set({ userId: key, title: "Private" });
    const fresh = await google(key);
    assert.equal(fresh.status, 200);
    assert.equal(fresh.user.id === key, verified);
    assert.equal((await google(key)).user.id, fresh.user.id);
    if (!verified) {
      assert.equal(ref.get().data().password, null);
      assert.equal(
        (await post("tasks", { title: "Denied" }, old.token)).status,
        401,
      );
      assert.equal((await post("auth/login", { email, password })).status, 400);
      const result = await client(
        "http://127.0.0.1:" + server.address().port + "/api/tasks/" + key,
        { headers: { Authorization: "Bearer " + fresh.token } },
      );
      assert.equal(result.status, 404);
      await post("auth/forgot", { email });
      assert.equal(inbox.length, 0);
    }
  }
});
test("demos isolate tasks, block external features, expire and clean up", async () => {
  const start = () => post("auth/demo", {}, "", "192.0.2.30");
  const a = await start(),
    b = await start();
  assert.notEqual(a.user.id, b.user.id);
  const owned = (u) => tasks.where("userId", "==", u.user.id).get().size;
  assert.equal(owned(a), 4);
  for (const path of ["verify", "auth/forgot", "plan", "tasks"])
    assert.equal((await post(path, { remind: true }, a.token)).status, 403);
  assert.equal(
    (await post("tasks", { title: "Private demo task" }, a.token)).status,
    201,
  );
  users.doc(a.user.id).update({ demoExpires: Date.now() - 1 });
  assert.equal(
    (await post("tasks", { title: "Expired" }, a.token)).status,
    401,
  );
  await require("./demo").cleanup();
  assert.equal(owned(a), 0);
  assert.equal(owned(b), 4);
  assert.equal(users.doc(a.user.id).get().exists, false);
  for (let n = 0; n < 3; n++) await start();
  assert.equal((await start()).status, 429);
});
test("AI checks verification, reserves daily slots and handles provider failures", async (t) => {
  const ref = users.doc("planner");
  ref.set({ email: "user@example.test" });
  const token = require("jsonwebtoken").sign(
    { id: "planner" },
    process.env.JWT_SECRET,
  );
  const plan = () =>
    post("plan", { goal: "Project", days: 1 }, token, "192.0.2.70");
  assert.equal((await plan()).status, 403);
  ref.update({ emailVerified: true });
  process.env.AI_DAILY_LIMIT = "2";
  let calls = 0;
  t.mock.method(global, "fetch", async () => {
    if (++calls === 1)
      return {
        ok: true,
        json: () => ({ choices: [{ message: { content: "bad" } }] }),
      };
    throw new DOMException("Timeout", "TimeoutError");
  });
  assert.equal((await plan()).status, 502);
  assert.equal((await plan()).status, 504);
  assert.equal((await plan()).status, 429);
  assert.equal(calls, 2);
  ref.update({ aiDay: "yesterday" });
  assert.equal((await plan()).status, 504);
});
test("reset validates byte length, accepts normalized email and revokes old sessions", async () => {
  const email = "reset@example.test";
  users.doc("reset").set({ email, password: await bcrypt.hash(password, 4) });
  const old = await post("auth/login", { email, password });
  await post(
    "auth/forgot",
    { email: " RESET@example.test " },
    "",
    "192.0.2.80",
  );
  const token = inbox.at(-1).text.split("#reset=")[1];
  const reset = (password) =>
    post("auth/reset", { token, password }, "", "192.0.2.80");
  assert.equal((await reset("12345678901")).status, 400);
  assert.equal((await reset("\u00e9".repeat(37))).status, 400);
  assert.equal((await reset("\u00e9".repeat(36))).status, 200);
  assert.equal((await reset(password)).status, 400);
  assert.equal(
    (await post("tasks", { title: "Old session" }, old.token)).status,
    401,
  );
});

test("email verification sends a single-use code and rejects wrong codes", async () => {
  const email = "verify@example.test";
  users.doc("verify").set({ email, password: await bcrypt.hash(password, 4) });
  const { token } = await post(
    "auth/login",
    { email, password },
    "",
    "192.0.2.90",
  );
  const verify = (body) => post("verify", body, token, "192.0.2.90");
  assert.equal((await verify({})).status, 200);
  const mail = inbox.at(-1);
  assert.equal(mail.to.address, email);
  const code = mail.text.match(/\d{6}/)[0];
  assert.equal((await verify({ code: "wrong" })).status, 400);
  assert.equal((await verify({ code })).verified, true);
  assert.equal((await verify({ code })).status, 400);
});

test("legacy task links open the dashboard editor", async () => {
  const response = await client(
    "http://127.0.0.1:" + server.address().port + "/taskdetail.html?id=example",
    { redirect: "manual" },
  );
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "/dashboard.html?id=example");
});
