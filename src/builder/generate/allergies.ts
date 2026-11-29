import type { DraftRecord, DraftAllergy } from '../types'
import type { TempIdMap } from '../idMap'
import { excludeConfidential, nopatMeta } from './security'
import { listContent } from './lists'
import { requiredSnomedConcept, snomedConcept } from './concept'

const END_EXT = 'https://fhir.nhs.uk/STU3/StructureDefinition/Extension-CareConnect-GPC-AllergyIntoleranceEnd-1'

function makeAllergyResource(
  draft: DraftAllergy,
  map: TempIdMap,
  patientRef: string,
): fhir3.AllergyIntolerance {
  const { id } = map.entry(draft._tempId)

  const endExt: fhir3.Extension | undefined =
    draft.status === 'resolved' && (draft.endDate || draft.endReason)
      ? {
          url: END_EXT,
          extension: [
            ...(draft.endDate ? [{ url: 'endDate', valueDateTime: draft.endDate }] : []),
            ...(draft.endReason ? [{ url: 'reasonEnded', valueString: draft.endReason }] : []),
          ],
        }
      : undefined

  const resource: fhir3.AllergyIntolerance = {
    resourceType: 'AllergyIntolerance',
    id,
    ...nopatMeta(draft.notForPfs),
    clinicalStatus: draft.status ?? 'active',
    verificationStatus: 'confirmed',
    ...(draft.category ? { category: [draft.category] } : {}),
    ...(draft.criticality ? { criticality: draft.criticality } : {}),
    code: snomedConcept(draft.snomedCode, draft.causativeAgent) ?? {},
    patient: { reference: patientRef },
    ...(draft.onsetDate ? { onsetDateTime: draft.onsetDate } : {}),
    ...(draft.lastOccurrence ? { lastOccurrence: draft.lastOccurrence } : {}),
    ...(draft.recorderTempId
      ? { recorder: { reference: map.ref(draft.recorderTempId, 'Practitioner') } }
      : {}),
    ...(draft.reaction
      ? {
          reaction: [
            {
              manifestation: [requiredSnomedConcept(draft.reactionCode, draft.reaction)],
              ...(draft.reactionDescription ? { description: draft.reactionDescription } : {}),
              ...(draft.reactionOnset ? { onset: draft.reactionOnset } : {}),
              ...(draft.reactionSeverity ? { severity: draft.reactionSeverity } : {}),
            },
          ],
        }
      : {}),
    ...(draft.associatedText ? { note: [{ text: draft.associatedText }] } : {}),
    ...(endExt ? { extension: [endExt] } : {}),
  }

  // assertedDate is not in the fhir3 type definition but is a valid GP Connect STU3 field
  if (draft.assertedDate) {
    (resource as unknown as Record<string, unknown>)['assertedDate'] = draft.assertedDate
  }

  return resource
}

// Version 1.6.2 returns every ended allergy, drug or not, as a transfer-degraded
// drug allergy whose text keeps the original term and code.
// https://simplifier.net/guide/gp-connect-access-record-structured/Home/Design/Allergies-Guidance
function degradeResolved(resource: fhir3.AllergyIntolerance, draft: DraftAllergy): void {
  const original = [
    draft.causativeAgent ? `'${draft.causativeAgent}'` : '',
    draft.snomedCode ? `original code ${draft.snomedCode}` : '',
  ].filter(Boolean).join(' ')
  resource.code = {
    coding: [{ system: 'http://snomed.info/sct', code: '196461000000101', display: 'Transfer-degraded drug allergy' }],
    text: `Resolved${original ? ` ${original}` : ''}.`,
  }
}

export function generateAllergies(
  draft: DraftRecord,
  map: TempIdMap,
  patientRef: string,
): {
  activeEntries: fhir3.BundleEntry[]
  endedListEntry: fhir3.BundleEntry | null
  endedResources: fhir3.AllergyIntolerance[]
} {
  const activeEntries: fhir3.BundleEntry[] = []
  const resolvedResources: fhir3.AllergyIntolerance[] = []

  for (const allergy of excludeConfidential(draft.allergies)) {
    const resource = makeAllergyResource(allergy, map, patientRef)
    if (allergy.status === 'resolved') {
      if (draft.resolvedAllergyVersion === '1.6.2') degradeResolved(resource, allergy)
      resolvedResources.push(resource)
    } else {
      const { fullUrl } = map.entry(allergy._tempId)
      activeEntries.push({ fullUrl, resource })
    }
  }

  // A withheld ended allergy is warned about on this list, even if it is then empty
  const withheld = draft.allergies.some(a => a.status === 'resolved' && a.confidential)
  if (resolvedResources.length === 0 && !withheld) {
    return { activeEntries, endedListEntry: null, endedResources: resolvedResources }
  }

  const listId = crypto.randomUUID()
  const endedList: fhir3.List = {
    resourceType: 'List',
    id: listId,
    status: 'current',
    mode: 'snapshot',
    title: 'Ended allergies',
    code: {
      coding: [
        {
          system: 'http://snomed.info/sct',
          code: '1103671000000101',
          display: 'Ended allergies',
        },
      ],
    },
    subject: { reference: patientRef },
    ...(resolvedResources.length ? { contained: resolvedResources } : {}),
    ...listContent(resolvedResources.map(r => '#' + r.id), withheld),
  }

  const endedListEntry: fhir3.BundleEntry = {
    fullUrl: `urn:uuid:${listId}`,
    resource: endedList,
  }

  return { activeEntries, endedListEntry, endedResources: resolvedResources }
}
