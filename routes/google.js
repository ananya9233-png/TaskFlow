const { OAuth2Client } = require("google-auth-library");
const crypto = require("node:crypto");
const { normalize, validEmail, withEmail, session } = require("../accounts");
const db = require("../config/firebase");
const verifier = new OAuth2Client();
module.exports = async function google(req, res) {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience)
    return res
      .status(503)
      .json({ message: "Google sign-in is not configured." });
  let payload;
  try {
    const idToken = req.body?.credential;
    if (typeof idToken !== "string" || !idToken) throw Error();
    payload = (
      await verifier.verifyIdToken({ idToken, audience })
    ).getPayload();
    if (
      !payload?.sub ||
      payload.email_verified !== true ||
      !validEmail(normalize(payload.email))
    )
      throw Error();
  } catch {
    return res
      .status(400)
      .json({
        message: "Google could not verify this account. Try signing in again.",
      });
  }
  const email = normalize(payload.email),
    sub = payload.sub;
  const binding = db
    .collection("googleIdentities")
    .doc(crypto.createHash("sha256").update(sub).digest("hex"));
  const result = await withEmail(db, email, async (tx, docs) => {
    const link = await tx.get(binding);
    if (link.exists) {
      const d = await tx.get(db.collection("users").doc(link.data().userId));
      const u = d.data();
      if (
        !u ||
        u.disabled ||
        u.googleSub !== sub ||
        normalize(u.email) !== email
      )
        return null;
      return { id: d.id, u };
    }
    if (docs.length > 1) return null;
    const old = docs[0],
      previous = old?.data();
    if (previous?.googleSub) return null;
    // Google is not authoritative for third-party addresses without Workspace.
    const authoritative = email.endsWith("@gmail.com") || !!payload.hd;
    if (old && !authoritative) return null;
    let ref, u;
    if (previous?.emailVerified) {
      ref = old.ref;
      u = { ...previous, googleSub: sub };
      tx.update(ref, { googleSub: sub });
    } else {
      ref = db.collection("users").doc();
      if (old) {
        // Keep the original owner ID on every old task. Never transfer that ID.
        tx.update(old.ref, {
          disabled: true,
          quarantinedAt: new Date(),
          replacementId: ref.id,
          password: null,
          resetHash: null,
          resetUntil: 0,
          verifyHash: null,
          verifyUntil: 0,
          sessionVersion: crypto.randomUUID(),
        });
      }
      u = {
        email,
        name: payload.name || email.split("@")[0],
        googleSub: sub,
        emailVerified: authoritative,
        createdAt: new Date(),
      };
      tx.create(ref, u);
    }
    tx.create(binding, { userId: ref.id });
    return { id: ref.id, u };
  });
  if (!result)
    return res
      .status(409)
      .json({
        message:
          "This address needs account review. Use your original sign-in method or contact the administrator.",
      });
  session(res, result.id, result.u);
};
