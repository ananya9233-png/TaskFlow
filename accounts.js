const { rateLimit } = require("express-rate-limit");
const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");
const normalize = (v) => (typeof v === "string" ? v.trim().toLowerCase() : "");
const validEmail = (v) => /^[^\s@,;<>]+@[^\s@,;<>]+$/.test(v);
const validPassword = (v) =>
  typeof v === "string" &&
  [...v].length >= 12 &&
  Buffer.byteLength(v) <= 72 &&
  !!v.trim();
const limit = (n) =>
  rateLimit({
    windowMs: 900000,
    limit: n,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Too many attempts. Please try again in 15 minutes." },
  });
// Only older records can have noncanonical spellings. Cache their IDs, never their passwords.
let legacy;
async function aliases(db) {
  if (!legacy)
    legacy = Promise.resolve(db.collection("users").select("email").get())
      .then(({ docs }) => {
        const map = new Map();
        for (const d of docs) {
          const raw = d.data().email,
            key = normalize(raw);
          if (key && key !== raw) map.set(key, [...(map.get(key) || []), d.id]);
        }
        return map;
      })
      .catch((e) => {
        legacy = null;
        throw e;
      });
  return legacy;
}
async function matches(db, email, tx) {
  const users = db.collection("users"),
    get = (q) => (tx ? tx.get(q) : q.get());
  const ids = (await aliases(db)).get(email) || [];
  const docs = (await get(users.where("email", "==", email))).docs;
  const found = new Map(docs.map((d) => [d.id, d]));
  for (const id of ids) {
    const d = await get(users.doc(id));
    if (d.exists && normalize(d.data().email) === email) found.set(id, d);
  }
  return [...found.values()].filter(
    (d) => !d.data().disabled && !d.data().demo,
  );
}
// Serialize competing account creations, including when the email query is empty.
async function withEmail(db, email, fn) {
  await aliases(db);
  const key = db
    .collection("accountKeys")
    .doc(crypto.createHash("sha256").update(email).digest("hex"));
  return db.runTransaction(async (tx) => {
    await tx.get(key);
    const docs = await matches(db, email, tx);
    const result = await fn(tx, docs);
    if (result) tx.set(key, { updatedAt: new Date() });
    return result;
  });
}
function session(res, id, u) {
  const user = {
    id,
    name: u.name,
    email: normalize(u.email),
    demo: !!u.demo,
    verified: !!u.emailVerified,
    googleOnly: !!u.googleSub && !u.password,
  };
  const token = jwt.sign(
    { ...user, sessionVersion: u.sessionVersion || "" },
    process.env.JWT_SECRET,
    { expiresIn: "24h" },
  );
  res.json({ success: true, token, user });
}
module.exports = {
  normalize,
  validEmail,
  validPassword,
  limit,
  matches,
  withEmail,
  session,
};
