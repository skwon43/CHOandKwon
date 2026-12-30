// This address is intentionally public. Reject display names, lists and URI parameters.
export function supportContact(raw: string | undefined) {
  const address = raw?.trim();
  return address &&
    address.length <= 254 &&
    /^[a-z0-9_.+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address)
    ? address
    : null;
}
