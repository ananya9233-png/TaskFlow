const router = require("express").Router();
const bcrypt = require("bcryptjs");
const db = require("../config/firebase");
const {
  normalize,
  validEmail,
  validPassword,
  limit,
  matches,
  withEmail,
  session,
} = require("../accounts");
router.post("/register", limit(6), async (req, res) => {
  const { name, password } = req.body || {},
    email = normalize(req.body?.email);
  if (
    typeof name !== "string" ||
    !name.trim() ||
    !validEmail(email) ||
    !validPassword(password)
  )
    return res
      .status(400)
      .json({
        message:
          "Enter a name, valid email and a password of at least 12 characters and at most 72 UTF-8 bytes.",
      });
  const ref = db.collection("users").doc(),
    hash = await bcrypt.hash(password, 10);
  const created = await withEmail(db, email, (tx, docs) => {
    if (docs.length) return false;
    tx.create(ref, {
      email,
      name: name.trim(),
      password: hash,
      createdAt: new Date(),
    });
    return true;
  });
  if (!created) return res.status(400).json({ message: "User already exists" });
  res
    .status(201)
    .json({
      success: true,
      message: "Account created successfully",
      userId: ref.id,
    });
});
router.post("/login", limit(12), async (req, res) => {
  const { email: raw, password } = req.body || {},
    email = normalize(raw);
  const invalid = () =>
    res.status(400).json({ message: "Invalid email or password" });
  if (!email || typeof password !== "string") return invalid();
  const docs = await matches(db, email);
  const hits = [];
  for (const d of docs) {
    const hash = d.data().password;
    if (typeof hash === "string" && (await bcrypt.compare(password, hash)))
      hits.push(d);
  }
  const exact = hits.filter((d) => d.data().email.trim() === raw.trim());
  const [doc] = hits.length === 1 ? hits : exact.length === 1 ? exact : [];
  if (!doc) return invalid();
  session(res, doc.id, doc.data());
});
router.post("/google", limit(15), require("./google"));
router.post("/demo", limit(5), require("../demo").create);
module.exports = router;
