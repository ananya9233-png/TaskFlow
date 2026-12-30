const jwt = require("jsonwebtoken");
const db = require("../config/firebase");
module.exports = async function verifyToken(req, res, next) {
  try {
    req.user = jwt.verify(
      req.headers.authorization?.split(" ")[1],
      process.env.JWT_SECRET,
    );
    if (!req.user.id) throw Error();
  } catch {
    return res.status(401).json({ message: "Please sign in again." });
  }
  const user = (await db.collection("users").doc(req.user.id).get()).data();
  if (
    !user ||
    user.disabled ||
    (user.demo && !(user.demoExpires > Date.now())) ||
    (user.sessionVersion || "") !== (req.user.sessionVersion || "")
  )
    return res.status(401).json({ message: "Session expired." });
  req.user.demo = !!user.demo;
  req.user.email = user.email;
  req.user.verified = !!user.emailVerified;
  next();
};
