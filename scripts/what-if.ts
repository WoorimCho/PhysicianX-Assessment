// Which corrections actually change the answer?
//
// Written after a correction in the review step appeared to do nothing. It did
// not: changing Fortier's board status moves three jobs. The problem was that
// boardStatus was a text input, so every keystroke on the way to "eligible" was
// an invalid value.
//
// Worth keeping, because "this field is editable" and "editing this field changes
// your results" are different claims, and only one of them is interesting.
//
//   npx tsx scripts/what-if.ts

import * as fs from 'node:fs';
import { deriveYears } from '../lib/derive';
import { matchJobs } from '../lib/match';
import { loadJobs } from '../lib/jobs';

const jobs = loadJobs();
const profiles = fs.readdirSync('.cache').filter(f => f.endsWith('.json'))
  .map(f => JSON.parse(fs.readFileSync(`.cache/${f}`, 'utf8')))
  .filter(d => d.identity);

function bands(p: any) {
  const m = matchJobs({ ...p, ...deriveYears(p) }, jobs);
  return Object.fromEntries(m.map(x => [x.job.id, x.eligible]));
}

for (const p of profiles) {
  const name = p.identity.fullName.value;
  const before = bands(p);

  const edits: [string, any][] = [
    ['boardStatus -> certified', { ...p, boardStatus: { ...p.boardStatus, value: 'certified' } }],
    ['boardStatus -> eligible',  { ...p, boardStatus: { ...p.boardStatus, value: 'eligible' } }],
    ['work auth -> no sponsorship needed', { ...p, workAuthorization: { ...p.workAuthorization, value: { unrestrictedUS: true, needs: 'none' } } }],
    ['work auth -> needs H-1B', { ...p, workAuthorization: { ...p.workAuthorization, value: { unrestrictedUS: false, needs: 'h1b' } } }],
  ];

  console.log(`\n${'='.repeat(60)}\n${name}  (board ${p.boardStatus.value}, ${p.workAuthorization.value.needs})`);
  for (const [label, edited] of edits) {
    const after = bands(edited);
    const moved = Object.keys(before).filter(id => before[id] !== after[id]);
    if (!moved.length) { console.log(`  ${label.padEnd(36)} nothing moves`); continue; }
    console.log(`  ${label}`);
    for (const id of moved) {
      const j = jobs.find(x => x.id === id)!;
      console.log(`      ${id}  ${before[id]} -> ${after[id]}   ${j.title} (${j.location.state})`);
    }
  }
}
