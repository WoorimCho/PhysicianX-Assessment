# NOTES

## Approach

I read the brief, all three CVs and all twelve jobs before writing code. **The three CVs are not
three samples, they are three ways extraction fails:** Fortier hides a *disclaimed* skill, Montes
Vega is *ambiguous*, Brooks is *absent* — a `Licensure:` heading with nothing under it. That turned
the review step from a form into the point of the exercise. I then wrote a throwaway spike to settle
three unknowns before building, the one that mattered being whether the model would really use a
status field or just mark everything "extracted".

## Profile design

**Every field exists because `jobs.json` consumes it, or because the physician must confirm it.**
Medical school, publications and memberships are out: no job field reads them, so extracting them
means holding more personal data than the product can act on.

**Each field carries a status, not a confidence score** — `extracted`, `inferred`, `ambiguous`,
`disclaimed`, `missing` — plus the verbatim line it came from. One 0–1 number collapses three
different problems and asks "are you sure?" instead of "your CV disclaims this, did you mean to
claim it?"

`disclaimed` sits on the individual skill rather than the block, because Fortier's catheterisation
sits in a list where everything else is genuine. **Two experience numbers**, because
`minYearsExperience` never says whether residency counts — and the spike showed the model silently
picks a reading rather than flagging the fork.

## Inspiration

Deterministic-first, from an allergen-substitution system I built: cheap repeatable path first, model
only where reading is genuinely required.

## Tradeoffs

**Letting the model say "I don't know."** Only `document.isPhysicianCV` is `required`. When I
uploaded your assessment brief by mistake it returned 121 bytes naming the file. Had every field
been required, an invented profile would have been the only legal answer.

**The model reads; code counts.** Asked for years of practice it answered **1**, reasoning *"through
2024"*. The CV says `Aug '23 – present`; today that is **3.3**. It does not know what day it is, and
`minYearsExperience` is a hard gate. It now reports *dates*; `lib/derive.ts` does the arithmetic,
and `scripts/check-dates.ts` is the regression test.

**Barriers differ by who can remove them.** On real data Montes Vega was eligible for zero of twelve
— he holds a New Jersey licence and no job requires one. True, and useless. A state licence is
months of his own paperwork; visa sponsorship only the employer can offer. A to-do and a wall should
not render the same way, so licences became `obtainable`. Specialty is a hard gate for the opposite
reason: no date makes an emergency physician a cardiologist.

**Gemini, for native PDF vision.** Montes Vega's CV is two-column, where text extraction scrambles
reading order. That this composes with schema enforcement is undocumented, so I verified it before
relying on it. Two things followed that I had not planned: it reads a **scan with zero extractable
text** correctly, and it never saw the hidden instructions I planted in a test CV — though plain
text extraction reads every one of them.

## What I chose not to build

An eval harness: three assertion scripts and hand-checked fixtures caught every defect, including
four crashes. PostHog, since a console logger is allowed. Auth and persistence. And **asynchronous
extraction**, which is the right answer and which I ran out of time for.

## Measuring success

Three events, chosen to reveal failure rather than success: **which fields get corrected, by name**
(a field corrected often is a schema defect, not a user error); **whether anyone opens a "within
reach" job** (if not, the obtainable/wall distinction is a story I like rather than one that helps);
and **extraction time and outcome**.

**A measurement I got wrong three times.** I assumed hidden reasoning, logged usage, found
`total_thought_tokens: 0`, and concluded the lever was dead. The next CV returned 1,049. Four runs
then looked like a steady nine tokens a second — and the fifth generated 2,729 in 23 seconds.
**Token count does not explain the latency; free-tier capacity does.** All three wrong turns are
here deliberately: the same error inside a match gate would not announce itself this politely, which
is why the gates have assertion scripts and the latency did not.

## Edge cases and bad input

Magic bytes, not `Content-Type`, because the browser reports type from the file extension. A valid
PDF that is not a CV is declined rather than guessed at. **A failed call and an empty CV never share
a rendering** — which matters because `cv-03` really does have an empty `Licensure:` section. And
**schema enforcement is a contract with a model, not a type system**: four plausible wrong-type
replies crashed the matcher outright, so every model-supplied value is now coerced at the boundary
and degrades to "unknown" instead of a blank screen.

## With more time

**A day:** asynchronous extraction. Editable licences, the correction that moves the most jobs.
Proficiency on languages — the CV says "Port. (some)" and my schema drops the qualifier, which is
the mistake `disclaimed` exists to prevent, one field over.

**A week:** flag only the corrections that would change the result. `scripts/what-if.ts` already
computes it.

## AI tools used

Claude for pairing and research; Gemini 3.8 Flash for extraction at runtime.

**Two places I corrected it rather than accepted it.** The date: it returned a confident number that
was wrong by 2.3 years, and rather than reword the prompt I took the arithmetic away from it
entirely. And the schema's `required` list: my first instinct was to require every field, which
would have left no legal way to decline a document that is not a CV.
