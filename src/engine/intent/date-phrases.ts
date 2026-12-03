const IST_OFFSET_MS = 330 * 60_000;

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const MONTH_ALIASES: [string, number][] = [
  ...MONTHS.map((m, i) => [m, i] as [string, number]),
  ['jan', 0],
  ['feb', 1],
  ['apr', 3],
  ['jun', 5],
  ['jul', 6],
  ['aug', 7],
  ['sept', 8],
  ['sep', 8],
  ['oct', 9],
  ['nov', 10],
  ['dec', 11],
];

export type YmdRange = { from: string; to: string };
export type DateParse =
  | { type: 'range'; range: YmdRange; label?: string }
  | { type: 'vague'; phrase: string }
  | { type: 'none' };

const iso = (y: number, m: number, d: number) =>
  new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const fmt = (ymd: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(ymd));

export const describeRange = (r: YmdRange) =>
  r.from === r.to ? fmt(r.from) : `${fmt(r.from)} to ${fmt(r.to)}`;

export function parseDatePhrase(
  input: string,
  now: Date = new Date(),
): DateParse {
  const s = input.toLowerCase();
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const Y = ist.getUTCFullYear();
  const M = ist.getUTCMonth();
  const D = ist.getUTCDate();
  const today = iso(Y, M, D);
  const dow = new Date(Date.UTC(Y, M, D)).getUTCDay(); // 0 = Sunday
  const thisMonday = D - ((dow + 6) % 7);

  const found = (range: YmdRange, phrase: string): DateParse => ({
    type: 'range',
    range,
    label: `"${phrase}" means ${describeRange(range)}`,
  });

  const isoRange = s.match(
    /(\d{4}-\d{2}-\d{2})\s*(?:to|-|-|until|through|and)\s*(\d{4}-\d{2}-\d{2})/,
  );
  if (isoRange) {
    const [a, b] = [isoRange[1], isoRange[2]].sort();
    return { type: 'range', range: { from: a, to: b } };
  }
  const isoOne = s.match(/\d{4}-\d{2}-\d{2}/);
  if (isoOne)
    return { type: 'range', range: { from: isoOne[0], to: isoOne[0] } };

  if (/\b(?:last|previous|prior)\s+month\b/.test(s)) {
    return found({ from: iso(Y, M - 1, 1), to: iso(Y, M, 0) }, 'last month');
  }
  if (/\b(?:this|current)\s+month\b|\bmonth to date\b/.test(s)) {
    return found({ from: iso(Y, M, 1), to: today }, 'this month');
  }
  const lastN = s.match(/\b(?:last|past|previous)\s+(\d{1,3})\s+days?\b/);
  if (lastN && +lastN[1] >= 1 && +lastN[1] <= 366) {
    return found(
      { from: iso(Y, M, D - (+lastN[1] - 1)), to: today },
      `last ${lastN[1]} days`,
    );
  }
  if (/\b(?:last|previous)\s+week\b/.test(s)) {
    return found(
      { from: iso(Y, M, thisMonday - 7), to: iso(Y, M, thisMonday - 1) },
      'last week',
    );
  }
  if (/\b(?:this|current)\s+week\b/.test(s))
    return found({ from: iso(Y, M, thisMonday), to: today }, 'this week');
  if (/\byesterday\b/.test(s)) {
    const y = iso(Y, M, D - 1);
    return found({ from: y, to: y }, 'yesterday');
  }
  if (/\btoday\b/.test(s)) return found({ from: today, to: today }, 'today');
  if (/\b(?:last|previous)\s+year\b/.test(s))
    return found(
      { from: iso(Y - 1, 0, 1), to: iso(Y - 1, 11, 31) },
      'last year',
    );
  if (/\b(?:this|current)\s+year\b/.test(s))
    return found({ from: iso(Y, 0, 1), to: today }, 'this year');

  for (const [alias, m] of MONTH_ALIASES) {
    const m1 = s.match(new RegExp(`\\b${alias}\\b(?:\\s*,?\\s*(\\d{4}))?`));
    if (!m1) continue;
    if (
      alias === 'may' &&
      !/\b(?:in|for|of|during|from|since)\s+may\b|\bmay\s+\d{4}\b/.test(s)
    )
      continue;
    const year = m1[1] ? +m1[1] : m <= M ? Y : Y - 1;
    let to = iso(year, m + 1, 0);
    if (to > today) to = today; // chal rahe mahine ka future hissa nahi
    return found(
      { from: iso(year, m, 1), to },
      `${alias[0].toUpperCase()}${alias.slice(1)}${m1[1] ? ` ${m1[1]}` : ''}`,
    );
  }

  const vague = s.match(
    /\b(recent(?:ly)?|lately|these days|the other day|a while ago|(?:few|couple of)\s+(?:days|weeks)|some time)\b/,
  );
  if (vague) return { type: 'vague', phrase: vague[1] };

  return { type: 'none' };
}

/** Clarification options*/
export const phraseRange = (phrase: string, now?: Date) => {
  const r = parseDatePhrase(phrase, now);
  return r.type === 'range' ? r.range : undefined;
};
