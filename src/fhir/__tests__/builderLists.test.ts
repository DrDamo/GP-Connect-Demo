import { describe, expect, it } from 'vitest'
import { buildBundle } from '../../builder/generate'
import { createEmptyDraft } from '../../builder/hooks/draft/helpers'
import { extractAllergies } from '../allergies'
import { validateBundle } from '../validator'
import type { DraftRecord } from '../../builder/types'

type List = fhir3.List & { contained?: fhir3.AllergyIntolerance[] }

function draftWith(extra: Partial<DraftRecord>): DraftRecord {
  return {
    ...createEmptyDraft(),
    problems: [{ _tempId: 'p1', problem: 'Gout' }],
    consultations: [{
      _tempId: 'c1',
      topics: [{ _tempId: 't1', items: [], categories: [{
        _tempId: 'k1', title: 'Allergies', items: [],
        linkedRefs: [{ kind: 'allergy', tempId: 'a1' }, { kind: 'document', tempId: 'd1' }],
      }] }],
    }],
    ...extra,
  } as DraftRecord
}

const lists = (bundle: fhir3.Bundle) => bundle.entry!
  .map(e => e.resource as unknown as List & { resourceType: string })
  .filter(r => r.resourceType === 'List')
const coded = (bundle: fhir3.Bundle, code: string) => lists(bundle).find(l => l.code?.coding?.[0].code === code)
const warned = (list: List | undefined) => !!list?.extension?.some(e => e.valueCode === 'confidential-items')
const link = { linkedConsultationTempId: 'c1', linkedProblemTempIds: ['p1'] }

describe('ended allergies linked to a consultation and problem', () => {
  const bundle = buildBundle(draftWith({ allergies: [{ _tempId: 'a1', causativeAgent: 'Latex', status: 'resolved', ...link }] }))

  it('appear only as contained resources of the ended-allergy lists', () => {
    for (const code of [
      '1103671000000101',
      'consultations-allergies-that-have-been-ended-contained-in-consultations',
      'problems-allergies-that-have-been-ended-related-to-problems',
    ]) {
      const list = coded(bundle, code)!
      expect(list.title).toBeTruthy()
      expect(list.entry![0].item.reference).toBe(`#${list.contained![0].id}`)
    }
    expect(coded(bundle, 'consultations-allergies-contained-in-consultations')).toBeUndefined()
    expect(coded(bundle, 'problems-allergies-related-to-problems')).toBeUndefined()
  })
  it('are referenced nowhere else', () => {
    const { id } = coded(bundle, '1103671000000101')!.contained![0]
    expect(JSON.stringify(bundle)).not.toContain(`AllergyIntolerance/${id}`)
    expect(extractAllergies(bundle)).toHaveLength(1)
  })
})

describe('ended allergy format', () => {
  const ended = (resolvedAllergyVersion?: '1.5.0' | '1.6.2', allergy: object = {}) => coded(buildBundle(draftWith({
    resolvedAllergyVersion,
    allergies: [{ _tempId: 'a1', causativeAgent: 'Allergy to apixaban', snomedCode: '294505008', category: 'environment', status: 'resolved', ...allergy }],
  })), '1103671000000101')!.contained![0].code

  it('keeps the original coding for 1.5.0, the default', () => {
    for (const code of [ended(), ended('1.5.0')]) expect(code!.coding![0].code).toBe('294505008')
  })
  it('degrades to a drug allergy with the original term and code for 1.6.2', () => {
    expect(ended('1.6.2')).toEqual({
      coding: [{ system: 'http://snomed.info/sct', code: '196461000000101', display: 'Transfer-degraded drug allergy' }],
      text: "Resolved 'Allergy to apixaban' original code 294505008.",
    })
    expect(ended('1.6.2', { snomedCode: undefined })!.text).toBe("Resolved 'Allergy to apixaban'.")
  })
})

describe('confidential items', () => {
  const bundle = buildBundle(draftWith({
    allergies: [{ _tempId: 'a1', causativeAgent: 'Latex', status: 'resolved', confidential: true, ...link }],
    documents: [{ _tempId: 'd1', type: 'Letter', confidential: true, ...link }],
  }))

  it('are warned about on secondary lists, which then have no entries', () => {
    for (const code of [
      'consultations-documents-contained-in-consultations',
      'problems-documents-related-to-problems',
      'consultations-allergies-that-have-been-ended-contained-in-consultations',
      '1103671000000101',
    ]) {
      const list = coded(bundle, code)
      expect(warned(list)).toBe(true)
      expect(list!.entry).toBeUndefined()
      expect(list!.emptyReason).toBeDefined()
      expect(list!.note![0].text).toContain('confidentiality')
    }
    expect(warned(coded(bundle, '886921000000105'))).toBe(false)
  })
  it('leave no dangling reference and no warning on consultation structure lists', () => {
    expect(validateBundle(bundle).issues.filter(i => /resolve|dangling/i.test(i.message))).toEqual([])
    expect(lists(bundle).filter(l => /^(325851000000107|25851000000105|24781000000107)$/.test(l.code!.coding![0].code!)).some(warned)).toBe(false)
  })
})
