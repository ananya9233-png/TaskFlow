const { OAuth2Client } = require("google-auth-library");
const nodemailer = require("nodemailer");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const scope = "https://www.googleapis.com/auth/gmail.send";
const file = path.join(os.homedir(), ".taskflow-gmail.json");
const keys = [
  "GMAIL_CLIENT_ID",
  "GMAIL_CLIENT_SECRET",
  "GMAIL_REFRESH_TOKEN",
  "MAIL_FROM",
];
function config(env) {
  if (!env.RENDER && !keys.some((k) => env[k]) && fs.existsSync(file)) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, "utf8"));
      return { ...env, ...Object.fromEntries(keys.map((k) => [k, saved[k]])) };
    } catch {
      return env;
    }
  }
  return env;
}
function originOK(value) {
  try {
    const u = new URL(value);
    return (
      u.origin === value.replace(/\/$/, "") &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(u.hostname)))
    );
  } catch {
    return false;
  }
}
function createMailer(env, suppliedClient) {
  const cfg = config(env);
  if (!originOK(cfg.APP_URL) || !keys.every((k) => cfg[k]?.trim())) return null;
  const client =
    suppliedClient ||
    new OAuth2Client(cfg.GMAIL_CLIENT_ID, cfg.GMAIL_CLIENT_SECRET);
  client.setCredentials({ refresh_token: cfg.GMAIL_REFRESH_TOKEN });
  // Nodemailer only builds MIME bytes in memory. Gmail handles delivery.
  const composer = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
    newline: "windows",
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  return {
    async verify() {
      const { token } = await client.getAccessToken();
      const info = await client.getTokenInfo(token);
      if (!info.scopes.includes(scope)) throw Error("Missing Gmail permission");
    },
    async sendMail({ to, subject, text }) {
      if (!/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(to?.address || ""))
        throw Error("Invalid recipient");
      const { message } = await composer.sendMail({
        from: { name: "TaskFlow", address: cfg.MAIL_FROM },
        to: { address: to.address },
        subject,
        text,
      });
      const result = await client.request({
        url: "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
        method: "POST",
        data: { raw: message.toString("base64url") },
        timeout: 15000,
        retry: false,
      });
      if (!result.data?.id)
        throw Error("Gmail did not confirm delivery request");
      return { messageId: result.data.id };
    },
  };
}
module.exports = Object.assign(createMailer, { scope, file });
if (require.main === module) {
  require("dotenv").config({ quiet: true });
  const mailer = createMailer(process.env);
  if (!mailer) {
    console.error(
      "Set APP_URL to your site origin and run npm.cmd run setup:mail locally, or configure all four Gmail sender variables on Render.",
    );
    process.exitCode = 1;
  } else
    mailer
      .verify()
      .then(() => console.log("Gmail authorization verified. No email sent."))
      .catch(() => {
        console.error(
          "Gmail verification failed. Check your connection and reauthorize the sender if needed.",
        );
        process.exitCode = 1;
      });
}
