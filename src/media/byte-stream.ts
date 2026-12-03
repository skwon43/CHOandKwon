export class ByteLimitExceeded extends Error {}

export function limitByteStream(
  stream: ReadableStream<Uint8Array>,
  maximum: number,
  options?: StreamPipeOptions,
) {
  let length = 0;
  return stream.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        length += chunk.byteLength;
        if (length > maximum) throw new ByteLimitExceeded();
        controller.enqueue(chunk);
      },
    }),
    options,
  );
}
