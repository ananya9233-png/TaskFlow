const { normalize, validPassword, matches } = require("./accounts");
const router = require("express").Router();
const db = require("./config/firebase"),
  auth = require("./middleware/authMiddleware");
const { rateLimit } = require("express-rate-limit");
const crypto = require("node:crypto"),
  bcrypt = require("bcryptjs");
const env = process.env;
const mailer = require("./mail")(env);
const ai = !!(env.AI_URL && env.AI_KEY && env.AI_MODEL);
const digest = (s) => crypto.createHash("sha256").update(s).digest("hex");
const limited = rateLimit({
  windowMs: 900000,
  limit: 12,
  message: { message: "Please try again in 15 minutes." },
});
router.get("/features", (req, res) =>
  res.json({ email: !!mailer, ai, googleClientId: env.GOOGLE_CLIENT_ID || "" }),
);
router.post(
  "/auth/forgot",
  limited,
  (req, res, next) =>
    req.headers.authorization ? auth(req, res, next) : next(),
  async (req, res) => {
    if (req.user?.demo)
      return res.status(403).json({ message: "Demos cannot send email." });
    if (!mailer)
      return res.status(503).json({
        message: "Email recovery is not configured. Contact the administrator.",
      });
    const email = normalize(req.body?.email);
    if (typeof email !== "string" || !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(email))
      return res.status(400).json({ message: "Enter one email address." });
    const docs = await matches(db, email);
    res.json({
      message:
        "If an account exists, check your inbox for a link valid for 20 minutes.",
    });
    if (docs.length !== 1 || !docs[0].data().password) return;
    try {
      const token = crypto.randomBytes(32).toString("hex");
      await docs[0].ref.update({
        resetHash: digest(token),
        resetUntil: Date.now() + 1200000,
      });
      await mailer.sendMail({
        to: { address: email },
        subject: "Reset your TaskFlow password",
        text:
          "Use this link within 20 minutes to reset your password. Ignore this email if you did not request it.\n" +
          new URL("/index.html#reset=" + token, env.APP_URL),
      });
    } catch {
      console.error("Reset email failed");
    }
  },
);
router.post("/auth/reset", limited, async (req, res) => {
  const { token, password } = req.body;
  const invalid = () =>
    res
      .status(400)
      .json({ message: "Invalid or expired link. Request another one." });
  if (!/^[a-f0-9]{64}$/.test(token)) return invalid();
  if (!validPassword(password))
    return res
      .status(400)
      .json({ message: "Use 12 or more characters, up to 72 bytes." });
  const [doc] = (
    await db
      .collection("users")
      .where("resetHash", "==", digest(token))
      .limit(1)
      .get()
  ).docs;
  if (
    !doc ||
    doc.data().disabled ||
    doc.data().demo ||
    !doc.data().password ||
    !(doc.data().resetUntil > Date.now())
  )
    return invalid();
  await doc.ref.update(
    {
      password: await bcrypt.hash(password, 10),
      resetHash: null,
      resetUntil: 0,
      emailVerified: true,
      sessionVersion: crypto.randomUUID(),
    },
    { lastUpdateTime: doc.updateTime },
  );
  res.json({ message: "Password changed. Sign in again." });
});
router.post("/verify", auth, limited, async (req, res) => {
  if (req.user.demo)
    return res
      .status(403)
      .json({ message: "Demos cannot send email or use AI." });
  if (!mailer || !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(req.user.email))
    return res.status(400).json({ message: "Check email configuration." });
  const ref = db.collection("users").doc(req.user.id),
    code = String(crypto.randomInt(100000, 1000000));
  if (req.body.code) {
    const snap = await ref.get();
    if (
      snap.data().verifyHash !== digest(req.body.code) ||
      !(snap.data().verifyUntil > Date.now())
    )
      return res.status(400).json({ message: "Invalid or expired code." });
    await ref.update(
      { verifyHash: null, emailVerified: true },
      { lastUpdateTime: snap.updateTime },
    );
    return res.json({ verified: true });
  }
  await ref.update({
    verifyHash: digest(code),
    verifyUntil: Date.now() + 600000,
  });
  await mailer.sendMail({
    to: { address: req.user.email },
    subject: "TaskFlow verification",
    text: "Your verification code is " + code + ". It expires in 10 minutes.",
  });
  res.json({ message: "Check your inbox for a verification code." });
});
router.post("/plan", auth, limited, async (req, res) => {
  if (req.user.demo)
    return res
      .status(403)
      .json({ message: "Demos cannot send email or use AI." });
  if (!req.user.verified)
    return res
      .status(403)
      .json({ message: "Verify your email in Settings or use template mode." });
  if (!ai) return res.status(503).json({ message: "AI is not configured." });
  const { goal, days } = req.body;
  if (
    typeof goal !== "string" ||
    !goal.trim() ||
    goal.length > 150 ||
    !Number.isInteger(days) ||
    days < 1 ||
    days > 14
  )
    return res.sendStatus(400);

  const ref = db.collection("users").doc(req.user.id);
  const today = new Date().toISOString().slice(0, 10);
  const configured = Number(env.AI_DAILY_LIMIT);
  const maximum =
    Number.isSafeInteger(configured) && configured > 0 ? configured : 5;
  const allowed = await db.runTransaction(async (tx) => {
    const u = (await tx.get(ref)).data();
    if (!u?.emailVerified || u.demo || u.disabled) return false;
    const used = u.aiDay === today ? u.aiCount : 0;
    if (used >= maximum) return false;
    tx.update(ref, { aiDay: today, aiCount: used + 1 });
    return true;
  });
  if (!allowed)
    return res
      .status(429)
      .json({
        message:
          "Daily AI limit reached. Use template mode or try again after midnight UTC.",
      });
  try {
    const reply = await fetch(env.AI_URL, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: "Bearer " + env.AI_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.AI_MODEL,
        max_tokens: 900,
        messages: [
          {
            role: "system",
            content:
              "Respond only with a JSON array of " +
              days +
              " short actionable task titles, one per day, to accomplish the goal.",
          },
          { role: "user", content: goal },
        ],
      }),
    });

    if (!reply.ok) throw Error();
    const text = (await reply.json()).choices[0].message.content;
    const items = JSON.parse(
      text
        .trim()
        .replace(/^\x60{3}(?:json)?/i, "")
        .replace(/\x60{3}$/, ""),
    );
    if (
      !Array.isArray(items) ||
      items.length !== days ||
      items.some((i) => typeof i !== "string" || !i.trim() || i.length > 180)
    )
      throw Error();
    res.json({ items });
  } catch (err) {
    const slow = ["TimeoutError", "AbortError"].includes(err.name);
    res
      .status(slow ? 504 : 502)
      .json({
        message:
          (slow
            ? "The AI provider took too long."
            : "The AI provider could not return a usable plan.") +
          " Uncheck AI to preview a template plan.",
      });
  }
});
async function remind() {
  if (!mailer) return;
  const today = new Date().toISOString().slice(0, 10);
  const { docs } = await db
    .collection("tasks")
    .where("remind", "==", true)
    .get();
  for (const doc of docs) {
    const t = doc.data();
    if (
      t.completed ||
      t.deleted ||
      t.remindedAt ||
      !t.dueDate ||
      t.dueDate.toDate().toISOString().slice(0, 10) > today
    )
      continue;
    // Only send to accounts that have verified mailbox access.
    const user = (await db.collection("users").doc(t.userId).get()).data();
    if (!user?.emailVerified || user.demo || user.disabled) continue;
    try {
      const claim = await doc.ref.update(
        { remindedAt: new Date() },
        { lastUpdateTime: doc.updateTime },
      );
      try {
        await mailer.sendMail({
          to: { address: user.email },
          subject: "TaskFlow deadline",
          text:
            "Due " +
            t.dueDate.toDate().toISOString().slice(0, 10) +
            "\n" +
            t.title +
            "\n" +
            env.APP_URL,
        });
      } catch {
        await doc.ref.update(
          { remindedAt: null },
          { lastUpdateTime: claim.writeTime },
        );
        console.error("Email failed, retrying next pass");
      }
    } catch (e) {
      if (e.code !== 9) console.error("Reminder delivery failed");
    }
  }
}
module.exports = { router, remind };
