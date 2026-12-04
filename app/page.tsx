'use client';

// THE SERVER/CLIENT BOUNDARY IS THAT ONE LINE ABOVE, AND IT IS HERE FOR ONE REASON:
// useState.
//
// A component that keeps state between renders, or responds to onChange/onSubmit,
// has to run in the browser. A server component renders once on the server and can
// do neither. layout.tsx has no state, so it stays on the server.
//
// If asked "why is this one a client component and that one isn't?", the answer is
// not "that's how Next.js works". It is: this file needs useState, that one doesn't.
// Marking everything 'use client' would work and would be wrong -- it ships code to
// the browser that never needed to go there.

import { useState } from 'react';

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);

  // Three outcomes, not two. "We could not read this", "this is not a CV" and
  // "here is the profile" are different facts and must not share a rendering.
  const [notACV, setNotACV] = useState<{ appearsToBe: string; name: string } | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;

    setBusy(true);
    setError(null);
    setResult(null);
    setNotACV(null);

    // FormData is how a file crosses from browser to server. Not JSON: a PDF is
    // binary, so putting it in JSON would mean base64 and a third more bytes.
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

      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setResult(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>CV to profile</h1>
      <p>Upload a physician CV as a PDF.</p>

      <form onSubmit={onSubmit}>
        <input
          type="file"
          accept="application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <button type="submit" disabled={!file || busy} style={{ marginLeft: '0.5rem' }}>
          {busy ? 'Reading...' : 'Extract'}
        </button>
      </form>

      {/*
        A FAILED CALL MUST NOT LOOK LIKE AN EMPTY CV.
        This is the Brooks case in the UI: his CV has a "Licensure:" heading with
        nothing under it. "We could not read this" and "this section was blank" are
        different facts and must never render the same way.
      */}
      {error && (
        <div style={{ marginTop: '1rem', padding: '0.75rem', border: '1px solid #c00', borderRadius: 4 }}>
          <strong>Could not read this CV.</strong>
          <div style={{ fontSize: '0.9em', marginTop: '0.25rem' }}>{error}</div>
          <div style={{ fontSize: '0.9em', marginTop: '0.5rem' }}>
            Nothing was extracted, so nothing below is missing &mdash; try again.
          </div>
        </div>
      )}

      {notACV && (
        <div style={{ marginTop: '1rem', padding: '0.75rem', border: '1px solid #a60', borderRadius: 4 }}>
          <strong>This does not look like a physician CV.</strong>
          <div style={{ fontSize: '0.9em', marginTop: '0.25rem' }}>
            <code>{notACV.name}</code> appears to be {notACV.appearsToBe}.
          </div>
          <div style={{ fontSize: '0.9em', marginTop: '0.5rem' }}>
            Nothing was extracted, deliberately. Building a profile out of this would
            produce one that looks real and is not.
          </div>
        </div>
      )}

      {result != null && (
        <pre style={{ marginTop: '1rem', padding: '0.75rem', background: '#f4f4f4', borderRadius: 4, overflowX: 'auto' }}>
          {JSON.stringify(result, null, 2)}
        </pre>
      )}
    </main>
  );
}
