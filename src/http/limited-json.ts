// Bound bytes before decoding, even for a chunked request with no length.
export async function limitedJson(request: Request, limit: number) {
  if (Number(request.headers.get("content-length")) > limit)
    return { status: 413 } as const;
  const reader = request.body?.getReader();
  if (!reader) return { status: 400 } as const;
  try {
    let total = 0,
      text = "";
    const decoder = new TextDecoder("utf-8", { fatal: true });
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        void reader.cancel().catch(() => {});
        return { status: 413 } as const;
      }
      text += decoder.decode(value, { stream: true });
    }
    return {
      status: 200,
      value: JSON.parse(text + decoder.decode()) as unknown,
    } as const;
  } catch {
    return { status: 400 } as const;
  } finally {
    reader.releaseLock();
  }
}
