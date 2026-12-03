export const PERFORMANCE_PAGE_SIZE = 20;
export const PERFORMANCE_MAX_PAGE = 100;
export const DAY_MS = 24 * 60 * 60 * 1_000;

export type PerformanceKind = "open-stage" | "scheduled-showcase";

export function parseSchedulePage(value: string | string[] | null | undefined) {
  if (value == null) return 1;
  if (typeof value !== "string" || !/^[1-9]\d{0,2}$/.test(value)) return undefined;
  const page = Number(value);
  return page <= PERFORMANCE_MAX_PAGE ? page : undefined;
}

export function boundedPerformancePage(page: number) {
  return Number.isSafeInteger(page) && page > 0
    ? Math.min(page, PERFORMANCE_MAX_PAGE)
    : 1;
}

export function performancePage<T>(rows: T[], page: number, now: Date) {
  return {
    items: rows.slice(0, PERFORMANCE_PAGE_SIZE),
    page,
    pageSize: PERFORMANCE_PAGE_SIZE,
    hasNextPage: page < PERFORMANCE_MAX_PAGE && rows.length > PERFORMANCE_PAGE_SIZE,
    serverTimeMs: now.getTime(),
  };
}
