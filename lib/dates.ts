// EVERY DURATION IN THIS APP IS COMPUTED HERE. The model is never asked for one.
//
// WHY THIS FILE EXISTS
//
//   cv-02 says "Hospitalist (locums) Aug '23 - present". Asked for years of
//   independent practice, the model answered 1, explaining "ongoing practice
//   through 2024". On 4 Dec 2026 the real answer is ~3.3 years.
//
//   It was not being careless. It does not know what day it is, and a forced
//   schema gave it no way to say so. The answer came back with status 'inferred'
//   and a reasonable-sounding note, which is worse than a blank field: it looks
//   like diligence.
//
//   minYearsExperience is a HARD GATE in jobs.json. 3.3 clears a 3-year posting;
//   1 fails it. One unflagged subtraction removes a whole band of jobs silently.
//
// There is a second reason that holds even for a model that knew the date:
// these numbers are a function of TODAY, not a fact about the CV. They change
// every month while the document does not. A value like that cannot honestly be
// stored as 'extracted'.
//
// So the model's job is to find the DATES. Arithmetic is code's job.

export type ParsedDate = {
  year: number;
  /** 1-12. Absent when the CV gave only a year. */
  month?: number;
  /** The source could honestly be read as a different date. */
  ambiguous?: boolean;
  note?: string;
};

export type Duration = {
  years: number;
  /** The date this was computed against. The number is meaningless without it. */
  asOf: string;
  /** Plain sentence showing the working, e.g. "Aug 2023 to Dec 2026". */
  basis: string;
};

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const MONTH_INDEX: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * cv-02 carries five date formats on one page, and the CV itself admits it:
 * "dates above are as on original documents (mixed formats)".
 *
 *   08/2009      13/03/2021      7/1/2020      June 2023      Aug '23
 *
 * Returns null rather than guessing. A null becomes status 'missing' upstream,
 * which a physician can see and correct. A guess cannot be corrected, because
 * nobody downstream knows a guess happened.
 */
export function parsePartialDate(raw: string): ParsedDate | null {
  const s = raw.trim();
  if (!s) return null;

  // ISO: 2023-08, 2023-08-15
  let m = s.match(/^(\d{4})-(\d{1,2})(?:-\d{1,2})?$/);
  if (m) return { year: +m[1], month: clampMonth(+m[2]) };

  // MM/YYYY: 08/2009
  m = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (m) return { year: +m[2], month: clampMonth(+m[1]) };

  // D/M/YYYY or M/D/YYYY: 13/03/2021 is certain, 7/1/2020 is not.
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const a = +m[1];
    const b = +m[2];
    const year = +m[3];

    // A value over 12 can only be the day, which settles the order.
    if (a > 12) return { year, month: clampMonth(b) };
    if (b > 12) return { year, month: clampMonth(a) };

    // Both <= 12. Genuinely two-way. Do NOT silently pick one.
    return {
      year,
      month: clampMonth(b),
      ambiguous: true,
      note:
        `"${s}" reads as either ${MONTH_NAMES[clampMonth(b) - 1]} ${a} or ` +
        `${MONTH_NAMES[clampMonth(a) - 1]} ${b}, ${year}. Taken as day/month, ` +
        `since this CV uses that form elsewhere (13/03/2021). Please confirm.`,
    };
  }

  // Month name + year: June 2023, Aug '23, Sept 2023, Aug 23
  m = s.match(/^([A-Za-z]{3,9})\.?\s*'?(\d{2,4})$/);
  if (m) {
    const month = MONTH_INDEX[m[1].slice(0, 3).toLowerCase()];
    if (month) return { year: expandYear(+m[2]), month };
  }

  // Bare year: 2016
  m = s.match(/^(\d{4})$/);
  if (m) return { year: +m[1] };

  return null;
}

/**
 * Years from `from` until `to` (default: now).
 *
 * When the CV gave no month, July is assumed rather than January. Assuming
 * January systematically overstates experience by up to a full year, always in
 * the physician's favour, which is the wrong direction to be wrong in when the
 * number feeds a hard gate. Mid-year halves the worst case and is unbiased.
 */
export function durationYears(from: ParsedDate, to: Date = new Date()): Duration {
  const fromMonth = from.month ?? 7;
  const months = (to.getFullYear() - from.year) * 12 + (to.getMonth() + 1 - fromMonth);
  const years = Math.max(0, Math.round((months / 12) * 10) / 10);

  return {
    years,
    asOf: to.toISOString().slice(0, 10),
    basis: `${format(from)} to ${MONTH_NAMES[to.getMonth()]} ${to.getFullYear()}`,
  };
}

export function format(d: ParsedDate): string {
  return d.month ? `${MONTH_NAMES[d.month - 1]} ${d.year}` : `${d.year}`;
}

function clampMonth(n: number): number {
  return Math.min(12, Math.max(1, n));
}

/** "'23" -> 2023. CVs do not contain dates from the 2070s. */
function expandYear(n: number): number {
  if (n >= 100) return n;
  return n > 50 ? 1900 + n : 2000 + n;
}
