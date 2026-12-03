import { expect, test } from "vitest";
import { localScheduleDay } from "../src/app/showcases/public-schedule-dates";

test("groups the same UTC performance under the attendee's local date", () => {
  const performanceTime = new Date("2026-12-04T01:00:00Z");
  expect(localScheduleDay(performanceTime, "UTC")).toBe("2026-12-04");
  expect(localScheduleDay(performanceTime, "America/New_York")).toBe("2026-12-03");
  expect(localScheduleDay(performanceTime, "Asia/Seoul")).toBe("2026-12-04");
});

test("local New Year and repeated fall-back time keep stable calendar keys", () => {
  const newYear = new Date("2027-01-01T00:00:00Z");
  expect(localScheduleDay(newYear, "America/New_York")).toBe("2026-12-31");
  expect(localScheduleDay(newYear, "Asia/Seoul")).toBe("2027-01-01");
  for (const offset of ["-04:00", "-05:00"]) {
    const repeatedTime = new Date(`2026-11-01T01:30:00${offset}`);
    expect(localScheduleDay(repeatedTime, "America/New_York")).toBe("2026-11-01");
  }
});
