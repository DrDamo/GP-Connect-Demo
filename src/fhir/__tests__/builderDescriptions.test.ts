import { describe, expect, it } from 'vitest'
import { applyDescriptionIds, termKey } from '../../builder/generate/descriptions'
import { snomedConcept } from '../../builder/generate/concept'
import { buildBundle } from '../../builder/generate'
import { createEmptyDraft } from '../../builder/hooks/draft/helpers'
import { chooseTerm } from '../../builder/terms/chooseTerm'
import { extractOriginalTermText } from '../utils'

const MI = '22298006'
const refs = {
  [termKey(MI, 'Heart attack')]: { descriptionId: '37443015', preferredTerm: 'Myocardial infarction' },
  [termKey(MI, 'Myocardial infarction')]: { descriptionId: '37436014', preferredTerm: 'Myocardial infarction' },
}
const coded = (term: string, terms = refs) => {
  const code = snomedConcept(MI, term)!
  applyDescriptionIds({ resourceType: 'Bundle', type: 'collection', entry: [{ resource: { resourceType: 'Condition', code } as never }] }, terms)
  return code
}

describe('applyDescriptionIds', () => {
  it('writes the guidance synonym example', () => {
    const code = coded('Heart attack')
    expect(code.coding![0]).toMatchObject({
      display: 'Myocardial infarction', userSelected: true,
      extension: [{ extension: [
        { url: 'descriptionId', valueId: '37443015' },
        { url: 'descriptionDisplay', valueString: 'Heart attack' },
      ] }],
    })
    expect(extractOriginalTermText(code)).toBe('Heart attack')
  })
  it('writes the extension first in the coding', () => {
    expect(Object.keys(coded('Heart attack').coding![0])).toEqual(['extension', 'system', 'code', 'display', 'userSelected'])
  })
  it('sends only the description ID for the preferred term', () => {
    expect(coded('Myocardial infarction').coding![0].extension).toEqual([expect.objectContaining({
      extension: [{ url: 'descriptionId', valueId: '37436014' }],
    })])
  })
  it('sends a picked synonym as text where its description ID is unknown', () => {
    const code = coded('Heart attack', { [termKey(MI, 'Heart attack')]: { preferredTerm: 'Myocardial infarction' } } as never)
    expect(code).toEqual({ text: 'Heart attack', coding: [{ system: 'http://snomed.info/sct', code: MI, display: 'Myocardial infarction', userSelected: true }] })
  })
  it('leaves a coding alone without description data for that term', () => {
    expect(coded('Heart attack', {})).toEqual(snomedConcept(MI, 'Heart attack'))
  })
  it('applies the draft terms when building a record', () => {
    const draft = createEmptyDraft()
    draft.problems = [{ _tempId: 'p1', problem: 'Heart attack', snomedCode: MI }]
    draft.snomedTerms = refs
    const condition = buildBundle(draft).entry!.map(e => e.resource).find(r => (r as { resourceType?: string }).resourceType === 'Condition') as fhir3.Condition
    expect(condition.code!.coding![0].extension).toHaveLength(1)
  })
})

describe('Documents', () => {
  it('has no primary list, which GP Connect does not define', () => {
    const draft = createEmptyDraft()
    draft.documents = [{ _tempId: 'd1', type: 'Letter' }]
    const codes = buildBundle(draft).entry!
      .map(e => e.resource as unknown as { resourceType: string; code?: fhir3.CodeableConcept })
      .filter(r => r.resourceType === 'List')
      .map(r => r.code!.coding![0].code)
    expect(codes).toContain('933361000000108')
    expect(codes).not.toContain('823701000000100')
  })
})

describe('lists', () => {
  const listsOf = (draft: ReturnType<typeof createEmptyDraft>) => buildBundle(draft).entry!
    .map(e => e.resource as unknown as { resourceType: string; title?: string; code?: fhir3.CodeableConcept })
    .filter(r => r.resourceType === 'List')
    .map(r => ({ title: r.title, code: r.code!.coding![0].code, display: r.code!.coding![0].display }))

  it('names linked referrals as the guidance does', () => {
    const draft = createEmptyDraft()
    draft.problems = [{ _tempId: 'p1', problem: 'Gout' }]
    draft.consultations = [{ _tempId: 'c1', topics: [] }]
    draft.referrals = [{ _tempId: 'r1', linkedProblemTempIds: ['p1'], linkedConsultationTempId: 'c1' }]
    const lists = listsOf(draft)
    for (const [code, title] of [
      ['consultations-outbound-referrals-in-consultations', 'Consultations - outbound referrals in consultations'],
      ['problems-outbound-referrals-related-to-problems', 'Problems - outbound referrals related to problems'],
    ]) expect(lists).toContainEqual({ code, title, display: title })
  })
  it('titles every primary list', () => {
    expect(listsOf(createEmptyDraft())).toContainEqual({ code: '826501000000100', display: 'Miscellaneous record', title: 'Uncategorised data' })
    expect(listsOf(createEmptyDraft()).every(l => l.title)).toBe(true)
  })
})

describe('chooseTerm', () => {
  const terms = { available: true, preferred: { descriptionId: '1', term: 'Myocardial infarction' }, terms: [
    { descriptionId: '1', term: 'Myocardial infarction' }, { descriptionId: '2', term: 'Heart attack' }] }
  it('takes a synonym typed exactly, otherwise the preferred term', () => {
    expect(chooseTerm(terms, 'heart attack', 'Myocardial infarction')!.descriptionId).toBe('2')
    expect(chooseTerm(terms, 'heart', 'Something else')!.descriptionId).toBe('1')
  })
})
