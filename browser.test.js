const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const fs = require("fs");
const inbox = [];
Object.assign(process.env, {
  JWT_SECRET: "test-only",
  APP_URL: "http://localhost",
  MAIL_FROM: "test@example.test",
  AI_KEY: "",
  GOOGLE_CLIENT_ID: "",
});
require.cache[require.resolve("./mail")] = {
  loaded: true,
  exports: () => ({ sendMail: (m) => inbox.push(m) }),
};
const fake = require("./fake-db");
require.cache[require.resolve("./config/firebase")] = {
  loaded: true,
  exports: fake,
};
const server = require("./server").listen(0, "127.0.0.1");
async function run() {
  const browser = await chromium.launch({
    channel: process.env.BROWSER || "msedge",
    headless: true,
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1440, height: 960 },
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    const base = "http://127.0.0.1:" + server.address().port;
    const click = (s) => p.locator(s).first().click(),
      act = (a) => click('[data-act="' + a + '"]'),
      go = (n) => click('[data-val="' + n + '"]');
    const fill = (name, val) => p.fill('[name="' + name + '"]', val);
    const submit = () => click("form .primary");
    await p.goto(base);
    await click("#switchBtn");
    await fill("name", "Ananya");
    await fill("email", "demo@example.test");
    await fill("password", "ExamplePass123");
    await submit();
    await p.waitForSelector("#forgot");
    await fill("password", "ExamplePass123");
    await submit();
    await p.waitForSelector(".stats");
    console.log("Registration and login passed");
    const day = await p.evaluate(() => today());
    for (const [title, category, priority, status] of [
      ["Review project milestones", "Work", "high", "doing"],
      ["Practice graph algorithms", "Coding", "medium", "todo"],
      ["Submit design assignment", "College", "low", "done"],
      ["Take an evening walk", "Personal", "medium", "todo"],
    ]) {
      await act("add");
      await fill("title", title);
      for (const [name, v] of Object.entries({ category, priority, status }))
        await p.selectOption('[name="' + name + '"]', v);
      await fill("dueDate", day);
      if (category === "Coding") {
        await p.selectOption('[name="repeat"]', "daily");
        await act("part");
        await p.fill('input[aria-label="Subtask"]', "Breadth first search");
      }
      await submit();
      await p.getByText(title, { exact: true }).waitFor();
    }
    if (process.env.UPDATE_SCREENSHOTS)
      fs.mkdirSync("docs", { recursive: true });
    const shot = async (n) => {
      await p.evaluate(() => {
        document.querySelector("#toast").hidden = true;
        document.activeElement.blur();
      });
      await p.mouse.move(0, 0);
      if (process.env.UPDATE_SCREENSHOTS)
        await p.screenshot({ path: "docs/" + n + ".png" });
    };
    await shot("dashboard");
    await go("Board");
    await shot("board");
    await p
      .locator("article")
      .filter({ hasText: "Practice graph" })
      .dragTo(p.locator('[data-lane="done"]'));
    await p.waitForFunction(
      () => document.querySelectorAll("article").length === 5,
    );
    await go("Calendar");
    await p.waitForSelector(".chip");
    await go("Analytics");
    await p.waitForSelector(".chart");
    await go("Focus");
    await act("run");
    await act("run");
    await go("My tasks");
    await act("edit");
    await fill("title", "Read a chapter");
    await submit();
    await p.getByText("Read a chapter", { exact: true }).waitFor();
    await act("trash");
    await p.waitForFunction(
      () => document.querySelectorAll("article").length === 4,
    );
    await go("Trash");
    await act("restore");
    await p.waitForSelector(".empty");
    await act("planner");
    await fill("goal", "Interview");
    await submit();
    await p.waitForSelector(".daily-title");
    assert.equal(await p.locator(".daily-title").count(), 7);
    await p
      .locator(".daily-title")
      .first()
      .fill("Practice frontend coding ".repeat(7));
    assert(
      await p
        .locator(".daily-title")
        .first()
        .evaluate((el) => el.clientHeight >= el.scrollHeight),
    );
    assert.equal(await p.locator("nav svg").count(), 7);
    await submit();
    await p.waitForFunction(
      () => document.querySelectorAll("article").length === 12,
    );
    await go("Dashboard");
    await act("theme");
    await p.setViewportSize({ width: 390, height: 844 });
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
    await shot("mobile");
    await act("menu");
    await act("logout");
    await click("#forgot");
    await fill("email", "demo@example.test");
    await submit();
    await p.getByText(/check your inbox/i).waitFor();
    const path = inbox[0].text.split("localhost")[1];
    await p.goto(base + path);
    await p.getByRole("heading", { name: "New password" }).waitFor();
    await fill("password", "NewExamplePass123");
    await submit();
    await p.getByText(/Password changed/).waitFor();
    await fill("email", "demo@example.test");
    await fill("password", "NewExamplePass123");
    await submit();
    await p.waitForSelector(".stats");
    await act("menu");
    await act("logout");
    await click("#demo");
    await p.waitForFunction(
      () => document.querySelectorAll("article").length === 4,
    );
    await act("planner");
    await p.getByText(/unavailable in demos/i).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "Board, repeat, calendar, analytics, focus, editor, trash, planner, mobile and recovery passed",
    );
  } finally {
    await browser.close();
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => server.close());
