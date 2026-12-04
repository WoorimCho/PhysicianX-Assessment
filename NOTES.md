# NOTES

## Approach

I read the brief, all three CVs and all twelve jobs before writing code. The thing that changed the
plan: **the three CVs are not three samples, they are three ways extraction fails.** Fortier hides a
*disclaimed* skill; Montes Vega is *ambiguous* (board-eligible, three date formats on one page);
Brooks is *absent* — a `Licensure:` heading with nothing under it. Once I saw that, the review step
stopped being a form and became the point of the exercise.

I spent time on the clinical domain as well as the code, because the gates encode external process.
Then I wrote a throwaway spike (`spike/extract-spike.ts`) to settle three unknowns before building:
does the Interactions API work, does PDF input compose with schema-enforced output (undocumented),
and **does the model actually use a status field, or mark everything "extracted" and quietly defeat
the whole review step.** The third is why the spike existed.

## Profile design

**Every field exists because a field in `jobs.json` consumes it, or because the physician must
confirm it.** Medical school, publications and memberships are out — no job field reads them, so
extracting them means holding more personal data than the product can act on.

**Each field carries a status, not a confidence score** (`extracted`, `inferred`, `ambiguous`,
`disclaimed`, `missing`) plus the verbatim line it came from. A single 0–1 number collapses three
different problems and asks the wrong question: "are you sure?" instead of "your CV disclaims this,
did you mean to claim it?"

- **`disclaimed` sits on the individual skill**, not the skills block, because Fortier's
  catheterisation claim sits in a list where everything else is genuine.
- **Two experience numbers.** `minYearsExperience` never says whether residency counts. The spike
  showed this is not belt-and-braces: given one years field, the model silently picked a reading
  instead of flagging the fork.
- **Identity is separate.** Matching never reads it; analytics never logs it.

## Inspiration

Deterministic-first, from an allergen-substitution system I built: take the cheap repeatable path,
call a model only where reading is genuinely required, pin the response format. The spike turned
that preference into evidence.

## Tradeoffs

**Letting the model say "I don't know."** A forced schema makes it populate every required field, so
an enum of `certified | eligible | none` manufactures a confident answer for exactly the CV where
the honest one is "ask the physician". Status is part of the output, and **only `document` is
required** — so when I uploaded your assessment brief by mistake, the model could legally return
nothing rather than invent a profile from it. It returned 121 bytes saying what the file was.

**The model reads; code counts.** Asked for years of independent practice, it answered **1**,
reasoning *"through 2024"*. The CV says `Aug '23 – present`; on 4 Dec 2026 the answer is **3.3**. It
does not know what day it is, and `minYearsExperience` is a hard gate, so that error silently
removes a band of jobs. It now reports *dates*; `lib/derive.ts` does the arithmetic.
`scripts/check-dates.ts` is the regression test.

**Hard gates versus soft score — and a third category I did not expect.** Running the matcher on
real data, Montes Vega was eligible for **zero of twelve**, because he holds a New Jersey licence
and no job requires one. True, and useless. **Barriers differ by who can remove them:** a state
licence is something the physician can obtain in months; visa sponsorship only the employer can
offer. A to-do and a wall should not render the same way, so licences became `obtainable`.

**Provider.** Local models are materially worse at recognising that *"fellowship exposure only; not
a current practice focus"* negates a skill — that is reading, not pattern matching. OpenAI has the
strictest schema guarantee. **I chose Gemini because it takes the PDF directly with native document
vision**, and Montes Vega's CV is two-column, where ordinary text extraction scrambles reading
order. That PDF input composes with schema enforcement is undocumented, so I verified it before
relying on it.

**Where code runs.** Extraction is server-side because `GEMINI_API_KEY` must not reach the browser.
Matching is client-side because it is a pure function over data already there — so a correction
re-ranks the list as you type.

## What I chose not to build

An **eval harness** — two assertion scripts and hand-checked fixtures caught every defect I found.
**PostHog**, since a console logger is allowed. **Auth and persistence.** **OCR for scanned PDFs.**
And **asynchronous extraction**, which I believe is the right answer and ran out of time for.

## Measuring success

Three events, chosen to reveal failure rather than success:

1. **Which fields the physician corrects, by name.** A field corrected often is a schema or prompt
   defect, not a user error.
2. **Whether anyone opens a job in the "within reach" band.** If not, the obtainable/wall
   distinction is a story I like rather than one that helps.
3. **Extraction time and outcome**, including failures — see below.

**A measurement that changed my mind twice.** Extraction takes 3–10 minutes per CV. I assumed
hidden reasoning tokens, logged usage, and found **`total_thought_tokens: 0`** — so I concluded the
reasoning lever was useless. **The next CV returned 1,049.** Across the set, elapsed time tracks
*total generated tokens, thinking included*, at roughly nine a second. So lowering the reasoning
level would genuinely cut time on documents where the model thinks, by about 40% on that one. I
left it at the default anyway, because **the CV it thought hardest about is the one where
comprehension mattered most** — spotting a section header with nothing under it, and reading "US"
as ultrasound rather than United States. The lever is real; the trade is bad. The honest fix is
architectural: **the upload should not block.** Caching every response makes re-runs free and the
demo reproducible, but that is a mitigation, not the fix.

The first conclusion was drawn from one sample, and the second CV falsified it. Worth saying
plainly, because the same mistake in a match gate would not announce itself this politely.

Also measured, and undocumented: the free tier is **20 requests a day and failed requests count**
— 24 requests, 0 output tokens, mostly 503s. An early five-attempt retry spent a whole day's
allowance confirming a model was down. The retry budget is now one, and a daily-quota 429 is never
retried.

One gap in `jobs.json` worth naming: `visaSponsorship.j1Waiver` is a boolean, but nothing records
whether the practice site sits in a **HPSA/MUA/MUP**. For a J-1 waiver physician that designation is
as hard a gate as the sponsorship flag. Montes Vega's *"Underserved ok"* is him telling you he knows
this, and the schema cannot express it.

## Edge cases and bad input

The route checks **magic bytes, not `Content-Type`**, because the browser reports type from the file
extension. A valid PDF that is not a CV is declined by the schema gate. **A failed call and an empty
CV never share a rendering** — which matters because `cv-03` genuinely has an empty `Licensure:`
section, and *"we couldn't read this"* must not look like *"this was blank"*.

I checked all three PDFs for hidden instructions — metadata, content streams for the invisible-text
operator, and the extracted text. There are none, so prompt injection is a design answer rather than
something present in the data: the CV is untrusted input, output is validated against a schema, and
nothing read from a CV is ever followed as an instruction.

## With more time

**A day:** asynchronous extraction. Editable licences — the single correction that moves the most
jobs. Proficiency on languages: the CV says *"Port. (some)"* and my schema dropped the qualifier,
which is the same mistake `disclaimed` exists to prevent, one field over.

**A week:** flag only the corrections that would change the result. `scripts/what-if.ts` already
computes this. A review step that flags eighteen fields equally asks for eighteen units of
attention when three of them move the needle.

## AI tools used

Claude for pairing and research throughout; Gemini 3.8 Flash for extraction at runtime.

**Two places I corrected it rather than accepted it.**

1. **The date.** It returned `yearsIndependentPractice: 1`, status `inferred`, with a plausible
   note — wrong by 2.3 years on a hard gate. I did not reword the prompt to try harder. I took the
   question away from it. The prompt's first rule is now: *"NEVER compute a duration or a number of
   years. Report the DATES. Code does the arithmetic, because code knows today's date and you do
   not."*

2. **The schema's `required` list.** My first instinct was to require every field. That would have
   left no legal way to decline a document that is not a CV — the only permitted answer would have
   been an invented profile. Making `document` the only required field is what let it return 121
   bytes and name the file for what it was.
