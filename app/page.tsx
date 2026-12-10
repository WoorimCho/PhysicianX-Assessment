'use client';

// THE SERVER/CLIENT BOUNDARY IS THAT ONE LINE ABOVE, AND IT IS HERE FOR ONE REASON:
// useState.
//
// A component that keeps state between renders, or responds to onChange, has to
// run in the browser. layout.tsx has no state, so it stays on the server.
// Marking everything 'use client' would work and would be wrong: it ships code to
// the browser that never needed to go there.
//
// Note what this file does NOT do: call Gemini. That happens in the route handler,
// because GEMINI_API_KEY must never reach the browser. Matching is the opposite
// case -- a pure function over data already here, no secrets -- so it runs below,
// and a correction re-ranks the jobs as you type instead of waiting on the server.

import { useMemo, useRef, useState } from 'react';
import Review, { type Profile } from './components/Review';
import Matches from './components/Matches';
import { matchJobs, type Job } from '@/lib/match';
import { track } from '@/lib/analytics';

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  // Two shapes of failure, and they do not deserve the same words. A file we
  // refused at the door (empty, renamed, truncated) is the physician's file being
  // wrong. A failed extraction is OUR side failing on a file that was fine - and
  // only that case needs "nothing below is missing", because only that case could
  // be mistaken for a CV that was genuinely blank.
  const [error, setError] = useState<{ message: string; rejected: boolean } | null>(null);
  const [notACV, setNotACV] = useState<{ appearsToBe: string; name: string } | null>(null);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [meta, setMeta] = useState<Record<string, unknown> | null>(null);

  // Fields already reported as corrected, so the event fires ONCE each.
  // onEdit runs on every keystroke, so without this, typing "Cardiology" logs ten
  // events. The useful signal is WHICH fields the physician did not trust, not how
  // many characters they typed - and a real collector would drown in the latter.
  const corrected = useRef<Set<string>>(new Set());

  // Re-runs on every keystroke in the review step. It is a pure function over
  // data already in the browser, so this costs nothing and needs no round trip.
  const matches = useMemo(
    () => (profile && jobs.length ? matchJobs(profile as never, jobs) : []),
    [profile, jobs],
  );

  function onEdit(key: string, value: unknown) {
    // The field NAME and the status it had, never what they typed. A field
    // corrected often is a schema defect, not a user error.
    if (!corrected.current.has(key)) {
      corrected.current.add(key);
      track({
        name: 'field_corrected',
        field: key,
        previousStatus: profile?.[key]?.status ?? 'unknown',
      });
    }

    setProfile((p) =>
      p
        ? {
            ...p,
            // A physician's own answer is never 'inferred' or 'ambiguous'. Once
            // they have corrected a field it is simply known, and the badge should
            // stop asking them about it.
            [key]: { ...p[key], value, status: 'extracted', note: 'You corrected this.' },
          }
        : p,
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;

    setBusy(true);
    setError(null);
    setNotACV(null);
    setProfile(null);
    corrected.current.clear(); // a new CV is a new physician

    const body = new FormData();
    body.append('cv', file);

    try {
      const res = await fetch('/api/extract', { method: 'POST', body });
      const json = await res.json();

      // Not an error. The pipeline worked and correctly declined the document.
      if (json.notACV) {
        setNotACV({ appearsToBe: json.appearsToBe, name: json.name });
        return;
      }
      if (!res.ok) {
        // 4xx means we refused the file. 5xx means extraction broke.
        setError({ message: json.error ?? `HTTP ${res.status}`, rejected: res.status < 500 });
        return;
      }

      setProfile(json.profile);
      setJobs(json.jobs);
      setMeta(json._meta);

      // Fired once per upload, not on every keystroke: the question is whether a
      // physician ever sees a job they could take, not how often React renders.
      const shown = matchJobs(json.profile, json.jobs);
      const bands: Record<string, number> = {};
      for (const m of shown) bands[m.eligible] = (bands[m.eligible] ?? 0) + 1;
      track({ name: 'matches_shown', bands, topRankedScore: shown[0]?.score ?? 0 });
    } catch (err) {
      setError({ message: err instanceof Error ? err.message : String(err), rejected: false });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>CV to profile</h1>
      <p className="sub">Upload a physician CV as a PDF.</p>

      <form onSubmit={onSubmit} className="row">
        <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button type="submit" className="primary" disabled={!file || busy}>
          {busy ? 'Reading the CV...' : 'Extract'}
        </button>
      </form>

      {busy && (
        <p className="sub" style={{ marginTop: '.75rem' }}>
          This takes a few minutes on the free tier. Already-seen CVs come back instantly from cache.
        </p>
      )}

      {/* THREE OUTCOMES, NEVER SHARING A RENDERING.
          An empty profile from a failed call must not look like a CV whose
          sections were genuinely blank -- which is the real case in cv-03, where
          "Licensure:" is a heading with nothing under it. */}
      {error && (
        <div className="banner error">
          <strong>{error.rejected ? 'That file cannot be used.' : 'Could not read this CV.'}</strong>
          <div className="note">{error.message}</div>
          {!error.rejected && (
            <div className="note">
              Nothing was extracted, so nothing below is missing. This is our side failing, not your
              CV. Try again.
            </div>
          )}
        </div>
      )}

      {notACV && (
        <div className="banner notcv">
          <strong>This does not look like a physician CV.</strong>
          <div className="note">
            <code>{notACV.name}</code> appears to be {notACV.appearsToBe}.
          </div>
          <div className="note">
            Nothing was extracted, deliberately. Building a profile out of this would produce one
            that looks real and is not.
          </div>
        </div>
      )}

      {profile && (
        <>
          <Review profile={profile} onEdit={onEdit} />
          <Matches matches={matches} />
          {meta && (
            <div className="meta">
              {String(meta.file)} · {meta.cached ? 'from cache' : `${Math.round(Number(meta.ms) / 1000)}s`}
              {meta.usage ? ` · ${(meta.usage as Record<string, number>).total_output_tokens} output tokens, ${(meta.usage as Record<string, number>).total_thought_tokens} thought tokens` : ''}
            </div>
          )}
        </>
      )}
    </main>
  );
}
