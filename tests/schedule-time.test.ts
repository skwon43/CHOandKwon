import { expect, test } from "vitest";
import {
  parseScheduleInstant,
  scheduleCommandSchema,
} from "../src/showcase/schedule-input";

test.each([
  ["2026-12-04T00:00+09:00", "Asia/Tokyo", "2026-12-03T15:00:00.000Z"],
  ["2026-12-04T00:00Z", "Asia/Tokyo", "2026-12-04T00:00:00.000Z"],
  ["2027-11-07T01:30-04:00", "America/New_York", "2027-11-07T05:30:00.000Z"],
  ["2027-11-07T01:30-05:00", "America/New_York", "2027-11-07T06:30:00.000Z"],
  ["2027-03-14T03:00:01.1-04:00", "America/New_York", "2027-03-14T07:00:01.100Z"],
])("resolves %s in %s to one UTC instant", (value, zone, expected) => {
  expect(parseScheduleInstant(value, zone)?.toISOString()).toBe(expected);
});

test.each([
  ["2027-11-07T01:30", "America/New_York"],
  ["2027-03-14T02:30-04:00", "America/New_York"],
  ["2027-03-14T02:30-05:00", "America/New_York"],
  ["2027-07-01T02:30-05:00", "America/New_York"],
  ["2027-02-29T00:00Z", "UTC"],
  ["0000-01-01T00:00Z", "UTC"],
  ["2027-12-03T24:00Z", "UTC"],
  ["2027-12-03T00:00-00:00", "UTC"],
  ["2027-12-03T00:00Z", "Mars/Noon"],
  ["2027-12-03T00:00Z", "+09:00"],
])("rejects unsupported or ambiguous time %s in %s", (value, zone) => {
  expect(parseScheduleInstant(value, zone)).toBeNull();
});

test("rejects client-supplied role and turnover beyond the supported range", () => {
  const requestId = "0d114605-786a-4ba3-ab51-339e557d2afa";
  const editionId = "9db06c78-d81f-473e-83bc-730987e5f5d9";
  expect(
    scheduleCommandSchema.safeParse({
      action: "publish-edition",
      requestId,
      editionId,
      role: "operator",
    }).success,
  ).toBe(false);
  expect(
    scheduleCommandSchema.safeParse({
      action: "add-slot",
      requestId,
      editionId,
      startsAt: "2027-12-03T00:00Z",
      turnoverSeconds: 301,
    }).success,
  ).toBe(false);
});
