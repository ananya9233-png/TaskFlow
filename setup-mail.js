const { OAuth2Client } = require("google-auth-library");
const http = require("node:http");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { createInterface } = require("node:readline/promises");
const { scope, file } = require("./mail");

async function setup() {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  let installed;
  try {
    const location = (
      await prompt.question(
        "Path to the Google Desktop OAuth JSON in Downloads: ",
      )
    )
      .trim()
      .replace(/^["']|["']$/g, "");
    installed = JSON.parse(fs.readFileSync(location, "utf8")).installed;
    if (!installed?.client_id || !installed.client_secret) throw Error();
    if (
      fs.existsSync(file) &&
      (
        await prompt.question(
          "Replace your saved TaskFlow sender? Type yes to continue: ",
        )
      ).trim() !== "yes"
    )
      return;
  } finally {
    prompt.close();
  }
  const server = http.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const redirect = "http://127.0.0.1:" + server.address().port + "/";
    const client = new OAuth2Client(
      installed.client_id,
      installed.client_secret,
      redirect,
    );
    const state = crypto.randomBytes(32).toString("hex");
    const { codeVerifier, codeChallenge } =
      await client.generateCodeVerifierAsync();
    const url = client.generateAuthUrl({
      scope: [scope, "openid", "email"],
      access_type: "offline",
      prompt: "consent",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });
    let timer;
    const callback = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error()), 300000);
      server.on("request", (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
        const u = new URL(req.url, redirect);
        if (
          req.method !== "GET" ||
          req.headers.host !== new URL(redirect).host ||
          u.pathname !== "/" ||
          u.searchParams.get("state") !== state
        ) {
          res.writeHead(400).end();
          return;
        }
        const code = u.searchParams.get("code");
        res.end(
          "Return to your TaskFlow terminal to check the result. You can close this tab.",
        );
        if (code) resolve(code);
        else reject(Error());
      });
    });
    console.log(
      "Open this consent link in your browser within five minutes. Choose the Gmail account that will send TaskFlow mail. Keep the link private.\n" +
        url,
    );
    const code = await callback.finally(() => clearTimeout(timer));
    const { tokens } = await client.getToken({ code, codeVerifier });
    if (
      !tokens.refresh_token ||
      !tokens.id_token ||
      !tokens.scope?.split(" ").includes(scope)
    )
      throw Error();
    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: installed.client_id,
    });
    const identity = ticket.getPayload();
    if (!identity.email_verified || !identity.email) throw Error();
    const settings = {
      GMAIL_CLIENT_ID: installed.client_id,
      GMAIL_CLIENT_SECRET: installed.client_secret,
      GMAIL_REFRESH_TOKEN: tokens.refresh_token,
      MAIL_FROM: identity.email,
    };
    const temp = file + "." + crypto.randomUUID();
    fs.writeFileSync(temp, JSON.stringify(settings, null, 2), {
      mode: 0o600,
      flag: "wx",
    });
    fs.renameSync(temp, file);
    console.log(
      "Sender saved outside the project. Run npm.cmd run check:mail, then restart TaskFlow.",
    );
  } finally {
    server.close();
  }
}
setup().catch(() => {
  console.error(
    "Setup failed or timed out. Check the Desktop JSON, test user, Gmail send consent and network, then retry.",
  );
  process.exitCode = 1;
});
