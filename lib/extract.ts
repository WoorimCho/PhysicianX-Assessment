// The model call. SERVER ONLY -- this module must never be imported from a
// client component, because GEMINI_API_KEY would go to the browser with it.
//
// Everything here was learned by breaking it first. See spike/extract-spike.ts.

import { GoogleGenAI } from '@google/genai';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import { schema, PROMPT } from './schema';

// 'gemini-3.5-flash' is NOT a listed model. Passing it silently resolved to 3.6,
// which returned 503 to ~21 of 24 requests. Pin an ID that exists: an alias that
// resolves to whatever is nearest can resolve differently on demo day.
export const MODEL = 'gemini-3.8-flash';

// Document (PDF) input parts do not exist in v1, only v1beta. The option is
// NESTED under httpOptions; a top-level apiVersion is silently ignored.
const API_VERSION = 'v1beta';

const CACHE_DIR = '.cache';

// THE CACHE HOLDS PERSONAL DATA, AND THAT IS NOT OBVIOUS FROM ITS NAME.
//
// Each file is a complete physician profile: name, email, phone, where they live,
// their licences and their IMMIGRATION STATUS. In plaintext, on disk, keyed by a
// hash of their CV. It exists because the free tier allows 20 requests a day, and
// I added it for quota reasons without asking what it was storing.
//
// Two things follow. Entries expire, so a profile is not kept indefinitely because
// nobody thought about it. And `npm run cache:clear` exists, because "delete my
// data" should be a command, not an archaeology exercise.
//
// NEITHER IS THE PRODUCTION ANSWER. In production a profile belongs in the
// physician's own record, encrypted at rest, deleted when they ask. A content-hash
// cache on a shared disk is a development convenience and should never outlive one.
const CACHE_TTL_DAYS = Number(process.env.CACHE_TTL_DAYS ?? 7);

// Unset by default, which means the model's own default: 'medium' for 3.8-flash.
// Set GEMINI_THINKING_LEVEL=low in .env to trade reasoning for speed.
//
// Thinking cannot be switched OFF on this model -- 'minimal' returns an error.
// Only low | medium | high.
//
// DO NOT try to speed this up with max_output_tokens instead. Thought tokens
// count against that cap, so hitting it returns status "incomplete" with empty
// or truncated output, and the thinking is billed regardless.
const THINKING = process.env.GEMINI_THINKING_LEVEL;

export type ExtractResult = {
  profile: Record<string, unknown>;
  cached: boolean;
  ms: number;
  /** Token counts, when the API reports them. total_thought_tokens is the one that matters. */
  usage?: Record<string, unknown>;
};

// ---------------------------------------------------------------- cache
// The free tier is 20 requests PER DAY and FAILED REQUESTS COUNT -- measured, not
// documented: AI Studio showed 24 requests, 0 output tokens, ~21 of them 503.
//
// Keyed on everything that can change the answer. Change the prompt and you get a
// real call because you have to. Change nothing and you spend nothing. It also
// means a demo runs offline, so a 503 cannot ruin a recording.
function cacheKey(pdf: Buffer): string {
  return crypto
    .createHash('sha256')
    .update(MODEL).update('\0').update(API_VERSION).update('\0')
    .update(PROMPT).update('\0')
    .update(JSON.stringify(schema)).update('\0')
    // Only mixed in when explicitly set, so turning this on does not orphan
    // everything already cached at the default level.
    .update(THINKING ? `thinking=${THINKING}\0` : '')
    .update(pdf)
    .digest('hex')
    .slice(0, 20);
}

// ---------------------------------------------------------------- retry
// Budget of ONE. On a hard daily cap, aggressive retry is not resilience, it is
// burning the thing you have least of: a five-attempt loop once spent a whole
// day's allowance confirming a model was down.
const TRANSIENT = new Set([500, 502, 503, 504]);

function statusOf(err: unknown): number | undefined {
  const e = err as { status?: number; code?: number; message?: string };
  if (typeof e?.status === 'number') return e.status;
  if (typeof e?.code === 'number') return e.code;
  const m = e?.message?.match(/^\s*(\d{3})\b/);
  return m ? Number(m[1]) : undefined;
}

/** A 429 means two opposite things. Per-minute: wait. Per-day: stop. */
function isDailyQuota(err: unknown): boolean {
  const msg = (err as { message?: string })?.message ?? '';
  return /per day/i.test(msg) || /retry in \d+h/i.test(msg);
}

async function withRetry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const status = statusOf(err);

      if (status === 429 && isDailyQuota(err)) {
        throw new Error(
          'Daily Gemini quota is used up (free tier is 20 requests a day, and failed ' +
            'requests count). It resets at midnight Pacific. Previously extracted CVs ' +
            'still work from cache.',
        );
      }
      const transient = status !== undefined && (status === 429 || TRANSIENT.has(status));
      if (!transient || attempt >= tries) throw err;

      await new Promise((r) => setTimeout(r, 2000 + Math.random() * 500));
    }
  }
}

// ---------------------------------------------------------------- extract
export async function extractProfile(pdf: Buffer): Promise<ExtractResult> {
  const t0 = Date.now();
  const path = `${CACHE_DIR}/${cacheKey(pdf)}.json`;

  if (fs.existsSync(path)) {
    const ageDays = (Date.now() - fs.statSync(path).mtimeMs) / 86_400_000;
    if (ageDays <= CACHE_TTL_DAYS) {
      return { profile: JSON.parse(fs.readFileSync(path, 'utf8')), cached: true, ms: Date.now() - t0 };
    }
    console.log(`[cache] ${path} is ${ageDays.toFixed(1)} days old, past the ${CACHE_TTL_DAYS}-day limit. Re-extracting.`);
  }

  // Next.js loads .env itself, so there is no loadEnv() here. The spike needed
  // one only because plain Node does not.
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set. Copy .env.example to .env and add a key.');
  }

  // Pass apiKey explicitly: new GoogleGenAI({}) falls through to Google Cloud
  // Application Default Credentials and fails with a misleading error.
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: API_VERSION } });

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: MODEL,
      input: [
        { type: 'text', text: PROMPT },
        // The PDF goes whole, no text extraction. cv-02 is two-column, and
        // ordinary extraction interleaves the columns and scrambles reading order.
        { type: 'document', data: pdf.toString('base64'), mime_type: 'application/pdf' },
      ],
      response_format: { type: 'text', mime_type: 'application/json', schema },
      ...(THINKING ? { generation_config: { thinking_level: THINKING } } : {}),
    } as never),
  );

  const raw = (interaction as { output_text: string }).output_text;

  // THE MEASUREMENT. 10 minutes for a few hundred bytes of JSON is either hidden
  // reasoning or queueing, and those have opposite fixes. A large
  // total_thought_tokens means thinking is the bill, and thinking_level: 'low'
  // will help. A near-zero one means we are waiting in a queue, and turning
  // thinking down would cost accuracy for nothing.
  const usage = (interaction as { usage?: Record<string, unknown> }).usage;
  console.log(
    `[extract] ${Date.now() - t0}ms  thinking=${THINKING ?? 'default(medium)'}  usage=` +
      JSON.stringify(usage ?? null),
  );

  let profile: Record<string, unknown>;
  try {
    profile = JSON.parse(raw);
  } catch {
    throw new Error('The model returned something that was not JSON. Schema enforcement failed.');
  }

  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(path, JSON.stringify(profile, null, 2));

  return { profile, cached: false, ms: Date.now() - t0, usage };
}
