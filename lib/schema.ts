// What we ask the model for, and how we ask.
//
// TWO RULES SHAPE THIS WHOLE FILE.
//
// 1. Every field exists because a field in jobs.json consumes it, or because the
//    physician has to confirm it. Nothing is here because "CVs have it".
//
// 2. The model reports FACTS AND DATES. It never computes a number of years.
//    See lib/dates.ts for why: asked for years of practice it answered 1 and
//    explained "through 2024", off by 2.3 years on a hard gate, because it does
//    not know what day it is.

/** Wraps a value with how we came to believe it. This is Field<T> from lib/profile.ts, expressed as JSON Schema so the model is held to the same shape the app's types declare. */
const field = (value: object, description: string) => ({
  type: 'object',
  description,
  properties: {
    value,
    status: {
      type: 'string',
      enum: ['extracted', 'inferred', 'ambiguous', 'disclaimed', 'missing'],
      description: 'How you got this, and why it is not certain.',
    },
    evidence: { type: 'string', description: 'The verbatim line from the CV. Quote exactly.' },
    note: { type: 'string', description: 'One plain sentence a physician would understand. Only when status is not "extracted".' },
  },
  required: ['value', 'status'],
});

const str = { type: ['string', 'null'] };
const strList = { type: 'array', items: { type: 'string' } };

/** A skill the CV disclaims is not a skill the CV claims. */
const claimList = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      disclaimed: { type: 'boolean', description: 'True when the CV qualifies or negates it.' },
      evidence: { type: 'string' },
    },
    required: ['name', 'disclaimed'],
  },
};

export const schema = {
  type: 'object',
  properties: {
    // ---------------------------------------------------------------- the gate
    // Uploading the assessment brief itself returns a valid PDF that is not a CV.
    // Without this the model is handed a schema full of required fields and no CV,
    // which is the exact situation where it invents one.
    document: {
      type: 'object',
      description: 'Whether this document is a physician CV at all.',
      properties: {
        isPhysicianCV: { type: 'boolean' },
        appearsToBe: {
          type: 'string',
          description: 'When isPhysicianCV is false, what this document actually is.',
        },
      },
      required: ['isPhysicianCV'],
    },

    // ------------------------------------------------------------- identity
    // Held apart from everything below. Matching never reads it; analytics never
    // logs it. It is the part that needs real handling before a real physician
    // uses this.
    identity: {
      type: 'object',
      properties: {
        fullName: field(str, 'Full name.'),
        email: field(str, 'Email address.'),
        phone: field(str, 'Phone number.'),
        currentLocation: field(str, 'Where they are now. City and state/province.'),
      },
      required: ['fullName', 'email', 'phone', 'currentLocation'],
    },

    // ----------------------------------------------------------- hard gates
    specialty: field(str, 'Primary clinical specialty.'),
    subspecialty: field(str, 'Subspecialty, if any.'),

    boardStatus: field(
      { type: ['string', 'null'], enum: ['certified', 'eligible', 'none', null] },
      'Board status. BOARD ELIGIBLE IS NOT BOARD CERTIFIED. "ABIM-BE" means eligible.',
    ),
    boardDetail: field(str, 'The detail behind the status, e.g. "ABIM exam sat 08/2023, result awaited".'),

    licenses: field(
      {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            jurisdiction: { type: 'string', description: 'Two-letter state or province code.' },
            status: { type: 'string', enum: ['active', 'pending', 'inactive', 'unknown'] },
          },
          required: ['jurisdiction', 'status'],
        },
      },
      'Medical licences. A licence APPLIED FOR is "pending", not "active". They are different facts.',
    ),

    workAuthorization: field(
      {
        type: 'object',
        properties: {
          unrestrictedUS: { type: 'boolean', description: 'US citizen or permanent resident.' },
          needs: { type: 'string', enum: ['none', 'h1b', 'j1Waiver', 'tn'] },
        },
        required: ['unrestrictedUS', 'needs'],
      },
      'What this physician would need an employer to support. Report what the CV CLAIMS, even if the claim looks wrong; flag doubts in "note" rather than correcting silently.',
    ),

    // ---------------------------------------------------- DATES, NOT DURATIONS
    residencyStartDate: field(str, 'When residency began. The DATE AS WRITTEN on the CV. Do not convert it.'),
    residencyEndDate: field(str, 'When residency ended or will end. The DATE AS WRITTEN on the CV. Do not convert it.'),
    independentPracticeStartDate: field(str, 'When independent practice began, after training. The DATE AS WRITTEN.'),

    inTraining: field({ type: ['boolean', 'null'] }, 'Still a resident or fellow.'),
    trainingCompletionDate: field(str, 'Expected completion, if still training. DATE AS WRITTEN.'),

    // ----------------------------------------------------------- soft score
    skills: field(claimList, 'Clinical skills. Mark disclaimed when the CV qualifies one.'),
    procedures: field(claimList, 'Procedures performed.'),
    languages: field(strList, 'Languages spoken.'),
    preferredLocations: field(strList, 'Where they want to work.'),
    preferredEmploymentTypes: field(strList, 'e.g. full_time, locum, part_time.'),
  },
  required: ['document'],
};

export const PROMPT = `You are extracting a structured profile from a physician's CV, for a system that matches physicians to job postings. A physician will read what you produce and correct it.

FIRST, decide whether this document is actually a physician's CV. If it is not (a job posting, an assessment brief, an invoice, a CV from another profession), set document.isPhysicianCV to false, say what it appears to be in document.appearsToBe, and leave every other field missing. Do not build a profile out of a document that does not contain one.

For every field, report HOW you came to it:
- "extracted"   the CV states it plainly.
- "inferred"    you worked it out from other facts on the page.
- "ambiguous"   the CV can honestly be read more than one way. Give BOTH readings in "note".
- "disclaimed"  the CV mentions it but qualifies or negates it (e.g. "fellowship exposure only; not a current practice focus"). The value is NOT a current capability.
- "missing"     not found, OR a section was present but empty. Say which in "note" — they are different facts.

Rules that matter here:

1. NEVER compute a duration or a number of years. Report the DATES, exactly as the CV writes them. Code does the arithmetic, because code knows today's date and you do not.
2. "Board eligible" is not "board certified".
3. A licence applied for is not a licence held.
4. A skill the CV qualifies is disclaimed, not claimed.
5. Report what the CV CLAIMS about work authorisation, even where the claim looks mistaken. Put the doubt in "note". Do not quietly correct a physician's own statement about their status.

Do not guess to fill a field. "ambiguous" or "missing" with a clear note is a BETTER answer than a confident wrong one.

Quote the exact line you used in "evidence".`;
