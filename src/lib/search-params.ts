export type SearchParams = Record<string, string | string[] | undefined>;

export function getParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Normalize a URL search term before it reaches PostgreSQL or a form. */
export function normalizeSearchTerm(
  value: string | string[] | undefined,
  maxLength: number,
): string {
  return (getParam(value) ?? '').replaceAll('\0', '').trim().slice(0, maxLength).toWellFormed();
}

/**
 * Cap accepted page numbers to keep database offsets in range. At 50 items per page, this
 * covers five million rows.
 */
export const MAX_PAGE = 100_000;

/**
 * Accept decimal integers between 1 and MAX_PAGE. Invalid and zero values select the first
 * page. A large integer, including one that converts to Infinity, selects the last page.
 */
export function parsePageNumber(value: string | string[] | undefined): number {
  const raw = getParam(value)?.trim() ?? '';
  if (!/^\d+$/.test(raw)) {
    return 1;
  }

  const page = Number(raw);
  return Math.min(Math.max(page, 1), MAX_PAGE);
}
