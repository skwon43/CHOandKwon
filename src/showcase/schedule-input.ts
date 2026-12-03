import { z } from "zod";

export const DEFAULT_SLOT_SECONDS = 600;
export const MAX_TURNOVER_SECONDS = 300;

const requestId = z.uuid();
const editionId = z.uuid();
const time = z.string().trim().min(1).max(35);

export const scheduleCommandSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("create-edition"),
    requestId,
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).optional(),
    startsAt: time,
    endsAt: time,
    timeZone: z.string().trim().min(1).max(80),
  }),
  z.strictObject({
    action: z.literal("add-slot"),
    requestId,
    editionId,
    startsAt: time,
    endsAt: time.optional(),
    turnoverSeconds: z.number().int().min(0).max(MAX_TURNOVER_SECONDS).optional(),
    bookable: z.boolean().optional(),
  }),
  z.strictObject({ action: z.literal("publish-edition"), requestId, editionId }),
  z.strictObject({ action: z.literal("withdraw-edition"), requestId, editionId }),
]);

export type ShowcaseScheduleCommand = z.infer<typeof scheduleCommandSchema>;

const timestamp =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;

/** A numeric offset must describe the local clock of the selected IANA zone. */
export function parseScheduleInstant(value: string, timeZone: string): Date | null {
  const match = timestamp.exec(value);
  if (!match || !/^[a-z]/i.test(timeZone)) return null;

  let zone: Intl.DateTimeFormat;
  try {
    zone = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    return null;
  }

  const [, date, clock, seconds = "00", fraction = "0", offset] = match;
  if (date.startsWith("0000-")) return null;
  const ms = fraction.padEnd(3, "0");
  const local = `${date}T${clock}:${seconds}`;
  const calendar = new Date(`${local}.${ms}Z`);
  if (
    !Number.isFinite(calendar.getTime()) ||
    calendar.toISOString() !== `${local}.${ms}Z`
  )
    return null;
  if (offset === "Z") return calendar;
  if (offset === "-00:00") return null;

  const instant = new Date(`${local}.${ms}${offset}`);
  if (!Number.isFinite(instant.getTime())) return null;
  const parts = Object.fromEntries(
    zone.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
  const localInZone = `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
  return localInZone === local ? instant : null;
}
