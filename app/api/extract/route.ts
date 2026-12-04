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

export const runtime = 'nodejs';

// One call can take a while. 690 seconds was observed once under load.
export const maxDuration = 120;

export async function POST(req: Request) {
  const form = await req.formData();
  const cv = form.get('cv');

  if (!(cv instanceof File)) {
    return Response.json({ error: 'No file uploaded under the field name "cv".' }, { status: 400 });
  }

  const bytes = Buffer.from(await cv.arrayBuffer());

  // Check magic bytes, not the Content-Type header. The browser reports type from
  // the file extension, so a renamed .docx arrives claiming to be a PDF.
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return Response.json({ error: `"${cv.name}" is not a PDF. It may have been renamed.` }, { status: 415 });
  }

  try {
    const { profile, cached, ms, usage } = await extractProfile(bytes);

    // THE GATE. Uploading the assessment brief itself is a valid PDF that is not
    // a CV. Returning a profile full of nulls would look like a bad CV rather
    // than the wrong document.
    const doc = profile.document as { isPhysicianCV?: boolean; appearsToBe?: string } | undefined;
    if (doc?.isPhysicianCV === false) {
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
