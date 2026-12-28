import { createHmac } from "node:crypto";
import { isIP } from "node:net";

export function iceUrls(raw: string | undefined, kind: "stun" | "turn") {
  const urls = new Set<string>();
  for (const input of raw?.split(",") ?? []) {
    const url = input.trim().replace(/^(stuns?|turns?):\/\//, "$1:");
    const match =
      /^(stuns?|turns?):(\[[\da-fA-F:]+\]|[A-Za-z0-9.-]+)(?::(\d{1,5}))?(\?transport=(?:udp|tcp))?$/.exec(
        url,
      );
    if (!match) continue;
    const [, scheme, host, port, transport] = match;
    if (
      !scheme.startsWith(kind) ||
      (transport &&
        (kind === "stun" || (scheme === "turns" && transport.endsWith("udp"))))
    )
      continue;
    if (port && (Number(port) < 1 || Number(port) > 65535)) continue;
    if (
      host.startsWith("[")
        ? isIP(host.slice(1, -1)) !== 6
        : host.length > 253 ||
          host
            .split(".")
            .some(
              (part) =>
                !part || part.length > 63 || part.startsWith("-") || part.endsWith("-"),
            )
    )
      continue;
    urls.add(url);
    if (urls.size >= 4) break;
  }
  return [...urls];
}

// coturn REST temporary credentials. A single show lasts at most ten minutes.
export function voiceRelay(
  config: { urls?: string; secret?: string },
  connection: string,
  now = Date.now(),
) {
  const secret = config.secret?.trim();
  if (!secret || secret.length < 32) return;
  const urls = iceUrls(config.urls, "turn");
  if (!urls.length) return;
  const username = `${Math.floor(now / 1000) + 900}:${connection}`;
  return {
    urls,
    username,
    credential: createHmac("sha1", secret).update(username).digest("base64"),
  };
}
