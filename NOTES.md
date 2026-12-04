# NOTES

> **WORKING DRAFT — the brief says one page max.** Sections marked **[OPEN]** are decisions I have
> not made yet. Trim hard before submitting: short, concrete answers beat long ones.

---

## 1. Approach

I read the brief, all three CVs and all twelve jobs before writing any code.

The thing that changed my plan: **the three CVs are not three samples, they are three different ways
extraction fails.** Fortier is clean but hides a *disclaimed* skill — "diagnostic cardiac
catheterization (limited, fellowship exposure only; not a current practice focus)". Montes Vega is
*ambiguous* — board-eligible rather than certified, three date formats on one page, "NJ/PA/NY or
Florida? Open." Brooks is *absent* — a `Licensure:` heading with nothing under it, and still in
residency until June 2027.

Once I saw that, the review step stopped being a form and became the point of the exercise.

I also spent time on the clinical domain rather than only the code, because the matching gates
encode external process. That turned up the finding below, which I would not have got from the data
alone.

**Time split:** planning and research `[X]` of `[Y]` hours. *[fill in]*

### What the research found that the data alone did not

**Fortier's stated work authorisation does not support the job she is seeking.** Her CV says
"eligible to work in the United States under TN status", and she is a clinical cardiologist looking
for clinical roles. **TN status for physicians is limited to teaching and/or research**; direct
patient care is permitted only as incidental to those. For clinical practice she would need H-1B.

That matters because every job in the pack carries `visaSponsorship: {h1b, j1Waiver, tn}`. Read her
claim at face value and she passes the visa gate; read it correctly and she fails on every job that
will not sponsor H-1B.

**I treat this as a flag for the physician, not a silent correction.** The profile shows what her CV
said, marks it `ambiguous`, and asks the question.

---

## 2. Profile design

**The rule I worked to: every field exists because a field in `jobs.json` consumes it, or because
the physician has to confirm it.** Nothing is in the profile because CVs happen to contain it. That
rule decided both what is in and what is out.

**Each field carries a status, not a confidence score.** `extracted`, `inferred`, `ambiguous`,
`disclaimed`, `missing`. A single 0–1 number collapses three different problems into one and asks
the physician the wrong question — "are you sure?" instead of "your CV disclaims this, did you mean
to claim it?" / "we read this two ways" / "this section was blank."

**Every field also carries the verbatim line it came from.** Showing a physician where a value was
read builds more trust than a percentage does.

Three specific calls:

- **`disclaimed` sits on the individual skill, not the skills block**, because Fortier's cath claim
  sits inside a list where everything else is genuine.
- **Two experience numbers, not one.** `minYearsExperience` in `jobs.json` never says whether
  residency counts, and Montes Vega reads as 2.5 years post-training or 6 including it. One number
  silently picks an answer; two make the assumption visible.
- **`trainingCompletionDate`.** Without it Brooks is a 4% match on everything — accurate and
  useless. With it he is "not eligible yet, and here is what changes in June 2027."

**Identity (name, email, phone) is a separate object.** Matching never reads it and analytics never
logs it.

**Left out: medical school, degree dates, publications, memberships, teaching, references.** No job
field consumes any of them, so extracting them means holding more personal data than the product can
act on.

---

## 3. Inspiration

**[OPEN]** *Where did I look, what did I borrow, what did I deliberately leave out?*

Honest starting point: the deterministic-first pattern in my own allergen system — try the cheap,
repeatable path first and call a model only where it is actually needed, with the response format
pinned and the feature documented as a prompt-injection sink. *[expand or replace]*

---

## 4. Tradeoffs

**Letting the model say "I don't know."** A forced schema makes the model populate every required
field, so an enum of `certified | eligible | none` manufactures a confident answer for exactly the
CV where the honest answer is "ask the physician". Google's own docs warn output can be
"schema-compliant but semantically incorrect". **I made the status part of what the model returns**,
so uncertainty is a valid answer rather than one the schema forbids.

**Hard gates versus scoring everything.** I split eligibility from fit. Licence, board requirement,
visa pathway and minimum years are pass/fail; specialty, skills, procedures, languages and location
are weighted. The gates encode months of external process that enthusiasm does not shorten — and a
gate failure writes its own sentence: *"needs an active New York licence; you hold New Jersey."*

**Which model provider.** I weighed four. **Ollama locally** — free and I have used it, but small
local models are materially worse at the comprehension this needs; recognising that "fellowship
exposure only; not a current practice focus" *negates* a skill is reading, not pattern matching.
**OpenAI** has the strictest schema guarantee of the three hosted options. **Claude** is strong at
exactly this kind of nuanced extraction. **I chose Gemini** for three reasons: a free key with no
billing setup, it is the provider the brief points at, and — the one that actually decided it — it
takes the PDF directly with native document vision rather than needing text extracted first.

That last point is specific to this data. **Montes Vega's CV is two-column**, and ordinary PDF text
extraction interleaves the columns and scrambles the reading order. I confirmed that happens on his
file. Native document input handles the layout instead of fighting it.

**The extraction call sits behind one function** so the provider is swappable in an afternoon,
which is the same seam I used in a previous project — an interface with one implementation behind it.

**A plain UI.** `[OPEN — justify properly]` Short version: I have to be able to modify any part of
this live, so I spent the complexity budget on extraction and matching rather than on the interface.

---

## 5. What I decided not to build

**[OPEN]**

Candidates: an eval harness, PostHog (a console logger is explicitly allowed), authentication,
persistence beyond the session, handling scanned/OCR PDFs. *[pick, and say why for each]*

---

## 6. Measuring success

**[OPEN — this is the next decision to make.]**

Needs: how the match % is actually computed, where it can go wrong, and which three analytics events
I chose and why.

Starting thought: pick the three events that reveal **failure**, not success. Whether the physician
trusted the extraction enough to leave it alone is more informative than whether an upload completed.

One known gap worth stating: **`jobs.json` models `visaSponsorship.j1Waiver` as a boolean but does
not record whether the practice site is in a HPSA/MUA/MUP.** For a J-1 waiver physician the shortage
designation is as hard a gate as the sponsorship flag — a willing employer outside a designated area
still cannot take them. Montes Vega's "Underserved ok" is him signalling that he knows this. The job
schema cannot currently express it.

---

## 7. With more time

**[OPEN]**

*Another day? Another week?*

---

## Edge cases and bad input

**[OPEN]** *Scanned PDFs, non-physician CVs, missing fields, prompt injection hidden in a CV.*

Note: I checked the three supplied PDFs for hidden instructions — document metadata, content streams
for the invisible-text render operator, and the full extracted text. **There are none**, so this is
a design answer rather than something present in the sample data. *[write the design answer]*

---

## Privacy and shipping safely

**[OPEN]** *What must be in place before real physicians use this, and what would my first small PR
into a production codebase look like?*

Already structural: identity is held apart from the matching profile and is not logged in analytics.

---

## AI tools used

**[OPEN — required by the brief: note which tools, and share 1–2 prompts or moments where I steered
or corrected the AI.]**
