// Preloaded by the isolated account scenario only. Never deliver real mail.
const assert = require("node:assert/strict");
const { writeFile } = require("node:fs/promises");
assert.equal(process.env.RESEND_API_KEY, "fixture-only");
assert.equal(new URL(process.env.KC_SHOWCASE_TEST_ORIGIN).hostname, "127.0.0.1");
const originalFetch = globalThis.fetch;
globalThis.fetch = async function fixtureFetch(input, init) {
  if (String(input?.url ?? input) !== "https://api.resend.com/emails")
    return originalFetch(input, init);
  const message = JSON.parse(init.body);
  assert.equal(message.to[0], "fixture@example.test");
  const link = message.text.split("\n").find((line) => line.startsWith("http://"));
  assert.equal(new URL(link).origin, process.env.KC_SHOWCASE_TEST_ORIGIN);
  await writeFile(process.env.KC_FIXTURE_MAIL, link, { flag: "wx", mode: 0o600 });
  return Response.json({ id: "fixture" });
};
