// Runs the matcher against whatever profiles are already in .cache/ and the real
// jobs.json. No API call, no quota, instant.
//
// This is the point of caching responses: the matching half of the product can be
// built and argued with while extraction costs ten minutes and a daily allowance.
//
//   npx tsx scripts/check-match.ts

import * as fs from 'node:fs';
import { deriveYears } from '../lib/derive';
import { matchJobs } from '../lib/match';
import { loadJobs } from '../lib/jobs';

const jobs = loadJobs();

// SKIP, DO NOT FAIL.
//
// .cache/ is gitignored, so a fresh clone has no directory at all -- readdirSync
// threw ENOENT before the empty check below could run. Found by actually cloning
// into a temp folder, which is also where `tsx` turned out never to be a
// dependency.
//
// A check that needs optional data has no business failing the suite over its
// absence. `npm run check` is in the README, and a reviewer who has not uploaded
// a CV yet should see "nothing to check here", not a stack trace.
const cached = !fs.existsSync('.cache')
  ? []
  : fs
      .readdirSync('.cache')
      .filter((f) => f.endsWith('.json'))
      .map((f) => ({ file: f, data: JSON.parse(fs.readFileSync(`.cache/${f}`, 'utf8')) }))
      .filter((c) => c.data.identity); // skips the not-a-CV gate response

if (cached.length === 0) {
  console.log('\nNo extracted profiles cached yet, so there is nothing to match against.');
  console.log('Upload a CV at http://localhost:3000 and run this again.\n');
  process.exit(0);
}

for (const { data } of cached) {
  const profile = { ...data, ...deriveYears(data) };
  const name = profile.identity?.fullName?.value ?? '(unnamed)';

  console.log(`\n${'='.repeat(70)}\n${name}`);
  console.log(
    `${profile.specialty?.value ?? '?'} | board ${profile.boardStatus?.value ?? '?'} | ` +
      `${profile.yearsIndependentPractice?.value ?? '?'}y independent, ` +
      `${profile.yearsIncludingTraining?.value ?? '?'}y incl. training`,
  );

  const matches = matchJobs(profile, jobs);
  const counts: Record<string, number> = { yes: 0, obtainable: 0, later: 0, unknown: 0, no: 0 };
  for (const m of matches) counts[m.eligible]++;
  console.log(
    `\n${counts.yes} eligible now · ${counts.obtainable} within reach · ${counts.later} not yet · ` +
      `${counts.unknown} needs a question answered · ${counts.no} not eligible\n`,
  );

  for (const m of matches) {
    const mark = { yes: ' OK ', obtainable: 'NEAR', later: 'WAIT', unknown: ' ?? ', no: ' -- ' }[m.eligible];
    console.log(`[${mark}] ${String(m.score).padStart(3)}%  ${m.job.id}  ${m.job.title} (${m.job.location.state})`);

    // Only print the gates that are doing work. A pass needs no explanation.
    for (const g of m.gates) {
      if (g.outcome === 'pass') continue;
      console.log(`           ${g.outcome.toUpperCase().padEnd(10)} ${g.reason}`);
      if (g.remedy) console.log(`                      -> ${g.remedy}`);
    }
    if (m.eligible !== 'no') for (const r of m.scoreReasons) console.log(`           fit      ${r}`);
  }
}
console.log();
