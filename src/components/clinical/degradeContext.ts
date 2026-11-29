import { createContext, useContext } from 'react'
import { findDegradeOrigin, type DegradeOrigin } from '../../fhir/degradeNote'
import { DEGRADED_TEXT_PATTERN } from './degradedText'

/** Degrade notes by resource id, for the record being shown. */
export const DegradeOriginsContext = createContext<Map<string, DegradeOrigin[]>>(new Map())

/** The original coding behind a displayed term of resource `id`, if this app
 * degraded it — read from the resource's degrade note, or from the suffix that
 * records saved by earlier versions carry in the text itself. */
export function useDegradeOrigin(id: string | undefined, text: string | undefined): { term: string; originalCode: string } | undefined {
  const origins = useContext(DegradeOriginsContext)
  const legacy = text?.match(DEGRADED_TEXT_PATTERN)
  if (legacy) return { term: legacy[1], originalCode: legacy[2] }
  const origin = id ? findDegradeOrigin(origins.get(id), text) : undefined
  return origin && { term: text!, originalCode: origin.originalCode }
}
