import type { DraftCodedTerm } from '../../types'
import { SnomedPicker } from './SnomedPicker'
import { TrashIcon } from '../../components/Icons'

// ---------------------------------------------------------------------------
// CodedTermList — a repeating CodeableConcept field: one SNOMED picker per term
// ---------------------------------------------------------------------------

export function CodedTermList({
  label,
  addLabel,
  terms,
  onChange,
  semanticTag,
}: {
  label: string
  addLabel: string
  terms: DraftCodedTerm[]
  onChange: (terms: DraftCodedTerm[]) => void
  /** Restricts the picker, e.g. to a value set's hierarchies */
  semanticTag?: string
}) {
  // Always show one picker, so an empty list is still a field to type into
  const shown: DraftCodedTerm[] = terms.length > 0 ? terms : [{}]
  // Edits apply to what is shown: typing into the placeholder picker creates the first term
  const set = (i: number, t: DraftCodedTerm) => onChange(shown.map((x, j) => (j === i ? t : x)))
  const remove = (i: number) => onChange(terms.filter((_, j) => j !== i))

  return (
    <div className="space-y-2">
      {shown.map((t, i) => (
        <div key={i} className="flex items-end gap-2">
          <div className="flex-1 min-w-0">
            <SnomedPicker
              label={shown.length > 1 ? `${label} ${i + 1}` : label}
              value={t.term ?? ''}
              code={t.code}
              semanticTag={semanticTag}
              onChange={({ value, code }) => set(i, { term: value, code })}
            />
          </div>
          {terms.length > 1 && (
            <button type="button" onClick={() => remove(i)} className="text-nhs-red hover:opacity-70 p-1 mb-1" title="Remove">
              <TrashIcon className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...shown, {}])}
        className="text-xs text-nhs-blue hover:underline"
      >
        + {addLabel}
      </button>
    </div>
  )
}
