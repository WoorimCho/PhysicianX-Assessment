// Matching a profile against jobs.json.
//
// TWO HALVES, AND THE SPLIT IS THE POINT.
//
//   HARD GATES decide whether the physician can lawfully hold the post at all:
//   licence, board requirement, visa pathway, years of experience, still in
//   training. These are pass/fail because they encode months of external process
//   -- licensure boards, specialty boards, immigration -- that no amount of
//   enthusiasm shortens.
//
//   THE SOFT SCORE is about fit: specialty, skills, procedures, language,
//   location. It moves a percentage; it never decides eligibility.
//
// Collapsing both into one number produces "4% match" on every job for a resident,
// which is accurate and useless. Separating them produces "not eligible yet, and
// here is what changes in June 2027", which is a product.

import type { DerivedYears } from './derive';
import { parsePartialDate } from './dates';

// ---------------------------------------------------------------- job shape
export type Job = {
  id: string;
  title: string;
  specialty: string;
  subspecialty: string | null;
  employmentType: string;
  organization: string;
  location: { city: string; state: string; country: string };
  requiredLicenses: string[];
  boardRequirement: string;
  visaSponsorship: { h1b: boolean; j1Waiver: boolean; tn: boolean };
  minYearsExperience: number;
  preferredSkills: string[];
  preferredProcedures: string[];
  preferredLanguages: string[];
  description: string;
  contactEmail: string;
};

// ---------------------------------------------------------------- outcomes
//
// THREE OUTCOMES, NOT TWO -- the same choice as the field statuses and the UI.
//
// 'unknown' exists because of cv-03. Brooks has a "Licensure:" heading with
// nothing under it. Scoring that as a FAIL would reject him for a blank section,
// which is precisely the mistake this whole design is built to avoid. We do not
// know, so we say we do not know, and the review step asks him.
//
// 'depends' exists because of cv-02. minYearsExperience never says whether
// residency counts, and Montes Vega reads as 3.3 years post-training or 6.9
// including it. On a 5-year posting those give opposite answers. Picking one
// silently is the failure; naming the fork is the feature.
// 'obtainable' came out of running this against real data. Montes Vega holds a
// NJ licence and NOT ONE of the twelve jobs requires NJ, so a flat pass/fail
// licence gate made him eligible for zero of them -- which is true, and useless,
// and would be true for almost any physician, since nobody is licensed in fifty
// states.
//
// But job-004 asks for board ELIGIBLE (he is), sponsors a J-1 waiver (he needs
// one), wants zero years and is Internal Medicine. The ONLY thing between him and
// it is a Florida licence.
//
// So: BARRIERS DIFFER BY WHO CAN REMOVE THEM.
//   licence      -> the physician can, in months. Routine.
//   visa         -> ONLY the employer can. If they will not, nothing changes it.
//   board, years -> the physician can, but on a scale of years, not months.
//
// A to-do and a wall must not render the same way. Only the licence gate returns
// 'obtainable': board certification is arguably the same shape but sits on an exam
// cycle that can be a year out, and calling that "obtainable" would make almost
// everything obtainable and the distinction would stop meaning anything.
// 'later' came out of running Brooks. He is a PGY-3 who finishes in June 2027, so
// EVERY job failed on training and all twelve landed under "Not eligible — a
// requirement here is not one effort can change." The gate's own sentence said the
// opposite: "this is not a permanent barrier, it is a date."
//
// The UI was contradicting itself in front of the physician. A known date is not a
// wall, and "not yet" is the entire product answer for a resident.
export type GateOutcome = 'pass' | 'fail' | 'unknown' | 'depends' | 'obtainable' | 'later';

export type GateResult = {
  gate: 'specialty' | 'licence' | 'board' | 'visa' | 'experience' | 'training';
  outcome: GateOutcome;
  /** A whole sentence a physician can read. This IS the "plain reason". */
  reason: string;
  /** Set when the failure has an expiry rather than being permanent. */
  blockedUntil?: string;
  /** What the physician could actually do about it. Only for 'obtainable'. */
  remedy?: string;
};

export type JobMatch = {
  job: Job;
  eligible: 'yes' | 'obtainable' | 'later' | 'unknown' | 'no';
  gates: GateResult[];
  /** 0-100 fit, only meaningful once eligibility is settled. */
  score: number;
  scoreReasons: string[];
};

// ---------------------------------------------------------------- weights
//
// A judgment call, stated in one place so it can be argued with.
//
// Specialty USED to be the heaviest score. It is now a hard gate instead, so
// scoring it as well would count it twice. Once eligibility is settled, fit is
// about what this physician actually does day to day -- which is skills and
// procedures. Subspecialty stays scored because it is a matter of emphasis
// rather than qualification: a general cardiologist can take a noninvasive post.
export const WEIGHTS = {
  subspecialty: 20,
  skills: 35,
  procedures: 25,
  location: 12,
  languages: 8,
} as const;

// ---------------------------------------------------------------- profile access
// Field<T> comes from lib/profile.ts, the one place the shape is defined. The
// status is loosened to string here only because the model's reply is parsed
// JSON and has not been validated into the union yet.
import type { Field as StrictField } from './profile';
type Field<T> = Omit<StrictField<T>, 'status'> & { status?: string };

type Profile = {
  specialty?: Field<string>;
  subspecialty?: Field<string>;
  boardStatus?: Field<'certified' | 'eligible' | 'none'>;
  boardDetail?: Field<string>;
  licenses?: Field<{ jurisdiction: string; status: string }[]>;
  workAuthorization?: Field<{ unrestrictedUS: boolean; needs: string }>;
  inTraining?: Field<boolean>;
  trainingCompletionDate?: Field<string>;
  skills?: Field<{ name: string; disclaimed: boolean }[]>;
  procedures?: Field<{ name: string; disclaimed: boolean }[]>;
  languages?: Field<string[]>;
  preferredLocations?: Field<string[]>;
  yearsIndependentPractice?: DerivedYears;
  yearsIncludingTraining?: DerivedYears;
};

// ------------------------------------------------- coercion at the boundary
//
// SCHEMA ENFORCEMENT IS A CONTRACT WITH A MODEL, NOT A TYPE SYSTEM.
//
// The reply arrives as parsed JSON and nothing has validated it into Field<T>.
// Google's own docs warn that output can be "schema-compliant but semantically
// incorrect"; it can also simply be the WRONG TYPE -- a string where an array was
// declared. Four of those crashed this matcher outright (see
// scripts/check-robustness.ts), and a crash is a blank screen, which is the worst
// of the three outcomes this app works to keep apart: a failed read must never
// look like an empty CV.
//
// So every read of a model-supplied value goes through one of these. A wrong type
// degrades to "we don't know" instead of throwing.

const asText = (v: unknown): string => (typeof v === 'string' ? v : '');
const asList = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);

const norm = (s: unknown) => asText(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Overlap, ignoring anything the CV disclaimed. */
function claimOverlap(
  claims: unknown,
  wanted: string[],
): { hits: string[]; ignored: string[] } {
  const list = asList<{ name?: unknown; disclaimed?: unknown }>(claims);
  const hits: string[] = [];
  const ignored: string[] = [];
  for (const w of wanted) {
    const target = norm(w);
    const found = list.find(
      (c) => c && (norm(c.name).includes(target) || (!!norm(c.name) && target.includes(norm(c.name)))),
    );
    if (!found) continue;
    // THE SINGLE MOST IMPORTANT LINE IN THIS FILE.
    // Fortier's CV lists "diagnostic cardiac catheterization (limited, fellowship
    // exposure only; NOT a current practice focus)". A matcher that scores skill
    // NAMES puts her in interventional cardiology roles she has explicitly said
    // she does not practise. A disclaimed claim is not a claim.
    if (found.disclaimed) ignored.push(w);
    else hits.push(w);
  }
  return { hits, ignored };
}

// ---------------------------------------------------------------- gates
/**
 * SPECIALTY IS A GATE, NOT A SCORE.
 *
 * This was a scoring weight until an Emergency Medicine resident came back
 * "eligible, on a known date" for Interventional Cardiologist at 0% fit. A date
 * does not make an emergency physician a cardiologist. Specialty training is the
 * hardest barrier in this whole set -- years of fellowship, not months of
 * paperwork -- so it belongs with the licences and the visas.
 *
 * Subspecialty stays in the score. A general cardiologist can take a noninvasive
 * cardiology post; that is emphasis, not qualification.
 */
function specialtyGate(p: Profile, job: Job): GateResult {
  const mine = norm(p.specialty?.value ?? '');
  if (!mine) {
    return { gate: 'specialty', outcome: 'unknown', reason: `This is a ${job.specialty} post, and no specialty was found on the CV.` };
  }
  const theirs = norm(job.specialty);
  if (mine === theirs || mine.includes(theirs) || theirs.includes(mine)) {
    return { gate: 'specialty', outcome: 'pass', reason: `${job.specialty} matches your training.` };
  }
  return {
    gate: 'specialty',
    outcome: 'fail',
    reason: `This is a ${job.specialty} post and you trained in ${p.specialty?.value}. Specialty training is not something another year fixes.`,
  };
}

function licenceGate(p: Profile, job: Job): GateResult {
  const held = asList<{ jurisdiction?: unknown; status?: unknown }>(p.licenses?.value);

  if (held.length === 0) {
    return {
      gate: 'licence',
      outcome: 'unknown',
      reason:
        `This post needs an active licence in ${job.requiredLicenses.join(' or ')}. ` +
        `No licences were found on the CV, which may mean none were listed rather ` +
        `than none are held. Please confirm.`,
    };
  }

  const active = held.filter((l) => l?.status === 'active').map((l) => asText(l?.jurisdiction)).filter(Boolean);
  const pending = held.filter((l) => l?.status === 'pending').map((l) => asText(l?.jurisdiction)).filter(Boolean);

  if (job.requiredLicenses.some((r) => active.includes(r))) {
    return { gate: 'licence', outcome: 'pass', reason: `You hold an active ${job.requiredLicenses.find((r) => active.includes(r))} licence.` };
  }

  // Applied for, not yet held. A different fact, and a different sentence --
  // US licensure is state by state and takes months.
  const appliedFor = job.requiredLicenses.find((r) => pending.includes(r));
  if (appliedFor) {
    return {
      gate: 'licence',
      outcome: 'obtainable',
      reason: `Your ${appliedFor} licence is pending, not yet active. This post needs it active.`,
      remedy: `You have already applied. This opens up when ${appliedFor} grants it.`,
      blockedUntil: 'your application is granted',
    };
  }

  return {
    gate: 'licence',
    outcome: 'obtainable',
    reason:
      `Needs an active ${job.requiredLicenses.join(' or ')} licence. ` +
      `You hold ${active.length ? active.join(', ') : 'none active'}` +
      `${pending.length ? ` (${pending.join(', ')} pending)` : ''}.`,
    remedy:
      `US licensure is state by state, so this is something you can do rather than ` +
      `something the employer decides. Applying in ${job.requiredLicenses[0]} ` +
      `typically takes a few months.`,
  };
}

function boardGate(p: Profile, job: Job): GateResult {
  const status = p.boardStatus?.value;
  const required = job.boardRequirement;

  if (!status) {
    return { gate: 'board', outcome: 'unknown', reason: `This post requires board ${required}. No board status was found on the CV.` };
  }
  // Certified satisfies an 'eligible' requirement. Eligible does not satisfy 'certified'.
  if (status === 'certified' || required === status || required === 'none') {
    return { gate: 'board', outcome: 'pass', reason: `Board ${status}, and this post requires ${required}.` };
  }
  return {
    gate: 'board',
    outcome: 'fail',
    reason:
      `This post requires board ${required}. You are board ${status}` +
      `${p.boardDetail?.value ? ` (${p.boardDetail.value})` : ''}. ` +
      `Board eligible is not board certified.`,
  };
}

function visaGate(p: Profile, job: Job): GateResult {
  const auth = p.workAuthorization?.value;
  if (!auth) return { gate: 'visa', outcome: 'unknown', reason: 'No work authorisation found on the CV.' };
  if (auth.unrestrictedUS || auth.needs === 'none') {
    return { gate: 'visa', outcome: 'pass', reason: 'You need no sponsorship.' };
  }

  const key = auth.needs as keyof Job['visaSponsorship'];
  const sponsored = job.visaSponsorship[key];

  const label: Record<string, string> = { h1b: 'H-1B', j1Waiver: 'a J-1 waiver', tn: 'TN' };
  const need = label[auth.needs] ?? auth.needs;

  if (sponsored) return { gate: 'visa', outcome: 'pass', reason: `This employer sponsors ${need}.` };

  return {
    gate: 'visa',
    outcome: 'fail',
    reason: `You need ${need}, and this employer does not sponsor it.`,
  };
}

function trainingGate(p: Profile): GateResult | null {
  if (p.inTraining?.value !== true) return null;
  const done = p.trainingCompletionDate?.value;
  // A COMPLETION DATE IN THE PAST IS NOT A BARRIER, IT IS A STALE CV.
  //
  // cv-04 lists "Resident Physician ... July 2023 - June 2026" and is being read
  // in December 2026. The model read the job title and said "still in training";
  // the dates say otherwise. Blocking someone until a date that has already gone
  // is worse than not checking, because the sentence is visibly nonsense and
  // everything after it stops being believed.
  if (done) {
    const d = parsePartialDate(done);
    if (d && new Date(d.year, (d.month ?? 12) - 1, 1) < new Date()) {
      return {
        gate: 'training',
        outcome: 'unknown',
        reason:
          `Your CV lists training ending ${done}, which has already passed. If you have ` +
          `finished, confirm it above and these open up. If you extended, add the new date.`,
      };
    }
  }

  // A date still to come is 'later'. No date at all is 'unknown', because then we
  // genuinely cannot say when -- and asking is the most useful thing we can do.
  return done
    ? {
        gate: 'training',
        outcome: 'later',
        reason: `You are in training until ${done}. Not a barrier, a date.`,
        blockedUntil: done,
      }
    : {
        gate: 'training',
        outcome: 'unknown',
        reason: `You are still in training. Add your expected completion date and we can show you what opens up, and when.`,
      };
}

function experienceGate(p: Profile, job: Job): GateResult {
  const need = job.minYearsExperience;
  if (!need) return { gate: 'experience', outcome: 'pass', reason: 'No minimum experience required.' };

  const indep = p.yearsIndependentPractice?.value ?? null;
  const incl = p.yearsIncludingTraining?.value ?? null;

  if (indep === null && incl === null) {
    return { gate: 'experience', outcome: 'unknown', reason: `This post needs ${need} years. No dates on the CV let us work out how long you have been practising.` };
  }

  const passIndep = indep !== null && indep >= need;
  const passIncl = incl !== null && incl >= need;

  if (passIndep) return { gate: 'experience', outcome: 'pass', reason: `${indep} years of independent practice, against a ${need}-year minimum.` };

  // THE FORK. This is why two numbers are stored rather than one.
  if (passIncl) {
    // A resident has NO independent practice, which is not the same as two
    // numbers disagreeing. Printing "counting only independent practice, null"
    // leaked a JavaScript value into a sentence a physician reads.
    const independentPart =
      indep === null
        ? `all of yours is training so far`
        : `counting only independent practice, ${indep}`;
    return {
      gate: 'experience',
      outcome: 'depends',
      reason:
        `This post asks for ${need} years and does not say whether residency counts. ` +
        `You have ${incl} including training, and ${independentPart}. ` +
        `Worth asking the employer which they mean.`,
    };
  }

  return {
    gate: 'experience',
    outcome: 'fail',
    reason: `This post needs ${need} years. You have ${incl ?? indep ?? 0} even counting training.`,
  };
}

// ---------------------------------------------------------------- scoring
function score(p: Profile, job: Job): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let total = 0;

  const sub = norm(p.subspecialty?.value ?? '');
  const jobSub = norm(job.subspecialty ?? '');
  if (jobSub) {
    // Containment, not equality. Fortier's CV says "Noninvasive Cardiology /
    // Echocardiography" and job-001 says "Noninvasive Cardiology". Exact string
    // comparison called those a partial match and docked her the weight on the
    // single best-fitting post in the set. CVs write subspecialties the long way;
    // postings write them the short way.
    if (sub && (sub === jobSub || sub.includes(jobSub) || jobSub.includes(sub))) {
      total += WEIGHTS.subspecialty;
      reasons.push(`Subspecialty matches (${job.subspecialty}).`);
    } else if (sub) {
      reasons.push(`This post is ${job.subspecialty}; your CV says ${p.subspecialty?.value}.`);
    }
  } else {
    // No subspecialty asked for, so nothing to lose it on.
    total += WEIGHTS.subspecialty;
  }

  const sk = claimOverlap(p.skills?.value, job.preferredSkills);
  if (job.preferredSkills.length) {
    total += WEIGHTS.skills * (sk.hits.length / job.preferredSkills.length);
    if (sk.hits.length) reasons.push(`Skills matched: ${sk.hits.join(', ')}.`);
    if (sk.ignored.length) {
      reasons.push(`Not counted, because your CV disclaims them: ${sk.ignored.join(', ')}.`);
    }
  }

  const pr = claimOverlap(p.procedures?.value, job.preferredProcedures);
  if (job.preferredProcedures.length) {
    total += WEIGHTS.procedures * (pr.hits.length / job.preferredProcedures.length);
    if (pr.hits.length) reasons.push(`Procedures matched: ${pr.hits.join(', ')}.`);
    if (pr.ignored.length) {
      reasons.push(`Not counted, because your CV disclaims them: ${pr.ignored.join(', ')}.`);
    }
  }

  const prefs = asList<unknown>(p.preferredLocations?.value).map(norm).filter(Boolean);
  if (prefs.length) {
    const hit = prefs.some((x) => x === norm(job.location.state) || x.includes(norm(job.location.city)) || norm(job.location.state) === x);
    if (hit) { total += WEIGHTS.location; reasons.push(`${job.location.city}, ${job.location.state} is on your preferred list.`); }
  }

  if (job.preferredLanguages.length) {
    const spoken = asList<unknown>(p.languages?.value).map(norm);
    const hits = job.preferredLanguages.filter((l) => spoken.includes(norm(l)));
    total += WEIGHTS.languages * (hits.length / job.preferredLanguages.length);
    if (hits.length) reasons.push(`Speaks ${hits.join(', ')}.`);
  }

  return { score: Math.round(total), reasons };
}

// ---------------------------------------------------------------- entry point
export function matchJobs(profile: Profile, jobs: Job[]): JobMatch[] {
  return jobs
    .map((job) => {
      const gates = [
        specialtyGate(profile, job),
        trainingGate(profile),
        licenceGate(profile, job),
        boardGate(profile, job),
        visaGate(profile, job),
        experienceGate(profile, job),
      ].filter((g): g is GateResult => g !== null);

      // Most-blocking wins. A wall beats a date; a date beats a question; a
      // question beats an errand.
      const has = (o: GateOutcome) => gates.some((g) => g.outcome === o);
      const eligible = has('fail')
        ? ('no' as const)
        : has('later')
          ? ('later' as const)
          : has('unknown') || has('depends')
            ? ('unknown' as const)
            : has('obtainable')
              ? ('obtainable' as const)
              : ('yes' as const);

      const { score: s, reasons } = score(profile, job);

      return {
        job,
        eligible,
        gates,
        score: s,
        scoreReasons: reasons,
      };
    })
    .sort((a, b) => {
      // Eligible first, then the ones we are unsure about, then the rest.
      // Within each band, by fit. A physician should never have to scroll past
      // ten jobs they cannot take to find one they can.
      const rank = { yes: 0, obtainable: 1, later: 2, unknown: 3, no: 4 };
      return rank[a.eligible] - rank[b.eligible] || b.score - a.score;
    });
}
