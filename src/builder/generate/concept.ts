// How Create a Record writes clinical CodeableConcepts, following
// https://simplifier.net/guide/gpconnect-data-model/Home/Build/Codeable-Concept
//
// - A coding is written only when there is a code to put in it.
// - A code picked by the user is flagged userSelected (never sent as false).
//   Its display is the preferred term the picker showed, so `text` is left out:
//   it would only repeat the user-selected display.
// - A term with no code is sent as `text` alone.
//
// No description ID extension is written: the terminology search returns
// preferred terms without their description IDs.

export const SNOMED_SYSTEM = 'http://snomed.info/sct'

export function snomedConcept(code: string | undefined, term: string | undefined): fhir3.CodeableConcept | undefined {
  if (code) {
    return { coding: [{ system: SNOMED_SYSTEM, code, ...(term ? { display: term } : {}), userSelected: true }] }
  }
  return term ? { text: term } : undefined
}

/** For mandatory elements, where nothing recorded still needs a CodeableConcept. */
export function requiredSnomedConcept(code: string | undefined, term: string | undefined): fhir3.CodeableConcept {
  return snomedConcept(code, term) ?? { text: 'Unknown' }
}
