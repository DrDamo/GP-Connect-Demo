// Records degraded by earlier versions of this app carry this suffix in
// CodeableConcept.text; it is stripped for display. Current degrades leave the
// text alone — see src/fhir/degradeNote.ts.
export const DEGRADED_TEXT_PATTERN = /^(.*) \(degraded from SNOMED CT (\d+)\)$/
