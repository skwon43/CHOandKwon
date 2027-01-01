import { readdir, readFile } from "node:fs/promises";
import { afterAll, expect, test, vi } from "vitest";
import { database } from "../src/db/database";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({
  after: (task: () => Promise<void>) => {
    delivery.push(task());
  },
}));

vi.mock("../src/db/database", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { Kysely, PGliteDialect } = await import("kysely");
  const pglite = new PGlite();
  const folder = "src/db/migrations";
  for (const file of (await readdir(folder))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    await pglite.exec(await readFile(`${folder}/${file}`, "utf8"));
  }
  return {
    database: new Kysely({ dialect: new PGliteDialect({ pglite }) }),
    persistDatabase: async () => {},
  };
});

const delivery: Promise<void>[] = [];
const origin = "http://127.0.0.1:3000";
afterAll(() => database.destroy());

test("a successful reset revokes other reset links and the old session", async () => {
  vi.stubEnv("RESEND_API_KEY", "local-fixture-key");
  vi.stubEnv("KC_RESET_EMAIL_FROM", "qa@example.test");
  vi.stubEnv("BETTER_AUTH_URL", origin);
  const fetcher = vi.fn(
    async (_url: string, _init: RequestInit) => new Response(null, { status: 200 }),
  );
  vi.stubGlobal("fetch", fetcher);
  try {
    const { auth } = await import("../src/auth/server");
    const post = (path: string, data: object) =>
      auth.handler(
        new Request(`${origin}/api/auth/${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: origin },
          body: JSON.stringify(data),
        }),
      );
    const email = "recover@example.test";
    const oldPassword = "Original-fixture-password!";
    const newPassword = "Replacement-fixture-password!";
    const signedUp = await post("sign-up/email", {
      name: "Recover Fixture",
      email,
      password: oldPassword,
    });
    expect(signedUp.ok).toBe(true);
    const cookie = signedUp.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const getSession = () =>
      auth.handler(
        new Request(`${origin}/api/auth/get-session`, { headers: { cookie } }),
      );
    expect(await (await getSession()).json()).toMatchObject({ user: { email } });

    const redirectTo = `${origin}/auth/recover`;
    const request = (recipient: string) =>
      post("request-password-reset", { email: recipient, redirectTo });
    const unknown = await request("unknown@example.test");
    const known = await request(email);
    expect(unknown.ok && known.ok).toBe(true);
    expect(await unknown.json()).toEqual(await known.json());
    await Promise.all(delivery);
    expect(fetcher).toHaveBeenCalledTimes(1);
    function resetLink(index: number) {
      const [endpoint, init] = fetcher.mock.calls[index];
      expect(endpoint).toBe("https://api.resend.com/emails");
      const mail = JSON.parse(String(init.body)) as { to: string[]; text: string };
      expect(mail.to).toEqual([email]);
      const link = mail.text.match(/http:\/\/[^\s]+/)?.[0];
      if (!link) throw new Error("Missing local reset link");
      return link;
    }
    const link = resetLink(0);
    const confirmation = await auth.handler(new Request(link));
    const location = new URL(confirmation.headers.get("location") ?? "", origin);
    expect(location.pathname).toBe("/auth/recover");
    const token = location.searchParams.get("token");
    expect(token).toBeTruthy();

    // Both emails must work until a password change actually succeeds.
    expect((await request(email)).ok).toBe(true);
    await Promise.all(delivery);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const otherLink = resetLink(1);
    expect(otherLink !== link).toBe(true);
    const openOther = async () => {
      const result = await auth.handler(new Request(otherLink));
      return new URL(result.headers.get("location") ?? "", origin).searchParams;
    };
    const openTabToken = (await openOther()).get("token");
    expect(openTabToken).toBeTruthy();
    expect((await post("reset-password", { token, newPassword })).ok).toBe(true);
    const reopened = await openOther();
    expect(reopened.has("token")).toBe(false);
    expect(reopened.get("error")).toBe("INVALID_TOKEN");
    const staleForm = await post("reset-password", {
      token: openTabToken,
      newPassword: oldPassword,
    });
    expect(staleForm.status).toBe(400);
    expect((await post("reset-password", { token, newPassword })).ok).toBe(false);
    expect(await (await getSession()).json()).toBeNull();
    expect((await post("sign-in/email", { email, password: oldPassword })).ok).toBe(
      false,
    );
    expect((await post("sign-in/email", { email, password: newPassword })).ok).toBe(
      true,
    );
    // The fourth request in the same local window must be rate limited,
    // even if the account credentials are correct.
    const validSignIn = () => post("sign-in/email", { email, password: newPassword });
    expect((await validSignIn()).status).toBe(200);
    expect((await validSignIn()).status).toBe(429);
    expect((await request("unknown@example.test")).status).toBe(429);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
