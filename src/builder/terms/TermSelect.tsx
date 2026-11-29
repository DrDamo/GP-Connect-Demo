import { useContext, useEffect, useRef, useState } from 'react'
import type { TerminologyConfig } from '../../lib/terminologyConfig'
import { SnomedTermsContext } from './SnomedTermsContext'
import { fetchConceptTerms } from './useTermChoice'
import type { ConceptTerms } from './chooseTerm'

/** Shown under a coded picker: which of the concept's terms the record uses. */
export function TermSelect({ config, code, value, onChange }: {
  config: Partial<TerminologyConfig>
  code: string
  /** The term the field currently holds */
  value: string
  onChange: (term: string) => void
}) {
  const register = useContext(SnomedTermsContext)
  const [loaded, setLoaded] = useState<{ code: string; terms: ConceptTerms | null }>()
  const terms = loaded?.code === code ? loaded.terms : undefined
  // The latest props, for when the terms arrive
  const latest = useRef({ value, register })
  useEffect(() => { latest.current = { value, register } })

  useEffect(() => {
    let live = true
    void fetchConceptTerms(config, code).then(found => {
      if (!live) return
      // The term already in the field is shown as selected, so record its
      // description too (e.g. a record drafted while descriptions were unavailable)
      const held = found?.terms.find(t => t.term === latest.current.value)
      if (held) latest.current.register(code, held.term, { descriptionId: held.descriptionId, preferredTerm: found!.preferred!.term })
      setLoaded({ code, terms: found ?? null })
    })
    return () => { live = false }
  }, [config, code])

  if (terms === undefined) return <p className="text-xs text-nhs-grey-3 dark:text-muted">Loading terms…</p>
  if (terms === null) return <p className="text-xs text-nhs-grey-3 dark:text-muted">No description data available for this code</p>

  const current = terms.terms.find(t => t.term === value)
  return (
    <div className="space-y-0.5">
      <select
        aria-label="Term"
        value={current?.descriptionId ?? ''}
        onChange={e => {
          const picked = terms.terms.find(t => t.descriptionId === e.target.value)
          if (!picked) return
          register(code, picked.term, { descriptionId: picked.descriptionId, preferredTerm: terms.preferred!.term })
          onChange(picked.term)
        }}
        className="w-full rounded border border-nhs-grey-4 dark:border-line-strong px-2 py-1.5 text-sm text-nhs-grey-1 dark:bg-surface dark:text-ink focus:border-nhs-blue focus:outline-none focus:ring-1 focus:ring-nhs-blue"
      >
        {!current && <option value="">Select a term</option>}
        {terms.terms.map(t => (
          <option key={t.descriptionId} value={t.descriptionId}>
            {t.term}{t.descriptionId === terms.preferred?.descriptionId ? ' (preferred)' : ''}
          </option>
        ))}
      </select>
      {current && <p className="text-[11px] font-mono text-nhs-grey-3 dark:text-muted">Description ID {current.descriptionId}</p>}
    </div>
  )
}
