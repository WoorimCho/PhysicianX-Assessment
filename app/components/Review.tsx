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

/** A field needs attention if its status says so, or if it hides a disclaimed claim. */
function needsAttention(f: Field | undefined): boolean {
  if (!f) return false;
  if (f.status && ['ambiguous', 'missing', 'inferred', 'disclaimed'].includes(f.status)) return true;
  return isClaims(f.value) && f.value.some((c) => c.disclaimed);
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
  const status = field.status ?? 'extracted';
  // Only simple values are editable here. Correcting a licence list or a skill
  // array properly is a bigger piece of UI than this exercise needs, and the
  // complexity budget went on extraction and matching instead.
  const editable = field.value === null || ['string', 'number', 'boolean'].includes(typeof field.value);

  return (
    <div className="card">
      <div className="row">
        <h3 className="grow">{LABELS[name] ?? name}</h3>
        <span className={`badge s-${status}`}>{status}</span>
      </div>

      <div style={{ marginTop: '.35rem' }}>
        {editable ? (
          <input
            type="text"
            value={field.value === null ? '' : String(field.value)}
            placeholder="not found - you can fill this in"
            onChange={(e) => onEdit(name, e.target.value === '' ? null : e.target.value)}
          />
        ) : (
          <Value v={field.value} />
        )}
      </div>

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
  const attention = keys.filter((k) => needsAttention(profile[k]));
  const confident = keys.filter((k) => !needsAttention(profile[k]));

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
