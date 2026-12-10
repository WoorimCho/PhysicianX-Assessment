'use client';

// MUST-HAVE #2: the physician can clearly see what the AI was unsure about or missed.
//
// Two things decide this screen.
//
// 1. ORDERING. Anything doubtful comes first. A review step that lists 18 fields
//    in schema order and hides the one ambiguity at position 14 has technically
//    shown it and practically hidden it.
//
// 2. EVIDENCE, NOT PERCENTAGES. Every field shows the verbatim line it came from.
//    "Here is where I read this" earns more trust than "87% confident", and it is
//    something the physician can actually check.

export type Field = {
  value: unknown;
  status?: string;
  evidence?: string;
  note?: string;
  basis?: string;
  asOf?: string;
};

export type Profile = Record<string, Field | undefined>;

type Claim = { name: string; disclaimed: boolean; evidence?: string };
type Licence = { jurisdiction: string; status: string };

const LABELS: Record<string, string> = {
  specialty: 'Specialty',
  subspecialty: 'Subspecialty',
  boardStatus: 'Board status',
  boardDetail: 'Board detail',
  licenses: 'Licences',
  workAuthorization: 'Work authorisation',
  yearsIndependentPractice: 'Years of independent practice',
  yearsIncludingTraining: 'Years including training',
  residencyStartDate: 'Residency started',
  residencyEndDate: 'Residency ended',
  independentPracticeStartDate: 'Independent practice from',
  inTraining: 'Still in training',
  trainingCompletionDate: 'Training completes',
  skills: 'Skills',
  procedures: 'Procedures',
  languages: 'Languages',
  preferredLocations: 'Preferred locations',
  preferredEmploymentTypes: 'Preferred employment types',
};

const isClaims = (v: unknown): v is Claim[] =>
  Array.isArray(v) && v.length > 0 && typeof v[0] === 'object' && v[0] !== null && 'disclaimed' in v[0];

const isLicences = (v: unknown): v is Licence[] =>
  Array.isArray(v) && v.length > 0 && typeof v[0] === 'object' && v[0] !== null && 'jurisdiction' in v[0];

const hasDisclaimed = (f: Field | undefined) => isClaims(f?.value) && f!.value.some((c) => c.disclaimed);

/**
 * A field needs attention if its status says so, or if it hides a disclaimed claim.
 *
 * NOT-APPLICABLE IS NOT MISSING. trainingCompletionDate is empty for every
 * physician who finished training, and flagging that is noise which teaches the
 * physician to ignore this section -- the one thing it cannot afford.
 */
function needsAttention(key: string, p: Profile): boolean {
  const f = p[key];
  if (!f) return false;
  // NOT-APPLICABLE IS NOT MISSING, in both directions. A completion date is empty
  // for everyone who has finished training; independent-practice figures are empty
  // for everyone who has not started it. Flagging either teaches the physician to
  // skim this section, which is the one thing it cannot survive.
  if (key === 'trainingCompletionDate' && p.inTraining?.value === false) return false;
  if (p.inTraining?.value === true &&
      ['independentPracticeStartDate', 'yearsIndependentPractice'].includes(key)) return false;
  if (f.status && ['ambiguous', 'missing', 'inferred', 'disclaimed'].includes(f.status)) return true;
  return hasDisclaimed(f);
}

/** Fields whose honest states are yes / no / we do not know. */
const BOOLEAN_FIELDS = new Set(['inTraining']);

/**
 * LICENCES ARE EDITABLE, AND THEY ARE THE ONLY LIST THAT IS.
 *
 * Brooks's CV has a "Licensure:" heading with nothing under it, so the gate says
 * "this may mean none were listed rather than none are held - please confirm".
 * Until this existed, the review step asked a question the physician could not
 * answer, on the field that moves more jobs than any other.
 *
 * Skills, procedures and languages stay read-only on purpose. They move the
 * score; licences move the BANDS - whether a job is reachable at all - so this is
 * where the editing budget goes.
 */
const LICENCE_STATUSES = ['active', 'pending', 'inactive'] as const;

function LicenceEditor({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (next: Licence[]) => void;
}) {
  const list: Licence[] = Array.isArray(value) ? (value as Licence[]) : [];

  const patch = (i: number, change: Partial<Licence>) =>
    onChange(list.map((l, j) => (j === i ? { ...l, ...change } : l)));

  return (
    <div>
      {list.length === 0 && (
        <div className="note" style={{ marginTop: 0 }}>
          None found on your CV. If you hold one, add it - it is the single thing most likely to
          change which jobs are open to you.
        </div>
      )}

      {list.map((l, i) => (
        <div className="row" key={i} style={{ marginTop: '.4rem' }}>
          <input
            type="text"
            aria-label="State or province"
            placeholder="NY"
            value={l.jurisdiction ?? ''}
            // Two-letter codes, because that is what jobs.json requiredLicenses
            // holds. Normalising here means "ny" matches "NY" without the matcher
            // having to care.
            onChange={(e) => patch(i, { jurisdiction: e.target.value.toUpperCase().slice(0, 2) })}
            style={{ width: '4.5rem', textTransform: 'uppercase' }}
          />
          <select value={l.status ?? 'active'} onChange={(e) => patch(i, { status: e.target.value })}>
            {LICENCE_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => onChange(list.filter((_, j) => j !== i))}>
            Remove
          </button>
        </div>
      ))}

      <button
        type="button"
        style={{ marginTop: '.5rem' }}
        onClick={() => onChange([...list, { jurisdiction: '', status: 'active' }])}
      >
        + Add a licence
      </button>
    </div>
  );
}

/**
 * Enums get a dropdown, never a text box.
 *
 * boardStatus was a text input, and that made correcting it almost impossible:
 * going from "certified" to "eligible" means clearing the box, and every
 * keystroke in between ("", "e", "el") is not a valid board status. The gate
 * read each one as unknown and the job list scattered on the way through. A
 * field with three legal values should offer three.
 */
const ENUMS: Record<string, { value: string; label: string }[]> = {
  boardStatus: [
    { value: 'certified', label: 'Board certified' },
    { value: 'eligible', label: 'Board eligible' },
    { value: 'none', label: 'Neither' },
  ],
};

function Editor({
  name,
  field,
  onEdit,
}: {
  name: string;
  field: Field;
  onEdit: (key: string, value: unknown) => void;
}) {
  const v = field.value;

  if (typeof v === 'boolean' || (v === null && BOOLEAN_FIELDS.has(name))) {
    return (
      <select
        value={v === null ? '' : String(v)}
        onChange={(e) => onEdit(name, e.target.value === '' ? null : e.target.value === 'true')}
      >
        <option value="">not known</option>
        <option value="true">yes</option>
        <option value="false">no</option>
      </select>
    );
  }

  // Work authorisation gets a real control rather than a text box, because it is
  // a hard gate and because this is the field most likely to be wrong -- see the
  // TN note below.
  if (name === 'workAuthorization') {
    const wa = (v ?? { unrestrictedUS: false, needs: 'none' }) as { unrestrictedUS: boolean; needs: string };
    return (
      <div className="row">
        <label>
          <input
            type="checkbox"
            checked={wa.unrestrictedUS}
            onChange={(e) =>
              onEdit(name, { unrestrictedUS: e.target.checked, needs: e.target.checked ? 'none' : wa.needs })
            }
          />{' '}
          US citizen or permanent resident
        </label>
        {!wa.unrestrictedUS && (
          <select value={wa.needs} onChange={(e) => onEdit(name, { ...wa, needs: e.target.value })}>
            <option value="none">needs no sponsorship</option>
            <option value="h1b">needs H-1B</option>
            <option value="j1Waiver">needs a J-1 waiver</option>
            <option value="tn">TN status</option>
          </select>
        )}
      </div>
    );
  }

  const options = ENUMS[name];
  if (options) {
    return (
      <select
        value={typeof v === 'string' ? v : ''}
        onChange={(e) => onEdit(name, e.target.value === '' ? null : e.target.value)}
      >
        <option value="">not known</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }

  if (name === 'licenses') {
    return <LicenceEditor value={v} onChange={(next) => onEdit(name, next)} />;
  }

  if (v === null || typeof v === 'string' || typeof v === 'number') {
    return (
      <input
        type="text"
        value={v === null ? '' : String(v)}
        placeholder="not found - you can fill this in"
        onChange={(e) => onEdit(name, e.target.value === '' ? null : e.target.value)}
      />
    );
  }

  return <Value v={v} />;
}

function Value({ v }: { v: unknown }) {
  if (v === null || v === undefined || v === '') return <span className="dim">not found</span>;

  if (isLicences(v)) {
    return (
      <span className="value">
        {v.map((l) => `${l.jurisdiction} (${l.status})`).join(', ')}
      </span>
    );
  }

  if (isClaims(v)) {
    return (
      <span>
        {v.map((c, i) => (
          <span key={c.name}>
            {i > 0 && ', '}
            {/* A disclaimed claim is shown struck through, because the CV itself
                negated it. It is not a skill this physician is offering. */}
            <span
              className={c.disclaimed ? 's-disclaimed' : 'value'}
              style={c.disclaimed ? { textDecoration: 'line-through' } : undefined}
              title={c.evidence}
            >
              {c.name}
            </span>
          </span>
        ))}
      </span>
    );
  }

  if (Array.isArray(v)) return <span className="value">{v.length ? v.join(', ') : <span className="dim">none listed</span>}</span>;

  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return <span className="value">{Object.entries(o).map(([k, val]) => `${k}: ${val}`).join(' · ')}</span>;
  }

  return <span className="value">{String(v)}</span>;
}

function FieldCard({
  name,
  field,
  onEdit,
}: {
  name: string;
  field: Field;
  onEdit: (key: string, value: unknown) => void;
}) {
  // A field sitting in "worth your attention" must not be badged "extracted".
  // The badge has to say why the field is where it is, or the two disagree in
  // front of the physician and neither is believed.
  const disclaimed = hasDisclaimed(field);
  const status = disclaimed ? 'disclaimed' : (field.status ?? 'extracted');

  const wa = field.value as { needs?: string } | null;

  return (
    <div className="card">
      <div className="row">
        <h3 className="grow">{LABELS[name] ?? name}</h3>
        <span className={`badge s-${status}`}>{status}</span>
      </div>

      <div style={{ marginTop: '.35rem' }}>
        <Editor name={name} field={field} onEdit={onEdit} />
      </div>

      {disclaimed && (
        <div className="note">
          One of these is struck through because your CV qualifies it. It is not counted when
          matching, so it will not put you forward for roles built around it.
        </div>
      )}

      {/* Domain knowledge the model has no way to supply, surfaced as a question
          to the physician rather than a silent correction to their own CV. */}
      {name === 'workAuthorization' && wa?.needs === 'tn' && (
        <div className="note">
          <strong>Worth checking.</strong> For physicians, TN status is limited to teaching and
          research; it does not cover direct patient care, for which the usual route is H-1B. If you
          are applying for clinical posts it is worth confirming which applies to you, because
          employers sponsor them separately.
        </div>
      )}

      {/* Derived numbers show their working and the date they were computed
          against, because they change every month while the CV does not. */}
      {field.basis && (
        <div className="note">
          {field.basis}, as of {field.asOf}
        </div>
      )}

      {field.note && <div className="note">{field.note}</div>}
      {field.evidence && <div className="evidence">{field.evidence}</div>}
    </div>
  );
}

export default function Review({
  profile,
  onEdit,
}: {
  profile: Profile;
  onEdit: (key: string, value: unknown) => void;
}) {
  const keys = Object.keys(LABELS).filter((k) => profile[k]);
  const attention = keys.filter((k) => needsAttention(k, profile));
  const confident = keys.filter((k) => !needsAttention(k, profile));

  return (
    <section>
      <h2>
        {attention.length} field{attention.length === 1 ? '' : 's'} worth your attention
      </h2>
      <p className="sub">
        Everything here was read from your CV, derived from it, or could not be found. Correct
        anything that is wrong and the job list below re-ranks as you type.
      </p>

      {attention.map((k) => (
        <FieldCard key={k} name={k} field={profile[k]!} onEdit={onEdit} />
      ))}

      <h2>Read straight from your CV</h2>
      <p className="sub">These were stated plainly. Worth a glance, not a decision.</p>

      {confident.map((k) => (
        <FieldCard key={k} name={k} field={profile[k]!} onEdit={onEdit} />
      ))}
    </section>
  );
}
