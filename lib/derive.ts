// THE OTHER HALF OF lib/dates.ts.
//
// The model returns dates. This turns them into the two numbers jobs.json
// actually gates on. Keeping these in separate files is not tidiness, it is the
// design: extraction is the model's job, arithmetic is code's.
//
// TWO numbers, not one. jobs.json's minYearsExperience never says whether
// residency counts, and cv-02 reads as ~3.3 years post-training or ~6.3
// including it. Storing one number silently picks an answer. Storing both makes
// the assumption visible and lets the matcher try each.

import { parsePartialDate, durationYears } from './dates';

export type DerivedYears = {
  value: number | null;
  status: 'inferred' | 'ambiguous' | 'missing';
  /** Shows the working: "Aug 2023 to Dec 2026". */
  basis?: string;
  /** The date this was computed against. The number is meaningless without it. */
  asOf?: string;
  note?: string;
};

/** The shape we need out of the model's reply. Everything else is ignored here. */
type FieldLike = { value?: unknown; status?: string; note?: string } | undefined;

function dateFieldToYears(f: FieldLike, label: string, now: Date): DerivedYears {
  const raw = typeof f?.value === 'string' ? f.value : null;

  if (!raw) {
    return {
      value: null,
      status: 'missing',
      note: `No ${label} on the CV, so years cannot be computed. Please add it.`,
    };
  }

  const parsed = parsePartialDate(raw);

  if (!parsed) {
    // Refusing to guess is the point. A guess here silently moves a hard gate.
    return {
      value: null,
      status: 'missing',
      note: `Could not read "${raw}" as a date, so years were not computed.`,
    };
  }

  const d = durationYears(parsed, now);

  return {
    value: d.years,
    // An ambiguous source date makes the number ambiguous too. It does not get
    // laundered into a confident 'inferred' by passing through arithmetic.
    status: parsed.ambiguous ? 'ambiguous' : 'inferred',
    basis: d.basis,
    asOf: d.asOf,
    note: parsed.ambiguous
      ? `${parsed.note} The ${d.years} years below depends on which reading is right.`
      : `Computed from "${raw}", not stated on the CV. Changes every month.`,
  };
}

export function deriveYears(profile: Record<string, FieldLike>, now: Date = new Date()) {
  return {
    yearsIndependentPractice: dateFieldToYears(
      profile.independentPracticeStartDate,
      'independent practice start date',
      now,
    ),
    yearsIncludingTraining: dateFieldToYears(
      profile.residencyStartDate,
      'residency start date',
      now,
    ),
  };
}
