import { expect, test } from "vitest";
import { ByteLimitExceeded, limitByteStream } from "../src/media/byte-stream";

test("rejects an over-limit multipart stream without relying on Content-Length", async () => {
  const form = new FormData();
  form.set(
    "file",
    new Blob([new Uint8Array(256)], { type: "image/png" }),
    "sample.png",
  );
  const request = new Request("http://127.0.0.1", { method: "PUT", body: form });
  expect(request.headers.has("content-length")).toBe(false);
  const response = new Response(
    limitByteStream(request.body as ReadableStream<Uint8Array>, 128, {
      preventCancel: true,
    }),
    { headers: request.headers },
  );
  await expect(response.formData()).rejects.toBeInstanceOf(ByteLimitExceeded);
});
