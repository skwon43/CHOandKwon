export const DISCOVERY_QUERY_MAX_LENGTH = 100;
export const DISCOVERY_PAGE_SIZE = 20;
export const DISCOVERY_MAX_PAGE = 100;

export type DiscoveryQuery = { q: string; page: number };

export function pageResult<Item>(rows: Item[], page: number) {
  return {
    items: rows.slice(0, DISCOVERY_PAGE_SIZE),
    page,
    pageSize: DISCOVERY_PAGE_SIZE,
    hasNextPage: page < DISCOVERY_MAX_PAGE && rows.length > DISCOVERY_PAGE_SIZE,
  };
}

export function parseDiscoveryQuery(params: {
  q?: string | string[];
  page?: string | string[];
}): DiscoveryQuery | null {
  const { q = "", page = "1" } = params;
  if (
    typeof q !== "string" ||
    q.length > DISCOVERY_QUERY_MAX_LENGTH ||
    /[\p{Cc}\p{Cs}]/u.test(q) ||
    typeof page !== "string" ||
    !/^[1-9]\d{0,2}$/.test(page)
  ) {
    return null;
  }

  const pageNumber = Number(page);
  return pageNumber <= DISCOVERY_MAX_PAGE ? { q: q.trim(), page: pageNumber } : null;
}

export function isPublicId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}
