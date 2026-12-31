// Only carry a known destination tag through an email. Never forward a search,
// reservation action, arbitrary URL or the reset token into the sign-in link.
const destinations = [
  ["first", "/tracks?guide=first"],
  ["studio", "/tracks"],
  ["venue", "/venue"],
  ["library", "/library"],
  ["lineup", "/showcases"],
  ["book", "/showcases/reservations"],
  ["discover", "/discover"],
] as const;

export function recoveryHref(returnTo: string) {
  const tag = destinations.find(([, path]) => returnTo === path)?.[0];
  return tag ? `/auth/recover?next=${tag}` : "/auth/recover";
}

export function recoveryLinks(next?: string | string[]) {
  const target = destinations.find(([tag]) => next === tag)?.[1];
  return {
    recovery: target ? recoveryHref(target) : "/auth/recover",
    signIn: target
      ? `/auth?mode=signin&returnTo=${encodeURIComponent(target)}`
      : "/auth?mode=signin",
  };
}
