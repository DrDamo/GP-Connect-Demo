import { describe, expect, it } from 'vitest'
import { buildBundle } from '../../builder/generate'
import { createEmptyDraft, migrateReferral } from '../../builder/hooks/draft/helpers'
import type { DraftRecord, DraftReferral } from '../../builder/types'
import { extractReferrals } from '../referrals'

function draftWith(referral: Partial<DraftReferral>, extra: (d: DraftRecord) => void = () => {}): DraftRecord {
  const draft = createEmptyDraft()
  draft.organisation = { _tempId: 'org-1', name: 'Practice' }
  draft.organisations = [{ _tempId: 'org-2', name: 'Cardiology Dept' }]
  draft.practitioners = [{ _tempId: 'gp', givenName: 'Ann', familyName: 'Smith' }]
  extra(draft)
  draft.referrals = [{ _tempId: 'r1', ...referral }]
  return draft
}

function referralsOf(bundle: fhir3.Bundle): fhir3.ReferralRequest[] {
  return bundle.entry!
    .map(e => e.resource as unknown as fhir3.ReferralRequest)
    .filter(r => r.resourceType === 'ReferralRequest')
}
const referralOf = (bundle: fhir3.Bundle) => referralsOf(bundle)[0]
const refList = (refs: fhir3.Reference | fhir3.Reference[] | undefined) =>
  (Array.isArray(refs) ? refs : refs ? [refs] : []).map(r => r.reference)

const refId = (ref: string | undefined) => ref?.split('/')[1]

describe('generateReferrals', () => {
  it('writes the fixed status and intent, profile and an identifier', () => {
    const r = referralOf(buildBundle(draftWith({})))
    expect(r.status).toBe('unknown')
    expect(r.intent).toBe('order')
    expect(r.meta?.profile).toEqual(['https://fhir.nhs.uk/STU3/StructureDefinition/CareConnect-GPC-ReferralRequest-1'])
    expect(r.identifier).toEqual([{ system: 'https://fhir.nhs.uk/Id/cross-care-setting-identifier', value: r.id }])
  })

  it('writes every entered field', () => {
    const bundle = buildBundle(draftWith({
      date: '2026-11-01',
      method: '6',
      priority: 'urgent',
      typeTerm: 'Patient referral', typeCode: '3457005',
      specialtyTerm: 'Cardiology', specialtyCode: '394579002',
      servicesRequested: [{ term: 'Echocardiography', code: '40701008' }, { term: '' }],
      reasons: [{ term: 'Chest pain', code: '29857009' }, { term: 'Palpitations' }],
      occurrenceStart: '2026-11-10', occurrenceEnd: '2026-12-10',
      requesterTempId: 'gp', onBehalfOfOrgTempId: 'org-1',
      recipientTempIds: ['org-2'], recipientName: 'Dr Jones',
      description: 'Please assess',
      associatedText: 'Patient anxious', noteAuthorTempId: 'gp', noteDate: '2026-11-02',
      groupIdentifierValue: 'G1', groupIdentifierSystem: 'https://example.org/groups', groupIdentifierAssignerTempId: 'org-1',
      supportingInfoTempIds: ['doc1'],
      linkedProblemTempIds: ['p1'],
      linkedConsultationTempId: 'c1',
    }, d => {
      d.documents = [{ _tempId: 'doc1', description: 'Letter', indexedDate: '2026-11-01' }]
      d.problems = [{ _tempId: 'p1', problem: 'Chest pain' }]
      d.consultations = [{ _tempId: 'c1', topics: [] }]
    }))
    const r = referralOf(bundle)
    expect(r.extension).toEqual([{
      url: 'https://fhir.nhs.uk/STU3/StructureDefinition/Extension-GPConnect-ReferralRequestMethod-1',
      valueCodeableConcept: { coding: [{ system: 'https://fhir.hl7.org.uk/STU3/CodeSystem/CareConnect-ReferralRequestMethod-1', code: '6', display: 'NHS E-Referral Service' }] },
    }])
    expect(r.priority).toBe('urgent')
    expect(r.authoredOn).toBe('2026-11-01')
    expect(r.type?.coding?.[0].code).toBe('3457005')
    expect(r.specialty?.coding?.[0].code).toBe('394579002')
    expect(r.serviceRequested).toHaveLength(1)
    expect(r.reasonCode).toEqual([
      { coding: [{ system: 'http://snomed.info/sct', code: '29857009', display: 'Chest pain', userSelected: true }] },
      { text: 'Palpitations' },
    ])
    expect(r.occurrencePeriod).toEqual({ start: '2026-11-10', end: '2026-12-10' })
    expect(r.requester?.agent.reference).toMatch(/^Practitioner\//)
    expect(r.requester?.onBehalfOf?.reference).toMatch(/^Organization\//)
    expect(r.recipient).toEqual([{ reference: expect.stringMatching(/^Organization\//) }, { display: 'Dr Jones' }])
    expect(r.description).toBe('Please assess')
    expect(r.note).toEqual([{ authorReference: { reference: expect.stringMatching(/^Practitioner\//) }, time: '2026-11-02', text: 'Patient anxious' }])
    expect(r.groupIdentifier).toEqual({ system: 'https://example.org/groups', value: 'G1', assigner: { reference: expect.stringMatching(/^Organization\//) } })
    expect(refList(r.supportingInfo)[0]).toMatch(/^DocumentReference\//)
    expect(refList(r.reasonReference)[0]).toMatch(/^Condition\//)
    expect((r as unknown as { context?: fhir3.Reference }).context?.reference).toMatch(/^Encounter\//)

    // The viewer reads it back
    const [view] = extractReferrals(bundle)
    expect(view.recipient).toBe('Cardiology Dept')
    expect(view.reason).toBe('Chest pain')
    expect(view.supportingDocs).toHaveLength(1)
  })

  it('drops onBehalfOf unless the requester is a practitioner', () => {
    const r = referralOf(buildBundle(draftWith({ requesterTempId: 'org-2', onBehalfOfOrgTempId: 'org-1' })))
    expect(r.requester?.agent.reference).toMatch(/^Organization\//)
    expect(r.requester?.onBehalfOf).toBeUndefined()
  })

  it('references other referrals and diary entries, but not itself or confidential ones', () => {
    const draft = draftWith({}, d => { d.diaryEntries = [{ _tempId: 'de1', description: 'Review' }] })
    draft.referrals = [
      { _tempId: 'r1', basedOnTempIds: ['r1', 'r2', 'de1', 'r3'], replacesTempIds: ['r2', 'r3'] },
      { _tempId: 'r2' },
      { _tempId: 'r3', confidential: true },
    ]
    const bundle = buildBundle(draft)
    const all = referralsOf(bundle)
    expect(all).toHaveLength(2)
    const r1 = all.find(r => r.basedOn)!
    const r2 = all.find(r => r !== r1)!
    expect(refList(r1.basedOn)).toEqual([`ReferralRequest/${r2.id}`, expect.stringMatching(/^ProcedureRequest\//)])
    expect(refList(r1.replaces).map(refId)).toEqual([r2.id])
  })
})

describe('migrateReferral', () => {
  it('turns a free-text reason into a reason term and drops stat, status and intent', () => {
    const legacy = { _tempId: 'r1', reason: 'Chest pain', priority: 'stat', status: 'active', intent: 'plan' }
    expect(migrateReferral(legacy)).toEqual({ _tempId: 'r1', reasons: [{ term: 'Chest pain' }] })
  })
  it('keeps a valid priority', () => {
    expect(migrateReferral({ _tempId: 'r1', priority: 'asap' })).toEqual({ _tempId: 'r1', priority: 'asap' })
  })
})
