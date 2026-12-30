const { test } = require("node:test");
const assert = require("node:assert/strict");
const mail = require("./mail");
const settings = {
  RENDER: "true",
  APP_URL: "https://taskflow.example",
  GMAIL_CLIENT_ID: "sender-id",
  GMAIL_CLIENT_SECRET: "secret",
  GMAIL_REFRESH_TOKEN: "refresh",
  MAIL_FROM: "sender@example.test",
};
test("Gmail requires complete sender settings and a trusted app URL", () => {
  assert.equal(mail({ ...settings, GMAIL_REFRESH_TOKEN: "" }), null);
  assert.equal(mail({ ...settings, APP_URL: "http://public.example" }), null);
});
test("Gmail sends one MIME message with the configured identity over HTTPS", async () => {
  let requests = 0;
  const service = mail(settings, {
    setCredentials: (c) => assert.deepEqual(c, { refresh_token: "refresh" }),
    getAccessToken: async () => ({ token: "access" }),
    getTokenInfo: async () => ({ scopes: [mail.scope] }),
    request: async (opts) => {
      requests++;
      assert.equal(
        opts.url,
        "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      );
      assert.equal(opts.method, "POST");
      const raw = Buffer.from(opts.data.raw, "base64url").toString();
      assert.match(raw, /From: TaskFlow <sender@example.test>/);
      assert.match(raw, /To: reader@example.test/);
      assert.match(raw, /Subject: TaskFlow verification/);
      assert.match(raw, /Code 123456/);
      return { data: { id: "sent" } };
    },
  });
  await service.verify();
  assert.equal(requests, 0);
  await service.sendMail({
    to: { address: "reader@example.test" },
    subject: "TaskFlow verification",
    text: "Code 123456",
  });
  await assert.rejects(
    service.sendMail({ to: { address: "a@example.test,b@example.test" } }),
  );
  assert.equal(requests, 1);
});
