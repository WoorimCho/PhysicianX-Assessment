// What happens when the model returns a shape the matcher did not expect?
//
// Schema enforcement is a contract with a model, not a type system. The reply is
// parsed JSON: nothing has validated it into Field<T> before the matcher reads it.
// If a wrong type throws, the physician gets a blank screen, which is the worst of
// the three outcomes this app is careful to keep separate.
//
// Each case below is something a model could plausibly return.
//
//   npx tsx scripts/check-robustness.ts

import { matchJobs } from '../lib/match';
import { deriveYears } from '../lib/derive';
import { loadJobs } from '../lib/jobs';

const jobs = loadJobs();

const F = (value: unknown, status = 'extracted') => ({ value, status });

const CASES: [string, unknown][] = [
  ['completely empty object', {}],
  ['every field null', {
    specialty: F(null), boardStatus: F(null), licenses: F(null),
    workAuthorization: F(null), inTraining: F(null), skills: F(null),
  }],
  ['fields present but value key missing', { specialty: { status: 'extracted' }, licenses: { status: 'missing' } }],
  ['licenses is a STRING, not an array', { specialty: F('Cardiology'), licenses: F('NY, active') }],
  ['licenses is an array of STRINGS', { specialty: F('Cardiology'), licenses: F(['NY', 'MA']) }],
  ['licence objects missing jurisdiction', { specialty: F('Cardiology'), licenses: F([{ status: 'active' }]) }],
  ['skills is a string', { specialty: F('Cardiology'), skills: F('echo, stress testing') }],
  ['skills array missing the disclaimed flag', { specialty: F('Cardiology'), skills: F([{ name: 'echo' }]) }],
  ['workAuthorization is a string', { specialty: F('Cardiology'), workAuthorization: F('H-1B') }],
  ['workAuthorization missing needs', { specialty: F('Cardiology'), workAuthorization: F({ unrestrictedUS: false }) }],
  ['needs is a value the enum does not allow', { specialty: F('Cardiology'), workAuthorization: F({ unrestrictedUS: false, needs: 'o1' }) }],
  ['boardStatus is a number', { specialty: F('Cardiology'), boardStatus: F(3) }],
  ['specialty is an array', { specialty: F(['Cardiology', 'Internal Medicine']) }],
  ['years are strings not numbers', {
    specialty: F('Cardiology'),
    yearsIndependentPractice: { value: '5.4', status: 'inferred' },
  }],
  ['dates are nonsense', {
    specialty: F('Cardiology'),
    independentPracticeStartDate: F('sometime after the war'),
    residencyStartDate: F('!!!'),
  }],
  ['a date in the future', { specialty: F('Cardiology'), independentPracticeStartDate: F('June 2099') }],
  ['preferredLocations is a string', { specialty: F('Cardiology'), preferredLocations: F('New York') }],
  ['null profile', null],
];

let crashes = 0;

for (const [label, profile] of CASES) {
  try {
    const p = profile as Record<string, never>;
    const withYears = { ...p, ...deriveYears(p ?? ({} as never)) };
    const out = matchJobs(withYears as never, jobs);
    const bands = out.reduce<Record<string, number>>((a, m) => ((a[m.eligible] = (a[m.eligible] ?? 0) + 1), a), {});
    console.log(`  ok    ${label.padEnd(44)} ${JSON.stringify(bands)}`);
  } catch (err) {
    crashes++;
    console.log(`  CRASH ${label}`);
    console.log(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

console.log(
  crashes === 0
    ? '\nNothing threw. A bad shape degrades into "unknown" rather than a blank screen.\n'
    : `\n${crashes} CRASH(ES). Each one is a white screen in front of a physician.\n`,
);
process.exit(crashes === 0 ? 0 : 1);
