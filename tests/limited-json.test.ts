import { expect, it } from "vitest";
import { limitedJson } from "../src/http/limited-json";

it("checks stream bytes, does not trust Content-Length and rejects broken JSON", async () => {
  const request = (s: string, h?: string) =>
    new Request("https://first.example", {
      method: "POST",
      body: s,
      headers: h ? { "Content-Length": h } : {},
    });
  expect(await limitedJson(request('"한"'), 5)).toEqual({ status: 200, value: "한" });
  expect((await limitedJson(request('"한"', "1"), 4)).status).toBe(413);
  expect((await limitedJson(request("[]", "1000"), 4)).status).toBe(413);
  expect((await limitedJson(request("{"), 400)).status).toBe(400);
});
