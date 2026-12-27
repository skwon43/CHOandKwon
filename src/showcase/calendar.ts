type EventInfo = {
  id: string;
  startsAt: string;
  endsAt: string;
  title: string | null;
  artistName: string | null;
};
const stamp = (s: string) =>
  new Date(s)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const clean = (s: string) => s.replace(/[\r\n]+/g, " ").replace(/[\\;,]/g, "\\$&");
function fold(s: string) {
  const encode = new TextEncoder();
  let bytes = 0,
    line = "";
  for (const char of s) {
    const len = encode.encode(char).length;
    if (bytes + len > 75) {
      line += "\r\n ";
      bytes = 1;
    }
    line += char;
    bytes += len;
  }
  return line;
}
export function eventCalendar(s: EventInfo, link: string, now = new Date()) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//FIRST STAGE//Showcase//EN",
    "BEGIN:VEVENT",
    `UID:${clean(s.id)}@first-stage`,
    `DTSTAMP:${stamp(now.toISOString())}`,
    `DTSTART:${stamp(s.startsAt)}`,
    `DTEND:${stamp(s.endsAt)}`,
    "SUMMARY:" +
      clean([s.artistName, s.title].filter(Boolean).join(" / ") || "First Stage"),
    `URL:${link.replace(/[\r\n]/g, "")}`,
    "LOCATION:SUBLEVEL 01",
    "BEGIN:VALARM",
    "TRIGGER:-PT10M",
    "ACTION:DISPLAY",
    "DESCRIPTION:First Stage",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n");
}
export function remaining(ms: number) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
