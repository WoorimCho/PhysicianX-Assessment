// SERVER ONLY.
//
// A route handler never ships to the browser, and that is the entire reason the
// model call lives here rather than in page.tsx: GEMINI_API_KEY would otherwise
// be readable by anyone who opens devtools.
//
// That is the honest answer to "why is this server-side?" -- a security boundary,
// not a framework ritual.

import { extractProfile } from '@/lib/extract';
import { deriveYears } from '@/lib/derive';
import { loadJobs } from '@/lib/jobs';
import { track, countStatuses } from '@/lib/analytics';

export const runtime = 'nodejs';

// THIS NUMBER IS A LIE AND IT IS LEFT HERE DELIBERATELY.
//
// Measured extractions: 85s, 212s, 239s, 480s, 618s. Four of five exceed 120.
// `next dev` ignores maxDuration, which is the only reason this has ever worked.
//
// So the app CANNOT BE DEPLOYED as it stands. Raising the number does not fix it
// either: hosts cap it well below ten minutes, and a browser holding an open
// connection for that long is not a product whatever the server allows.
//
// Two things follow, and both are about scale rather than this one route:
//
//   1. Extraction has to stop blocking. Accept the upload, return immediately,
//      do the work in a queue, tell the physician when the profile is ready.
//      That is the fix, and I ran out of time for it.
//
//   2. The response cache is a DIRECTORY ON ONE MACHINE. Fine for one process,
//      meaningless across several: each instance would miss, re-extract, and
//      re-pay. Shared state belongs in shared storage.
//
// Left at a realistic ceiling rather than a fictional one, because a comment
// naming the contradiction is more use than a number that hides it.
export const maxDuration = 120;

export async function POST(req: Request) {
  const form = await req.formData();
  const cv = form.get('cv');

  if (!(cv instanceof File)) {
    return Response.json({ error: 'No file uploaded under the field name "cv".' }, { status: 400 });
  }

  // Size check BEFORE reading the body. arrayBuffer() pulls the whole upload into
  // memory, so without this a single large file is a denial of service and a
  // handful of them is an outage. A physician CV is a few hundred KB; 10MB is
  // already generous. Gemini's own ceiling is 50MB.
  const MAX_BYTES = 10 * 1024 * 1024;
  if (cv.size > MAX_BYTES) {
    return Response.json(
      { error: `That file is ${(cv.size / 1024 / 1024).toFixed(1)}MB. The limit is 10MB.` },
      { status: 413 },
    );
  }

  // FOUR WAYS AN UPLOAD CAN BE WRONG, AND FOUR DIFFERENT SENTENCES.
  //
  // Empty, renamed and truncated are different facts, and telling someone their
  // empty file "is not a PDF, it may have been renamed" sends them looking for a
  // problem they do not have. This is the same rule the review step follows: a
  // failed read and a blank section never share a message.

  if (cv.size === 0) {
    return Response.json(
      { error: `"${cv.name}" is empty - 0 bytes. The file may not have finished saving.` },
      { status: 400 },
    );
  }

  const bytes = Buffer.from(await cv.arrayBuffer());

  // Magic bytes, not the Content-Type header. The browser reports type from the
  // file extension, so a renamed .docx arrives claiming to be a PDF.
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return Response.json(
      { error: `"${cv.name}" is not a PDF. The name says it is, but the file itself is not - it may have been renamed.` },
      { status: 415 },
    );
  }

  // A complete PDF ends with %%EOF. A valid header without one means the file was
  // cut off mid-transfer or mid-save. Catching it HERE rather than at the model
  // saves a request against a 20-a-day quota and gives a sentence the physician
  // can act on, instead of whatever the API would have said.
  if (!bytes.subarray(-2048).toString('latin1').includes('%%EOF')) {
    return Response.json(
      { error: `"${cv.name}" looks incomplete - the end of the file is missing. Try uploading it again.` },
      { status: 400 },
    );
  }

  try {
    const { profile, cached, ms, usage } = await extractProfile(bytes);

    // THE GATE. Uploading the assessment brief itself is a valid PDF that is not
    // a CV. Returning a profile full of nulls would look like a bad CV rather
    // than the wrong document.
    const doc = profile.document as { isPhysicianCV?: boolean; appearsToBe?: string } | undefined;
    if (doc?.isPhysicianCV === false) {
      track({ name: 'cv_extracted', ms, cached, isPhysicianCV: false, statuses: {} });
      return Response.json(
        {
          notACV: true,
          appearsToBe: doc.appearsToBe ?? 'not a physician CV',
          name: cv.name,
        },
        { status: 422 },
      );
    }

    // The model gave us dates. Code turns them into years, because code knows
    // what day it is.
    const derived = deriveYears(profile as never);

    track({
      name: 'cv_extracted',
      ms,
      cached,
      isPhysicianCV: true,
      statuses: countStatuses(profile),
    });

    // The jobs go to the browser WITH the profile, and matching happens there.
    //
    // Extraction has to be server-side because the API key must not leave it.
    // Matching is the opposite case: a pure function over data, no secrets, no
    // I/O. Sending the jobs once means a correction in the review step re-ranks
    // instantly instead of waiting on a round trip -- which is what makes it feel
    // like reviewing rather than resubmitting a form.
    return Response.json({
      profile: { ...profile, ...derived },
      jobs: loadJobs(),
      _meta: { cached, ms, file: cv.name, usage },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[extract]', message);
    return Response.json({ error: message }, { status: 502 });
  }
}
