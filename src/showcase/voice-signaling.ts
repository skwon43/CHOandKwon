// A missing response is ambiguous. Retry the same handshake message once,
// never a reaction, a terminal leave, or a server-side refusal.
export class VoiceRejected extends Error {}

export async function publishHandshake(
  publish: () => Promise<void>,
  current: () => boolean,
  lifetime: AbortSignal,
) {
  try {
    await publish();
  } catch (error) {
    if (error instanceof VoiceRejected || lifetime.aborted || !current()) throw error;
    await new Promise<void>((resolve) => {
      function done() {
        clearTimeout(timer);
        lifetime.removeEventListener("abort", done);
        resolve();
      }
      const timer = setTimeout(done, 250);
      lifetime.addEventListener("abort", done, { once: true });
    });
    if (lifetime.aborted || !current()) throw error;
    await publish();
  }
}

export function livePollTimeout(joined: boolean, handshaking: boolean) {
  // The initial request can also provision relay credentials. Give an
  // in-flight offer a little headroom without slowing idle failure detection.
  return !joined ? 6000 : handshaking ? 3200 : 2000;
}
