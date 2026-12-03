export interface DiffEntry {
  path: string;
  from: unknown;
  to: unknown;
}

function flatten(
  value: unknown,
  prefix = '',
  out: Record<string, unknown> = {},
) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value))
      flatten(v, prefix ? `${prefix}.${k}` : k, out);
  } else if (prefix) {
    out[prefix] = value;
  }
  return out;
}

/** Field-level diff of before/after states. Used for the audit log and the UI state diff viewer. */
export function diffState(before: unknown, after: unknown): DiffEntry[] {
  const a = flatten(before ?? {});
  const b = flatten(after ?? {});
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .sort()
    .filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    .map((k) => ({ path: k, from: a[k], to: b[k] }));
}
