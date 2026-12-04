# CV to profile

Upload a physician's CV as a PDF, get a structured profile back, and see what the
extraction was unsure about before anything is matched against a job.

## Run it

```
npm install
copy .env.example .env        # macOS/Linux: cp .env.example .env
npm run dev
```

Put a free [Google AI Studio key](https://aistudio.google.com/apikey) in `.env` as
`GEMINI_API_KEY=...`, then open http://localhost:3000.

## Also worth running

```
npx tsx scripts/check-dates.ts   # date parsing and duration assertions. No API, no quota.
npm run typecheck
```

## How it is put together

| | |
|---|---|
| `app/page.tsx` | The upload form. A client component for one reason: `useState`. |
| `app/api/extract/route.ts` | Server only. The model call lives here so `GEMINI_API_KEY` never reaches the browser. |
| `lib/schema.ts` | What we ask the model for, and the prompt that asks it. |
| `lib/extract.ts` | The Gemini call, with a response cache and a retry budget of one. |
| `lib/dates.ts` | Date parsing. Refuses to guess. |
| `lib/derive.ts` | Turns extracted dates into years of experience. |
| `lib/profile.ts` | The profile types. |

### The model reads. Code counts.

The model is never asked for a number of years. It reports the **dates**, as
written on the CV, and `lib/derive.ts` does the arithmetic against today.

This is not a style preference. Asked directly for years of independent practice
on `cv-02`, the model answered **1**, explaining *"ongoing practice through 2024"*.
The CV says `Aug '23 - present`; read on 4 December 2026 the answer is **3.3**.
It does not know what day it is, and a forced schema gave it no way to say so.
`minYearsExperience` is a hard gate, so that error silently removes a band of jobs.

`scripts/check-dates.ts` is the regression test for exactly that case.

### Every field carries how we came to believe it

`extracted`, `inferred`, `ambiguous`, `disclaimed`, `missing` — not a confidence
percentage. The three sample CVs break extraction in three different ways, and a
single 0–1 score collapses them into one and asks the physician the wrong
question. Each field also carries the verbatim line it came from.

### Three outcomes, not two

"Could not read this", "this is not a physician CV" and "here is the profile" are
different facts and never share a rendering. An empty profile from a failed call
must not look like a CV whose sections were genuinely blank — which is the real
case in `cv-03`, where `Licensure:` is a heading with nothing under it.

## Notes

**Responses are cached** in `.cache/`, keyed on model, API version, prompt, schema
and the PDF's bytes. Re-running costs nothing; changing the prompt or schema
triggers a real call because it has to. The free tier allows **20 requests per
day and failed requests count against it**, which is measured rather than
documented.

**Extraction is slow** — several minutes per CV is normal, and 690 seconds was
observed once. The cache is what makes the app usable, and what lets a demo run
offline.

**PhysicianX's assessment brief and the sample CVs are deliberately not in this
repository.** This repo is public, and publishing them would hand the exercise to
the next candidate. `jobs.json` is included because the app needs it to run; the
CVs are not, because you upload one through the UI.
