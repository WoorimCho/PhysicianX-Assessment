// Three analytics events, logged to the console. The brief allows "a clean
// console logger", and at this stage a logger is the honest choice: there is no
// account, no session and nobody to attribute anything to.
//
// WHY THESE THREE. They were chosen to reveal FAILURE, not success. "Uploads
// completed" would go up and to the right while the product quietly did not work.
//
//   1. cv_extracted    Did extraction work at all, how long did it take, and how
//                      much of the profile came back uncertain? Carries a count of
//                      fields by status, because "it returned a profile" and "it
//                      returned a profile anyone should trust" are different.
//
//   2. field_corrected Which fields does the physician not believe? THE MOST
//                      USEFUL OF THE THREE. A field corrected often is a prompt or
//                      schema defect, not a user error -- it is the extraction
//                      failing in a way the physician can see and we cannot.
//
//   3. matches_shown   Does anyone ever see a job they could actually take? If
//                      physicians routinely see zero eligible and zero within
//                      reach, the flow has failed no matter how good the
//                      extraction was. This is the one that measures the PRODUCT
//                      rather than the pipeline.
//
// NOTHING HERE TOUCHES IDENTITY. No name, no email, no phone, no licence number,
// no immigration status. Field NAMES, counts and durations only -- the same
// separation lib/profile.ts makes between identity and the matching profile. That
// is deliberate: an analytics pipeline is the easiest place to leak PII by
// accident, because nobody reads it until they need it.

type Counts = Record<string, number>;

export type AnalyticsEvent =
  | {
      name: 'cv_extracted';
      ms: number;
      cached: boolean;
      isPhysicianCV: boolean;
      /** How many fields came back extracted / inferred / ambiguous / disclaimed / missing. */
      statuses: Counts;
    }
  | {
      name: 'field_corrected';
      /** Field name only. Never the value the physician typed. */
      field: string;
      /** What the extraction had claimed before they changed it. */
      previousStatus: string;
    }
  | {
      name: 'matches_shown';
      /** eligible now / within reach / not yet / needs an answer / not eligible. */
      bands: Counts;
      /**
       * The score of the job sitting FIRST, which is not the highest score.
       * The list ranks by reachability before fit, so a 65% she can actually
       * take outranks a 92% blocked on visa sponsorship. That is deliberate:
       * the number worth measuring is the best job a physician could act on,
       * not the best one we could show them.
       */
      topRankedScore: number;
    };

export function track(event: AnalyticsEvent): void {
  const { name, ...rest } = event;
  // One line per event, prefixed so it can be grepped out of the dev server log,
  // and structured so swapping this for PostHog later is a one-function change.
  console.log(`[analytics] ${name}`, JSON.stringify(rest));
}

/** Counts a profile's fields by status, for cv_extracted. */
export function countStatuses(profile: Record<string, unknown>): Counts {
  const counts: Counts = {};
  for (const value of Object.values(profile)) {
    const status = (value as { status?: unknown })?.status;
    if (typeof status === 'string') counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}
