export type MicrophoneError =
  | "permission"
  | "missingInput"
  | "unavailable"
  | "device"
  | "signal";

export function captureMicrophoneError(error: unknown): MicrophoneError {
  if (!(error instanceof Error)) return "device";
  switch (error.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "permission";
    case "NotFoundError":
    case "OverconstrainedError":
      return "missingInput";
    default:
      return "device";
  }
}
