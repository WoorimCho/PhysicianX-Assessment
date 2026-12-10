# NOTES

## Approach

I read the brief, all three CVs and all twelve jobs before writing any code. The three CVs aren't
really three samples, they're three ways extraction fails: Fortier hides a skill she disclaims,
Montes Vega has a date you can read two ways, and Brooks has a `Licensure:` heading with nothing
under it. Once I saw that, the review step stopped being a form and became the point of the
exercise. I also wrote a throwaway spike first, to settle whether the model would really use a
status field or just mark everything "extracted".

**More than half my time went before any app code existed.** The brief arrived at 11:23 and I
committed the first app code at 16:41. The first commit in this repo is the spike rather than the
app, which is the clearest evidence I can give that the planning actually happened.

## Profile design

A field is in the profile if `jobs.json` reads it, or if the physician needs to confirm it. That's
the whole rule. Medical school, publications and memberships are out, because no job field looks at
them, and pulling them in means holding more personal data than the product can use.

Each field carries a status rather than a confidence score, so `extracted`, `inferred`, `ambiguous`,
`disclaimed` or `missing`, plus the line it came from. A single 0-1 number squashes three different
problems into one and asks "are you sure?" when the useful question is "your CV disclaims this, did
you mean to claim it?"

`disclaimed` sits on the individual skill rather than the block, because Fortier's
catheterisation sits in a list where everything else is real. There are two experience numbers,
since `minYearsExperience` never tells you whether residency counts.

## Inspiration

Deterministic-first, from an allergen-substitution system I built: do the cheap repeatable thing
first, and reach for a model only where something genuinely has to be read.

## Tradeoffs

Letting the model say "I don't know." Only `document.isPhysicianCV` is required. I found out this mattered
when I uploaded your brief by accident and it came back with 121 bytes telling me what the file was.
Had every field been required, inventing a profile would have been its only
legal move.

**The model reads, the code counts.** Asked how many years someone had practised, it said 1,
reasoning "through 2024". The CV says `Aug '23 - present`, which today is 3.3 years, and
`minYearsExperience` is a hard gate, so that error quietly removes jobs she qualifies for. It
reports dates now, `lib/derive.ts` does the arithmetic, and `scripts/check-dates.ts` is there so it
can't come back.

Barriers aren't all the same kind. Montes Vega came out eligible for zero of twelve, because he
holds a New Jersey licence and no job asks for one. True, and useless to him. A state licence is
months of his own paperwork, but a visa only an employer can offer, so those two shouldn't look the
same on screen. Licences became `obtainable`. Specialty went the other way, because no amount of
waiting turns an emergency physician into a cardiologist.

I used Gemini for native PDF vision because Montes Vega's CV is two-column, and pulling text out of it
scrambles the reading order. Two things came of that which I hadn't planned on: it reads a scanned
CV with no text layer, and it never saw the instructions I hid in a test CV, which
text extraction picks up in full.

## What I chose not to build

An eval harness, since three assertion scripts and hand-checked fixtures caught every defect I had,
including four crashes. PostHog, because a console logger is allowed. Auth and persistence. And
asynchronous extraction, which is the right answer and which I ran out of time for.

## Measuring success

The match % runs only after the gates decide eligibility, so it sets the order jobs appear in, never
whether someone can take one. It's a weighted sum: subspecialty 20, skills 35,
procedures 25, location 12, languages 8, with skills and procedures scored as a fraction of what the
posting actually asked for. Anything disclaimed is left out.

Where it goes wrong is that it rewards vocabulary. Write "TTE" where the posting says
"transthoracic echocardiography" and you score nothing on that line. Containment matching catches some of
that, not all. It also can't tell a procedure someone does weekly from one they did once in
training.

The three events are in `lib/analytics.ts`, picked to show failure rather than success.
`cv_extracted` records how long it took and how many fields came back uncertain, because "returned a
profile" and "returned a profile worth trusting" aren't the same claim. `field_corrected` is the
most useful, since a field people keep correcting is usually a schema problem, not a user mistake.
`matches_shown` records the band counts, because physicians routinely seeing zero eligible means the
flow failed however good the extraction was. None of the three carries identity.

## Edge cases and bad input

I check magic bytes rather than `Content-Type`, because the browser works that out from the file
extension and will happily report it wrong. A valid PDF that isn't a CV gets declined, not guessed
at. A failed call and a genuinely empty CV never render the same way, which matters because
`cv-03` really does have an empty `Licensure:` section.

The one that caught me out: **schema enforcement is a contract with a model, not a type system.**
Four plausible wrong-type replies crashed the matcher, so every value the model gives me is coerced
at the boundary and falls back to "unknown".

## Privacy, and the first PR

Identity lives in its own object. Matching never reads it and analytics never logs it. Before real physicians
use this the response cache has to go, because it's plaintext profiles on disk with names, phone
numbers, licences and immigration status in them. The 7-day expiry and `cache:clear` are
mitigations, not a retention policy.

My first PR would be the smallest one that unblocks everything else, which is moving extraction off
the request path. Nothing ships while an upload holds a connection open for minutes.

## With more time

With a day: asynchronous extraction, and editable licences, the correction that moves the most jobs.
With a week: flag only the corrections that would actually change someone's results, which
`scripts/what-if.ts` already works out.

## AI tools used

Claude for pairing and research, Gemini 3.8 Flash for the extraction itself.

Two places I corrected it rather than taking what it gave me. The date, where it handed me a
confident number wrong by 2.3 years, and instead of rewording the prompt I took the arithmetic away
from it. And the schema's `required` list, where my first instinct was to
require every field, which would have left it no legal way to decline something that isn't a CV.
