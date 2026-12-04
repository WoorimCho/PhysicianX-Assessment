'use client';

// The job list.
//
// Grouped by WHAT STANDS IN THE WAY, not by score. A physician scrolling a list
// sorted purely on fit reads ten jobs they cannot lawfully take before reaching
// one they can.
//
//   Eligible now   nothing in the way
//   Within reach   one thing YOU can fix, usually a state licence
//   Needs an answer  we could not tell, and the review step above says why
//   Not eligible   something only the employer could change

import type { JobMatch } from '@/lib/match';

const BANDS = [
  { key: 'yes', title: 'Eligible now', blurb: 'Every requirement is met.' },
  {
    key: 'obtainable',
    title: 'Within reach',
    blurb: 'One thing stands in the way, and it is something you can do rather than something the employer decides.',
  },
  {
    key: 'later',
    title: 'Not yet, but on a known date',
    blurb: 'You meet these on every count except one that time settles by itself.',
  },
  {
    key: 'unknown',
    title: 'Needs an answer first',
    blurb: 'Something on your CV was missing or could be read two ways. Correcting it above will move these.',
  },
  { key: 'no', title: 'Not eligible', blurb: 'A requirement here is not one effort can change.' },
] as const;

function Match({ m }: { m: JobMatch }) {
  const interesting = m.gates.filter((g) => g.outcome !== 'pass');

  return (
    <div className="card">
      <div className="row">
        <h3 className="grow">
          {m.job.title}{' '}
          <span className="dim" style={{ fontWeight: 400 }}>
            · {m.job.organization}, {m.job.location.city} {m.job.location.state}
          </span>
        </h3>
        {/* Labelled, because an unlabelled percentage next to a grouping that does
            not follow it reads as a sorting bug. It is not a "match" score: it is
            how well the post suits this physician, which is a different question
            from whether they can lawfully hold it. */}
        <span className="score">
          {m.score}% <span className="dim" style={{ fontWeight: 400 }}>fit</span>
        </span>
      </div>

      {/* The "plain reasons" the brief asks for are not generated prose. A gate
          failure already IS a sentence, because the gate wrote one when it fired. */}
      {interesting.map((g) => (
        <div className="gate" key={g.gate}>
          <span className={`g-${g.outcome}`}>{g.gate}</span> — {g.reason}
          {g.remedy && <div className="remedy">{g.remedy}</div>}
        </div>
      ))}

      {m.eligible !== 'no' &&
        m.scoreReasons.map((r) => (
          <div className="note" key={r}>
            {r}
          </div>
        ))}
    </div>
  );
}

export default function Matches({ matches }: { matches: JobMatch[] }) {
  return (
    <section>
      <h2>Jobs</h2>
      <p className="sub">
        The percentage is how well a post <em>suits</em> you. The grouping is whether you can
        <em> take</em> it. They are different questions, so a job can fit you well and still be out
        of reach &mdash; which is worth seeing, because it tells you where effort would pay off.
      </p>
      {BANDS.map((band) => {
        const inBand = matches.filter((m) => m.eligible === band.key);
        if (inBand.length === 0) return null;
        return (
          <div key={band.key} style={{ marginTop: '1.5rem' }}>
            <h3>
              {band.title} <span className="dim">({inBand.length})</span>
            </h3>
            <p className="sub" style={{ marginBottom: '.75rem' }}>
              {band.blurb}
            </p>
            {inBand.map((m) => (
              <Match key={m.job.id} m={m} />
            ))}
          </div>
        );
      })}
    </section>
  );
}
