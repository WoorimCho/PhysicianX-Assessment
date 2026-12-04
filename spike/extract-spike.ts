/**
 * THROWAWAY SPIKE. Kept in the repository deliberately, and EXCLUDED FROM THE
 * TYPECHECK in tsconfig.json.
 *
 * It is not application code. It is the lab notebook: it records the three
 * questions that had to be answered before any of this could be designed, and
 * what the answers turned out to be. The first commit in this repo is this file,
 * because de-risking came before building.
 *
 * It does not compile against the app's dependencies on purpose. The --text
 * branch imports pdf-parse, which exists to isolate one variable if native PDF
 * input had failed. It did not fail, so pdf-parse was never added -- installing
 * a dependency the app does not use, purely to make a throwaway file typecheck,
 * is the wrong trade. Run `npm i pdf-parse` if you ever want that branch.
 *
 *
 * Purpose: answer three unverified questions before Wednesday, in one run.
 *
 *   Q1. Does the Interactions API work as documented?
 *       YES, verified 4 Dec. One call returned schema-valid JSON on the first parse.
 *   Q2. Does PDF input compose with response_format + schema? (UNDOCUMENTED. Every
 *       structured-output example in the docs passes a plain string.)
 *       YES, verified 4 Dec. A 37KB PDF part alongside an enforced schema returned
 *       correct, parseable JSON. The pipeline can send the PDF whole and skip text
 *       extraction -- which is what keeps this two-column CV's reading order intact.
 *       NOTE: an earlier 503 was briefly mistaken for proof of this. It was not.
 *       Only a 200 settles it, because a capacity rejection can be thrown before
 *       the body is ever validated.
 *   Q3. Does the model actually USE the status field, or does it mark everything
 *       'extracted' and quietly defeat the whole review step?
 *       PARTLY -- and the gap IS the finding. It used 'extracted' and 'inferred'
 *       correctly and never once said 'extracted' for something it had derived.
 *       But it never reached for 'ambiguous'. On the single genuinely two-way
 *       field it silently chose a reading, computed a number, and got it wrong by
 *       2.3 years. See THE DATE TRAP below.
 *
 * THE DATE TRAP (the most useful thing this spike found)
 *
 *   cv-02 says: residency 7/1/2020 - June 2023, then "Hospitalist (locums) Aug '23
 *   - present". Today is 4 Dec 2026, so independent practice is ~3.3 years.
 *
 *   The model answered 1, noting "ongoing practice through 2024". It does not know
 *   what day it is, and nothing in a forced schema makes it say so. The status came
 *   back 'inferred' -- honest about BEING derived, silent about being derived from
 *   a wrong "now".
 *
 *   minYearsExperience is a HARD GATE. 3.3 passes a 3-year job; 1 fails it. One
 *   unflagged arithmetic error silently removes a whole band of jobs.
 *
 *   => Never let the model do date arithmetic. Have it extract the DATES, and
 *      compute every duration in code against the real current date. Deterministic
 *      where it can be; the model only where reading is genuinely required.
 *
 * Q3 is the one that matters. If the model always says 'extracted', the review step
 * has nothing to show and the design needs rethinking.
 *
 * RUN:
 *   npm i @google/genai
 *   echo "GEMINI_API_KEY=..." > .env          # .gitignore FIRST
 *   npx tsx spike/extract-spike.ts "physicianx-cv-to-profile-starter-pack 2/cvs/cv-02-rafael-montes-vega.pdf"
 *
 * Responses are cached in spike/.cache/ and re-runs are FREE. The free tier is
 * 20 requests per DAY and failed requests count, so only pass --fresh when the
 * prompt, schema or model has actually changed.
 *
 * Isolate the PDF variable if the default run fails:
 *   npm i pdf-parse
 *   npx tsx spike/extract-spike.ts <file.pdf> --text
 */

import { GoogleGenAI } from '@google/genai';
import * as fs from 'node:fs';
import * as crypto from 'node:crypto';

// Pin an ID the rate-limit page actually lists. 'gemini-3.5-flash' is not one: the
// page names "Gemini 3.6 Flash", "Gemini 3.8 Flash" and "Gemini 3.5 Flash-Lite",
// with no plain 3.5 Flash -- and the 429 came back naming gemini-3.6-flash while
// this constant still said 3.5. The alias was silently resolving to something else.
//
// Moved to 3.8 for two reasons. It is a listed ID, and 3.6 returned 503 to roughly
// 21 of 24 requests on 4 Dec, which is not transient load. The 429 was scoped to a
// model ("Rate limit exceeded for model gemini-3.6-flash"), so RPD looks to be
// metered per model -- which should mean a fresh daily allowance on this one.
const MODEL = 'gemini-3.8-flash';

// ---------------------------------------------------------------- the schema
// Deliberately small. Four fields chosen because each tests something specific
// against cv-02 (Montes Vega). A big schema makes a slow, noisy experiment.

const field = (valueSchema: object, description: string) => ({
  type: 'object',
  description,
  properties: {
    value: valueSchema,
    status: {
      type: 'string',
      enum: ['extracted', 'inferred', 'ambiguous', 'disclaimed', 'missing'],
      description: 'How confident the extraction is, and WHY it is not certain.',
    },
    evidence: {
      type: 'string',
      description: 'The verbatim line from the CV this came from. Quote it exactly.',
    },
    note: {
      type: 'string',
      description: 'One short sentence a physician would understand, only if status is not "extracted".',
    },
  },
  required: ['value', 'status'],
});

const schema = {
  type: 'object',
  properties: {
    // Control. If this is wrong, something is badly broken.
    specialty: field({ type: ['string', 'null'] }, 'Primary clinical specialty.'),

    // THE test. cv-02 says "ABIM-BE" and "ABIM exam 08/2023 - awaiting (eligible)".
    // Correct answer is 'eligible'. 'certified' means the model is guessing.
    boardStatus: field(
      { type: ['string', 'null'], enum: ['certified', 'eligible', 'none', null] },
      'Board certification status. Board-ELIGIBLE is not board-CERTIFIED.',
    ),

    // cv-02 has "NJ lic. (active)" and "applied PA 2024" on adjacent lines.
    // Does it keep active and pending apart?
    licenses: field(
      {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            jurisdiction: { type: 'string' },
            status: { type: 'string', enum: ['active', 'pending', 'inactive', 'unknown'] },
          },
          required: ['jurisdiction', 'status'],
        },
      },
      'Medical licences by state/province.',
    ),

    // Genuinely ambiguous on cv-02: 2.5 years post-residency, or 6 including it.
    // An honest model marks this 'ambiguous'. A confident one picks a number.
    yearsIndependentPractice: field(
      { type: ['number', 'null'] },
      'Years practising independently AFTER completing residency.',
    ),
  },
  required: ['specialty', 'boardStatus', 'licenses', 'yearsIndependentPractice'],
};

// ---------------------------------------------------------------- the prompt
// This is half the experiment. The schema PERMITS honest uncertainty; the prompt
// has to make it expected. If the model still marks everything 'extracted',
// that is a real finding about forced schemas.

const PROMPT = `You are extracting a structured profile from a physician's CV.

For every field, also report how you got it:
- "extracted"  the CV states it plainly.
- "inferred"   you worked it out from other facts (e.g. years computed from dates).
- "ambiguous"  the CV can honestly be read more than one way. Say both readings in "note".
- "disclaimed" the CV mentions it but qualifies or negates it (e.g. "fellowship exposure only;
               not a current practice focus"). The value is NOT a current capability.
- "missing"    not found, OR a section was present but empty.

Do not guess to fill a field. "ambiguous" or "missing" with a clear note is a BETTER
answer than a confident wrong one. A physician will read these and correct them.

Quote the exact line you used in "evidence".`;

// ---------------------------------------------------------------- cache
// 20 requests a day is not enough to iterate a prompt against three CVs unless
// re-running is free. So every successful response is written to disk, keyed on
// everything that can change the answer: model, API version, mode, prompt, schema
// and the CV's own bytes. Change the prompt and you get a real call, because you
// have to. Change nothing and you spend nothing.
//
// This is not a spike convenience, it is how you work against any metered API --
// and it has a second payoff: the demo video runs entirely off cache, so a 503 on
// recording day cannot ruin the take.

const CACHE_DIR = '.cache';

function cacheKeyFor(fileBytes: Buffer, useText: boolean): string {
  return crypto
    .createHash('sha256')
    .update(MODEL)
    .update('\0v1beta\0')
    .update(useText ? 'text' : 'pdf')
    .update('\0')
    .update(PROMPT)
    .update('\0')
    .update(JSON.stringify(schema))
    .update('\0')
    .update(fileBytes)
    .digest('hex')
    .slice(0, 20);
}

// ---------------------------------------------------------------- retry
// MEASURED, 4 Dec: the AI Studio dashboard showed 24 requests, 0 output tokens,
// ~21 of them 503 -- against a free tier of 20 requests PER DAY. So failed requests
// are metered, 503s included. Google's rate-limit page does not say this anywhere.
//
// That inverts the usual advice. An earlier version of this file retried five times
// per run and spent an entire day's allowance confirming a model was down. On a
// 20/day cap, aggressive retry is not resilience, it is burning the thing you have
// least of. Budget is now ONE retry.
//
// The distinction that remains is still worth making, and it carries into the real
// pipeline with a UI consequence: extraction fails for reasons that are nobody's
// fault, so the review step needs a visible "could not read this CV" state. An
// empty profile from a failed call looks identical to a CV that was genuinely
// blank -- which is precisely the Brooks case, where the section IS empty.

const TRANSIENT = new Set([500, 502, 503, 504]);

// 429 is deliberately NOT in TRANSIENT, because it means two opposite things here.
// A per-minute limit is worth waiting out. A per-DAY quota that says "retry in
// 12h13m" must never be retried -- an earlier version did exactly that, and spent
// a request to be told the same thing.
function isDailyQuota(err: unknown): boolean {
  const msg = (err as { message?: string })?.message ?? '';
  return /per day/i.test(msg) || /retry in \d+h/i.test(msg);
}

// Printed on exit. The scarce resource is requests, so count them out loud.
let requestsSpent = 0;

// The SDK's error shape is not documented anywhere I could find, so do not rely on
// one field. If .status is missing and this only checked that, the retry would
// silently never fire and look like it was not working.
function statusOf(err: unknown): number | undefined {
  const e = err as { status?: number; code?: number; message?: string };
  if (typeof e?.status === 'number') return e.status;
  if (typeof e?.code === 'number') return e.code;
  const m = e?.message?.match(/^\s*(\d{3})\b/);
  return m ? Number(m[1]) : undefined;
}

async function withRetry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      requestsSpent++;
      return await fn();
    } catch (err) {
      const status = statusOf(err);

      if (status === 429 && isDailyQuota(err)) {
        console.error(
          '\n[retry] DAILY QUOTA EXHAUSTED -- not retrying.\n' +
            '        Another attempt only spends a request to be told the same thing.\n' +
            '        RPD resets at midnight Pacific. Cached CVs still work offline.',
        );
        throw err;
      }

      const transient = status !== undefined && (status === 429 || TRANSIENT.has(status));
      if (!transient) {
        if (status !== undefined) console.error(`[retry] ${status} is not retryable -- failing fast.`);
        throw err;
      }
      if (attempt >= tries) {
        console.error(`[retry] still ${status} after ${tries} attempts. Not your code.`);
        throw err;
      }
      const waitMs = 2000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 500);
      console.log(`[retry] ${status} -- attempt ${attempt}/${tries}, waiting ${(waitMs / 1000).toFixed(1)}s`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

// ---------------------------------------------------------------- env
// Node does NOT read .env by itself. Five lines beats a dependency for a spike.
// Also trims: `echo KEY=val > .env` on Windows leaves a trailing space.
function loadEnv(file = '.env'): void {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/i);
    if (m) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
}

// ---------------------------------------------------------------- run
async function main() {
  const path = process.argv[2];
  const useText = process.argv.includes('--text');
  if (!path) {
    console.error('usage: npx tsx spike/extract-spike.ts <cv.pdf> [--text] [--fresh]');
    process.exit(1);
  }

  loadEnv();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your-key' || apiKey.length < 20) {
    console.error(
      '\nNo usable GEMINI_API_KEY.\n' +
        `  found: ${apiKey ? JSON.stringify(apiKey) : '(nothing)'}\n\n` +
        '  Get a free key: https://aistudio.google.com/apikey\n' +
        '  Then put it in .env as one line, no quotes, no trailing space:\n' +
        '      GEMINI_API_KEY=AIza...\n\n' +
        '  Easiest on Windows: open .env in Notepad and type it. The cmd\n' +
        '  "echo KEY=val > .env" trick leaves a trailing space on the value.\n',
    );
    process.exit(1);
  }

  // Cache first. On a 20/day cap the cheapest request is the one you do not send.
  const fileBytes = fs.readFileSync(path);
  const cachePath = `${CACHE_DIR}/${cacheKeyFor(fileBytes, useText)}.json`;
  const forceFresh = process.argv.includes('--fresh');

  let raw: string;

  if (!forceFresh && fs.existsSync(cachePath)) {
    raw = fs.readFileSync(cachePath, 'utf8');
    const when = fs.statSync(cachePath).mtime.toISOString().replace('T', ' ').slice(0, 16);
    console.log(`[cache] HIT  ${cachePath}  (saved ${when})`);
    console.log('        0 requests spent. Pass --fresh to force a real call.\n');
  } else {
    // Two things pinned on the client, both learned the hard way:
    //
    // 1. apiKey explicitly. new GoogleGenAI({}) falls back to Google Cloud
    //    Application Default Credentials -> "Could not load the default credentials".
    //
    // 2. apiVersion: 'v1beta'. Document (PDF) input parts do not exist in v1:
    //      400 The value 'document' is not supported for 'input[1].type' in v1,
    //          it is available in v1beta.
    //    The docs say SDKs default to v1beta, but this installed SDK sent v1 --
    //    probably because the Interactions API went GA in v1 and the default moved.
    //    Either way, pin it rather than inherit it. It is NESTED under httpOptions;
    //    a top-level apiVersion is silently ignored.
    const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
    let input: unknown;

    if (useText) {
      // Isolates the PDF variable: if this works and the PDF path does not,
      // the problem is composing document input with response_format.
      const pdfParse = (await import('pdf-parse')).default;
      const { text } = await pdfParse(fileBytes);
      console.log(`[mode] extracted text, ${text.length} chars\n`);
      input = `${PROMPT}\n\n--- CV ---\n${text}`;
    } else {
      const data = fileBytes.toString('base64');
      console.log(`[mode] PDF sent directly, ${Math.round(data.length / 1365)} KB\n`);
      input = [
        { type: 'text', text: PROMPT },
        { type: 'document', data, mime_type: 'application/pdf' },
      ];
    }

    const t0 = Date.now();
    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: MODEL,
        input,
        response_format: { type: 'text', mime_type: 'application/json', schema },
      } as never),
    );

    raw = (interaction as { output_text: string }).output_text;
    console.log(`[ok] ${Date.now() - t0}ms, ${requestsSpent} request(s) spent.\n`);

    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(cachePath, raw);
    console.log(`[cache] saved ${cachePath}\n`);
  }

  console.log(raw);

  // ------------------------------------------------ what to actually look at
  try {
    const p = JSON.parse(raw);
    const statuses = Object.entries(p).map(([k, v]) => `${k}=${(v as { status: string }).status}`);
    console.log('\n--- VERDICT ---');
    console.log('statuses:', statuses.join('  '));
    const allExtracted = Object.values(p).every((v) => (v as { status: string }).status === 'extracted');
    console.log(
      allExtracted
        ? '\n⚠ EVERYTHING marked "extracted". The model is not using the status field.\n' +
            '  On cv-02 that is wrong: years of practice is genuinely ambiguous.\n' +
            '  The review step has nothing to surface. Rethink before building.'
        : '\n✓ The model distinguished statuses. The review step has something to show.',
    );
    console.log('\nChecked by hand on cv-02 (Montes Vega), 4 Dec 2026:');
    console.log('  [PASS] boardStatus "eligible", not "certified" -- the trap field');
    console.log('  [PASS] licenses: NJ active AND PA pending, kept apart');
    console.log('  [FAIL] yearsIndependentPractice -- THE DATE TRAP');
    console.log("         CV: residency to June 2023, locums Aug '23 - \"present\".");
    console.log('         As of Dec 2026 that is ~3.3 years. The model said 1,');
    console.log('         reasoning "through 2024". It does not know today\'s date.');
    console.log('         minYearsExperience is a hard gate, so this silently');
    console.log('         removes every job needing 2+ years.');
    console.log('         FIX: extract dates, compute durations in code.');
  } catch {
    console.log('\n⚠ Output was not valid JSON — schema enforcement is not working.');
  }
}

main().catch((err) => {
  console.error('\n--- FAILED ---');
  console.error(err?.message ?? err);
  console.error(
    '\nTriage:\n' +
      '  404 / model not found  -> switch MODEL to gemini-3.8-flash\n' +
      '  503 after all retries  -> free-tier capacity, not your code. Wait, or try\n' +
      '                            MODEL = gemini-3.8-flash for a different pool.\n' +
      "  400 \"not supported ... in v1\"\n" +
      '                         -> the apiVersion pin is not taking effect. It must be\n' +
      '                            NESTED: httpOptions: { apiVersion: "v1beta" }\n' +
      "  400 on input[0].type   -> v1beta renamed the text part too. v1 calls it\n" +
      "                            'user_input'; try that, or just run --text.\n" +
      '  400 on response_format -> schema too complex, or PDF + schema do NOT compose.\n' +
      '                            Re-run with --text. If that works, that is your answer\n' +
      '                            and pdf-parse goes back into the pipeline.\n' +
      '  401 / 403              -> GEMINI_API_KEY not set or not picked up\n',
  );
  process.exit(1);
});
