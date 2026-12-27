// Never expose provider messages or distinguish an unknown account from a bad password.
export function signInFailure(status: number | undefined) {
  if (status === 429) return "signInLimited";
  if (status === 401) return "invalidCredentials";
  return "signInUnavailable";
}
