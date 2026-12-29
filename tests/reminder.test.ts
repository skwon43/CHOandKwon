import { expect, it } from "vitest";
import { attendancePrefix, leadMs, savedShow } from "../src/showcase/reminder";

it("only wakes for upcoming, valid public performances", () => {
  const key = `${attendancePrefix}a1234567-1234-4321-8999-321098765432`;
  const date = "2027-01-01T20:00:00Z",
    time = Date.parse(date);
  expect(savedShow(key, date, time - leadMs - 23)?.delay).toBe(23);
  expect(savedShow(key, date, time - leadMs)?.delay).toBe(0);
  expect(savedShow(key, date, time)).toBeUndefined();
  expect(savedShow(key, "bad", time)).toBeUndefined();
  expect(savedShow(`${attendancePrefix}../other`, date, 0)).toBeUndefined();
});
