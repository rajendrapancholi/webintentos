export type SearchParams = Promise<
  Record<string, string | string[] | undefined>
>;

export const first = (v: string | string[] | undefined) =>
  (Array.isArray(v) ? v[0] : v) || undefined;

// ?ids=a&ids=b aur ?ids=a,b both of them work
export function parseIds(v: string | string[] | undefined) {
  const list = Array.isArray(v) ? v : v ? [v] : [];
  return [
    ...new Set(
      list
        .flatMap((s) => s.split(','))
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}
