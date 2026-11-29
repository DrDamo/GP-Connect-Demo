import { useContext, useEffect, useRef } from 'react'
import { terminologyHeaders } from '../../lib/terminologyAuth'
import type { TerminologyConfig } from '../../lib/terminologyConfig'
import { SnomedTermsContext } from './SnomedTermsContext'
import { chooseTerm, type ConceptTerms } from './chooseTerm'

// Shared by every picker showing the same code; only answers with data are kept
const cache = new Map<string, Promise<ConceptTerms | undefined>>()

export function fetchConceptTerms(config: Partial<TerminologyConfig>, code: string): Promise<ConceptTerms | undefined> {
  if (!config.serverUrl) return Promise.resolve(undefined)
  const key = `${config.serverUrl}|${code}`
  let terms = cache.get(key)
  if (!terms) {
    terms = requestConceptTerms(config, code).then(found => {
      if (!found) cache.delete(key)
      return found
    })
    cache.set(key, terms)
  }
  return terms
}

async function requestConceptTerms(config: Partial<TerminologyConfig>, code: string): Promise<ConceptTerms | undefined> {
  try {
    const headers = await terminologyHeaders(config.token)
    const res = await fetch(`${config.serverUrl}/api/snomed/descriptions/${code}`, { headers })
    if (!res.ok) return undefined
    const body = await res.json() as ConceptTerms
    return body.available ? body : undefined
  } catch {
    return undefined
  }
}

/**
 * For a picker: after a code is picked, selects the term the user typed (or
 * the preferred term), records its description and reports the term.
 * Nothing happens where there is no description data.
 */
export function useTermChoice(
  config: Partial<TerminologyConfig>,
  current: { code?: string },
  onTerm: (code: string, term: string) => void,
) {
  const register = useContext(SnomedTermsContext)
  // The latest props, for when the descriptions arrive
  const latest = useRef({ code: current.code, onTerm, picked: 0 })
  useEffect(() => { latest.current.code = current.code; latest.current.onTerm = onTerm })

  /** `shown` is the result's preferred term; `picked` a synonym chosen from it. */
  return async (code: string, shown: string, typed: string, picked?: string) => {
    // Until (or unless) its description is known, a picked synonym is recorded
    // with its preferred term, so the record can still carry both
    if (picked) register(code, picked, { preferredTerm: shown })
    const pick = ++latest.current.picked
    const terms = await fetchConceptTerms(config, code)
    // Ignore an answer for a code that has since been changed or removed
    if (!terms || pick !== latest.current.picked || latest.current.code !== code) return
    // A synonym the user picked is never swapped for another term
    const chosen = picked ? terms.terms.find(t => t.term === picked) : chooseTerm(terms, typed, shown)
    if (!chosen) return
    register(code, chosen.term, { descriptionId: chosen.descriptionId, preferredTerm: terms.preferred!.term })
    if (chosen.term !== (picked ?? shown)) latest.current.onTerm(code, chosen.term)
  }
}
