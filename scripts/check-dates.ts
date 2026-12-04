// Not a test framework, and deliberately not one. Plain assertions that run in
// one command, need no dependency, and cost no API quota.
//
// The case that matters is the last one. It is the regression test for the only
// wrong answer the extraction has produced so far.
//
//   npx tsx scripts/check-dates.ts

import { parsePartialDate, durationYears, format } from '../lib/dates';

let failures = 0;

function check(label: string, actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  const ok = a === e;
  if (!ok) failures++;
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${label}`);
  if (!ok) console.log(`         expected ${e}\n         actual   ${a}`);
}

console.log('\nparsing the five formats cv-02 uses on one page\n');

check("Aug '23",     parsePartialDate("Aug '23"),    { year: 2023, month: 8 });
check('June 2023',   parsePartialDate('June 2023'),  { year: 2023, month: 6 });
check('08/2009',     parsePartialDate('08/2009'),    { year: 2009, month: 8 });
check('2016',        parsePartialDate('2016'),       { year: 2016 });

// 13 cannot be a month, so the order is settled. Not ambiguous.
check('13/03/2021 is certain',
  parsePartialDate('13/03/2021'), { year: 2021, month: 3 });

// Both parts <= 12, so it is genuinely two-way. Must say so.
check('7/1/2020 is flagged ambiguous',
  parsePartialDate('7/1/2020')?.ambiguous, true);

console.log('\nrefusing to guess\n');

check('prose returns null',   parsePartialDate('chief resident'), null);
check('empty returns null',   parsePartialDate('   '),            null);

console.log('\nthe regression test\n');

// cv-02: "Hospitalist (locums) Aug '23 - present", read on 4 December 2026.
const start = parsePartialDate("Aug '23")!;
const today = new Date(2026, 11, 4); // local, month is 0-indexed
const d = durationYears(start, today);

check('Aug 2023 to Dec 2026 is 3.3 years', d.years, 3.3);
check('shows its working',  d.basis, 'Aug 2023 to Dec 2026');
check('records the as-of date', d.asOf.slice(0, 7), '2026-12');

console.log(`
  The model answered 1 year for this field, reasoning "through 2024".
  Computed here: ${d.years} years (${d.basis}).
  Error avoided: ${(d.years - 1).toFixed(1)} years on a HARD GATE.
`);

console.log('\nthe month-unknown rule\n');

// No month on the CV: assume mid-year, not January. January would overstate
// experience by up to a year, always in the physician's favour, which is the
// wrong direction when the number feeds a pass/fail gate.
check('bare year assumes July',
  durationYears({ year: 2023 }, today).years, 3.4);

console.log(
  failures === 0
    ? '\nAll checks passed.\n'
    : `\n${failures} CHECK(S) FAILED.\n`,
);
process.exit(failures === 0 ? 0 : 1);
