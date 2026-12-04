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

const cached = fs
  .readdirSync('.cache')
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ file: f, data: JSON.parse(fs.readFileSync(`.cache/${f}`, 'utf8')) }))
  .filter((c) => c.data.identity); // skip the gate response and the old spike entry

if (cached.length === 0) {
  console.error('No extracted profiles in .cache/ yet. Upload a CV first.');
  process.exit(1);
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
