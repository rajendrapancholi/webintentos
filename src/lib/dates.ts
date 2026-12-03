const IST_OFFSET_MS = 330 * 60_000; // UTC+5:30
const DAY_MS = 86_400_000;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

const istStartOfDay = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - IST_OFFSET_MS);
};
const toYmd = (d: Date) =>
  new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

/**
 * "Last month" date range in IST: [from, to), meaning `to` is exclusive.
 * Use gte: from and lt: to in queries.
 */
export function lastMonthRange(now: Date = new Date()) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = ist.getUTCMonth();
  return {
    from: new Date(Date.UTC(y, m - 1, 1) - IST_OFFSET_MS),
    to: new Date(Date.UTC(y, m, 1) - IST_OFFSET_MS),
  };
}

/**
 * Inclusive dates from URL (2026-10-01 .. 2026-10-31) -> query range [from, to).
 * If the format is invalid, that boundary remains undefined.
 */
export function paramsToRange(from?: string, to?: string) {
  return {
    from: from && YMD.test(from) ? istStartOfDay(from) : undefined,
    to:
      to && YMD.test(to)
        ? new Date(istStartOfDay(to).getTime() + DAY_MS)
        : undefined,
  };
}

/** Query range [from, to) -> inclusive dates for URL parameters. */
export function rangeToParams(range: { from: Date; to: Date }) {
  return {
    from: toYmd(range.from),
    to: toYmd(new Date(range.to.getTime() - 1)),
  };
}
