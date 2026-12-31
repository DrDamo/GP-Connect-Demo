import type { RefKind, RefOption } from '../../recordRefs'

// ---------------------------------------------------------------------------
// Pickers for references to other records in the draft (see recordRefs.ts)
// ---------------------------------------------------------------------------

const SELECT_CLS =
  'w-full rounded border border-nhs-grey-4 dark:border-line-strong px-2 py-1.5 text-sm ' +
  'text-nhs-grey-1 dark:bg-surface ' +
  'focus:border-nhs-blue focus:outline-none focus:ring-1 focus:ring-nhs-blue'

const KIND_LABEL: Record<RefKind, string> = {
  Patient: 'Patient',
  Organization: 'Organisations',
  Practitioner: 'Practitioners',
  ReferralRequest: 'Referrals',
  ProcedureRequest: 'Diary entries',
  DocumentReference: 'Documents',
  DiagnosticReport: 'Investigations',
  Observation: 'Coded data',
}

const optionLabel = (o: RefOption) => (o.confidential ? `${o.label} — confidential, not sent` : o.label)

function Label({ label, hint }: { label: string; hint?: string }) {
  return (
    <label className="block text-xs font-medium text-nhs-grey-3 uppercase tracking-wide mb-0.5">
      {label}
      {hint && <span className="ml-1 normal-case tracking-normal font-normal text-nhs-grey-3 dark:text-muted">{hint}</span>}
    </label>
  )
}

/** A single reference, grouped by record kind when more than one kind is offered. */
export function RefSelect({
  label,
  options,
  value,
  onChange,
  disabled,
  hint,
}: {
  label: string
  options: RefOption[]
  value?: string
  onChange: (tempId: string | undefined) => void
  disabled?: boolean
  hint?: string
}) {
  const kinds = [...new Set(options.map(o => o.kind))]
  return (
    <div>
      <Label label={label} hint={hint} />
      <select
        value={value ?? ''}
        onChange={e => onChange(e.target.value || undefined)}
        disabled={disabled}
        className={`${SELECT_CLS} disabled:opacity-50`}
      >
        <option value="">— None —</option>
        {kinds.length > 1
          ? kinds.map(k => (
              <optgroup key={k} label={KIND_LABEL[k]}>
                {options.filter(o => o.kind === k).map(o => (
                  <option key={o.tempId} value={o.tempId}>{optionLabel(o)}</option>
                ))}
              </optgroup>
            ))
          : options.map(o => <option key={o.tempId} value={o.tempId}>{optionLabel(o)}</option>)}
      </select>
    </div>
  )
}

/** Any number of references, as checkboxes grouped by record kind. */
export function RefChecklist({
  label,
  options,
  value,
  onChange,
  emptyText,
  sideBySide,
}: {
  label: string
  options: RefOption[]
  value: string[]
  onChange: (tempIds: string[]) => void
  emptyText: string
  /** Lay the record kinds out in columns instead of one under another */
  sideBySide?: boolean
}) {
  const kinds = [...new Set(options.map(o => o.kind))]
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter(x => x !== id))
  return (
    <div>
      <Label label={label} />
      {options.length === 0 ? (
        <p className="text-xs text-nhs-grey-3 dark:text-muted">{emptyText}</p>
      ) : (
        <div className={sideBySide && kinds.length > 1 ? 'grid grid-cols-2 gap-3' : 'space-y-2'}>
          {kinds.map(k => (
            <div key={k}>
              {kinds.length > 1 && (
                <p className="text-xs text-nhs-grey-3 dark:text-muted mb-1">{KIND_LABEL[k]}</p>
              )}
              <div className="space-y-1">
                {options.filter(o => o.kind === k).map(o => (
                  <label key={o.tempId} className="flex items-center gap-2 text-xs text-nhs-grey-2 dark:text-ink-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={value.includes(o.tempId)}
                      onChange={e => toggle(o.tempId, e.target.checked)}
                      className="rounded border-nhs-grey-4 dark:border-line-strong"
                    />
                    <span>{optionLabel(o)}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
