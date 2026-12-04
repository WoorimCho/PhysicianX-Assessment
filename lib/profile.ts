// THE CANONICAL TYPES. Everything else in lib/ refers back to this file.
//
// DESIGN RULE: every field below exists because a field in jobs.json consumes it,
// or because the physician has to confirm it. Nothing is here because "CVs have
// it." That rule decided what is in AND what is left out.

/**
 * Why a status and not a confidence number.
 *
 * The three sample CVs break extraction in three different ways, so one 0-1
 * score collapses three questions into one and asks the physician the wrong
 * thing. These five say what is actually wrong, and each implies its own ask.
 */
export type FieldStatus =
  | 'extracted'   // stated plainly in the CV. Show it, let them move on.
  | 'inferred'    // derived, not stated. e.g. years computed from dates.
  | 'ambiguous'   // readable two ways. Show both readings, make them pick.
  | 'disclaimed'  // present, but the CV itself qualifies or negates it.
  | 'missing';    // not found, OR a section was present and empty.

export type Field<T> = {
  value: T | null;
  status: FieldStatus;
  /** Verbatim snippet from the CV. This is what builds trust, not a percentage. */
  evidence?: string;
  /** One plain sentence: why this is flagged, in words a physician would use. */
  note?: string;
  /** Set once the physician edits it. Never silently overwrite a human answer. */
  confirmedByPhysician?: boolean;
};

/** A skill the CV mentions but disclaims is not the same as one it claims. */
export type Claim = {
  name: string;
  /** True for e.g. "fellowship exposure only; not a current practice focus". */
  disclaimed: boolean;
  evidence?: string;
};

export type LicenseStatus = 'active' | 'pending' | 'inactive' | 'unknown';

export type License = {
  /** Two-letter state or province code, to match jobs.json requiredLicenses. */
  jurisdiction: string;
  status: LicenseStatus;
};

/** Mirrors jobs.json visaSponsorship so the gate is a direct comparison. */
export type WorkAuthorization = {
  unrestrictedUS: boolean;
  needs: 'none' | 'h1b' | 'j1Waiver' | 'tn';
};

/**
 * Identity is deliberately separate from the matching profile.
 * Matching never reads it, analytics never logs it, and it is the part that
 * would need real handling before a real physician ever used this.
 */
export type Identity = {
  fullName: Field<string>;
  email: Field<string>;
  phone: Field<string>;
  currentLocation: Field<string>;
};

export type PhysicianProfile = {
  identity: Identity;

  // ---------------------------------------------------------------- hard gates
  specialty: Field<string>;
  subspecialty: Field<string>;

  /** jobs.json boardRequirement is 'certified' | 'eligible'. Mirror it exactly. */
  boardStatus: Field<'certified' | 'eligible' | 'none'>;
  boardDetail: Field<string>;

  licenses: Field<License[]>;
  workAuthorization: Field<WorkAuthorization>;

  /**
   * DATES, extracted. The model reports these and never computes a duration.
   * See lib/dates.ts for the 2.3-year error that made this non-negotiable.
   */
  residencyStartDate: Field<string>;
  residencyEndDate: Field<string>;
  independentPracticeStartDate: Field<string>;

  inTraining: Field<boolean>;
  /** The field that turns "0% on everything" into "eligible from June 2027". */
  trainingCompletionDate: Field<string>;

  // ---------------------------------------------------------------- soft score
  skills: Field<Claim[]>;
  procedures: Field<Claim[]>;
  languages: Field<string[]>;
  preferredLocations: Field<string[]>;
  preferredEmploymentTypes: Field<string[]>;
};

/**
 * DELIBERATELY NOT IN THE PROFILE
 *
 * Medical school, degree dates, publications, memberships, teaching, research
 * posts, references.
 *
 * Not because they are uninteresting, but because no field in jobs.json consumes
 * any of them. Extracting them would mean holding more personal data than the
 * product can act on, which is the wrong default for a CV pipeline.
 */
