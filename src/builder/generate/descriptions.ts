// Adds SNOMED CT description IDs to the codings Create a Record wrote, as the
// Codeable Concept guidance describes: display is the preferred term, the
// coding-sctdescid extension names the description the user chose, and
// descriptionDisplay carries its term when that isn't the preferred one.

import type { SnomedTermRef } from '../types'
import { SNOMED_SYSTEM } from './concept'

export const SCT_DESCRIPTION_URL = 'https://fhir.hl7.org.uk/STU3/StructureDefinition/Extension-coding-sctdescid'

/** Key of a picked term: the code, and the term the record's field holds. */
export const termKey = (code: string, term: string) => `${code}|${term}`

function describe(concept: fhir3.CodeableConcept, coding: fhir3.Coding, terms: Record<string, SnomedTermRef>): void {
  if (coding.system !== SNOMED_SYSTEM || !coding.userSelected || !coding.code || !coding.display) return
  const chosen = coding.display
  const ref = terms[termKey(coding.code, chosen)]
  if (!ref) return
  if (!ref.descriptionId) {
    // No description ID to carry the chosen wording, so it travels as text
    coding.display = ref.preferredTerm
    if (chosen !== ref.preferredTerm) concept.text = chosen
    return
  }
  const extension = {
    url: SCT_DESCRIPTION_URL,
    extension: [
      { url: 'descriptionId', valueId: ref.descriptionId },
      ...(chosen !== ref.preferredTerm ? [{ url: 'descriptionDisplay', valueString: chosen }] : []),
    ],
  } as fhir3.Extension
  // Rebuilt so the extension is written first, as FHIR orders a coding
  const rest = { ...coding, display: ref.preferredTerm }
  for (const key of Object.keys(coding)) delete coding[key as keyof fhir3.Coding]
  Object.assign(coding, { extension: [extension] }, rest)
}

export function applyDescriptionIds(bundle: fhir3.Bundle, terms: Record<string, SnomedTermRef> | undefined): void {
  if (!terms) return
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return
    const { coding } = node as { coding?: fhir3.Coding[] }
    if (Array.isArray(coding)) coding.forEach(c => describe(node as fhir3.CodeableConcept, c, terms))
    Object.values(node).forEach(walk)
  }
  walk(bundle)
}
