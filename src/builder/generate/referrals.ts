import type { DraftCodedTerm, DraftRecord } from '../types'
import type { TempIdMap } from '../idMap'
import { findRef, type RefKind } from '../recordRefs'
import { excludeConfidential, nopatMeta } from './security'
import { snomedConcept } from './concept'
import {
  CROSS_CARE_SETTING_IDENTIFIER,
  REFERRAL_INTENT,
  REFERRAL_METHODS,
  REFERRAL_METHOD_SYSTEM,
  REFERRAL_METHOD_URL,
  REFERRAL_PRIORITIES,
  REFERRAL_PROFILE,
  REFERRAL_STATUS,
} from './referralCodes'

// CareConnect-GPC-ReferralRequest-1
export function generateReferrals(
  draft: DraftRecord,
  map: TempIdMap,
  patientRef: string,
): fhir3.BundleEntry[] {
  /** References to the chosen records that are still there and not withheld as confidential */
  const refs = (tempIds: string[] | undefined, kinds: RefKind[]): fhir3.Reference[] =>
    (tempIds ?? []).flatMap(t => {
      const o = findRef(draft, t, kinds)
      return o && !o.confidential ? [{ reference: map.ref(o.tempId, o.kind) }] : []
    })
  const concepts = (terms: DraftCodedTerm[] | undefined) =>
    (terms ?? []).flatMap(t => {
      const c = snomedConcept(t.code, t.term?.trim() || undefined)
      return c ? [c] : []
    })

  return excludeConfidential(draft.referrals).map(ref => {
    const { id, fullUrl } = map.entry(ref._tempId)
    const security = nopatMeta(ref.notForPfs).meta?.security

    const method = REFERRAL_METHODS.find(m => m.value === ref.method)
    const priority = REFERRAL_PRIORITIES.find(p => p.value === ref.priority)?.value
    const type = snomedConcept(ref.typeCode, ref.typeTerm)
    const specialty = snomedConcept(ref.specialtyCode, ref.specialtyTerm)
    const serviceRequested = concepts(ref.servicesRequested)
    const reasonCode = concepts(ref.reasons)

    const basedOn = refs(ref.basedOnTempIds, ['ReferralRequest', 'ProcedureRequest'])
      .filter(r => r.reference !== map.ref(ref._tempId, 'ReferralRequest'))
    const replaces = refs(ref.replacesTempIds, ['ReferralRequest'])
      .filter(r => r.reference !== map.ref(ref._tempId, 'ReferralRequest'))
    const recipient: fhir3.Reference[] = [
      ...refs(ref.recipientTempIds, ['Practitioner', 'Organization']),
      ...(ref.recipientName?.trim() ? [{ display: ref.recipientName.trim() }] : []),
    ]
    const reasonReference = (ref.linkedProblemTempIds ?? [])
      .filter(p => draft.problems.some(x => x._tempId === p && !x.confidential))
      .map(p => ({ reference: map.ref(p, 'Condition') }))
    const supportingInfo = refs(ref.supportingInfoTempIds, ['DocumentReference', 'DiagnosticReport', 'Observation'])
    const consultation = draft.consultations.find(c => c._tempId === ref.linkedConsultationTempId && !c.confidential)

    const agent = findRef(draft, ref.requesterTempId, ['Practitioner', 'Organization', 'Patient'])
    // onBehalfOf is only allowed when the agent is a practitioner or a device (STU3 rfr-1)
    const onBehalfOf = agent?.kind === 'Practitioner'
      ? findRef(draft, ref.onBehalfOfOrgTempId, ['Organization'])
      : undefined

    const groupValue = ref.groupIdentifierValue?.trim()
    const groupAssigner = findRef(draft, ref.groupIdentifierAssignerTempId, ['Organization'])
    const noteAuthor = findRef(draft, ref.noteAuthorTempId, ['Practitioner'])
    const hasPeriod = ref.occurrenceStart || ref.occurrenceEnd

    const resource: fhir3.ReferralRequest = {
      resourceType: 'ReferralRequest',
      id,
      meta: { profile: [REFERRAL_PROFILE], ...(security ? { security } : {}) },
      ...(method
        ? {
            extension: [{
              url: REFERRAL_METHOD_URL,
              valueCodeableConcept: { coding: [{ system: REFERRAL_METHOD_SYSTEM, code: method.value, display: method.label }] },
            }],
          }
        : {}),
      identifier: [{ system: CROSS_CARE_SETTING_IDENTIFIER, value: id }],
      ...(basedOn.length ? { basedOn } : {}),
      ...(replaces.length ? { replaces } : {}),
      ...(groupValue
        ? {
            groupIdentifier: {
              ...(ref.groupIdentifierSystem?.trim() ? { system: ref.groupIdentifierSystem.trim() } : {}),
              value: groupValue,
              ...(groupAssigner ? { assigner: { reference: map.ref(groupAssigner.tempId, 'Organization') } } : {}),
            },
          }
        : {}),
      status: REFERRAL_STATUS,
      intent: REFERRAL_INTENT,
      ...(type ? { type } : {}),
      ...(priority ? { priority } : {}),
      ...(serviceRequested.length ? { serviceRequested } : {}),
      subject: { reference: patientRef },
      ...(specialty ? { specialty } : {}),
      ...(consultation ? { context: { reference: map.ref(consultation._tempId, 'Encounter') } } : {}),
      ...(hasPeriod
        ? {
            occurrencePeriod: {
              ...(ref.occurrenceStart ? { start: ref.occurrenceStart } : {}),
              ...(ref.occurrenceEnd ? { end: ref.occurrenceEnd } : {}),
            },
          }
        : ref.occurrenceDate
          ? { occurrenceDateTime: ref.occurrenceDate }
          : {}),
      ...(ref.date ? { authoredOn: ref.date } : {}),
      ...(agent
        ? {
            requester: {
              agent: { reference: map.ref(agent.tempId, agent.kind) },
              ...(onBehalfOf ? { onBehalfOf: { reference: map.ref(onBehalfOf.tempId, 'Organization') } } : {}),
            },
          }
        : {}),
      ...(recipient.length ? { recipient } : {}),
      ...(reasonCode.length ? { reasonCode } : {}),
      ...(reasonReference.length ? { reasonReference } : {}),
      ...(ref.description ? { description: ref.description } : {}),
      ...(supportingInfo.length ? { supportingInfo } : {}),
      ...(ref.associatedText
        ? {
            note: [{
              ...(noteAuthor ? { authorReference: { reference: map.ref(noteAuthor.tempId, 'Practitioner') } } : {}),
              ...(ref.noteDate ? { time: ref.noteDate } : {}),
              text: ref.associatedText,
            }],
          }
        : {}),
    }

    return { fullUrl, resource }
  })
}
