import { describe, expect, it, vi } from 'vitest'
import { applyTransferDegrade, findSnomedCodings } from '../snomedDegrade'
import { degradeOriginsById, findDegradeOrigin } from '../degradeNote'
import { sct } from './fixtures'

// The degrade logic is pure; these browser-only modules are for the server calls.
vi.mock('../../lib/terminologyAuth', () => ({ terminologyHeaders: vi.fn() }))
vi.mock('../../lib/terminologyConfig', () => ({ terminologyServer: vi.fn() }))

const bundleOf = (...resources: object[]) =>
  ({ resourceType: 'Bundle', type: 'collection', entry: resources.map(resource => ({ resource })) }) as unknown as fhir3.Bundle

describe('applyTransferDegrade', () => {
  it('keeps the term as text and records the original code and term in the notes', () => {
    const condition = { resourceType: 'Condition', id: 'c1', note: [{ text: 'Existing' }], code: { coding: [sct('999', 'Odd disorder')] } }
    const bundle = bundleOf(condition)
    applyTransferDegrade(bundle, findSnomedCodings(bundle))
    expect(condition.code).toMatchObject({ text: 'Odd disorder', coding: [{ code: '196411000000103' }] })
    expect(condition.note).toEqual([{ text: 'Existing' }, { text: 'Transfer-degraded from SNOMED CT 999: Odd disorder' }])
    expect(findDegradeOrigin(degradeOriginsById(bundle).get('c1'), 'Odd disorder')?.originalCode).toBe('999')
  })
  it('leaves existing text alone and notes the coded term when it differs', () => {
    const obs = { resourceType: 'Observation', id: 'o1', comment: 'Seen', code: { text: 'Typed words', coding: [sct('999', 'Coded term')] } }
    const bundle = bundleOf(obs)
    applyTransferDegrade(bundle, findSnomedCodings(bundle))
    expect(obs.code.text).toBe('Typed words')
    expect(obs.comment).toBe('Seen\nTransfer-degraded from SNOMED CT 999: Typed words [coded term: Coded term]')
  })
  it('notes a medication code on the statement that uses it', () => {
    const medication = { resourceType: 'Medication', id: 'm1', code: { coding: [sct('999', 'Odd drug')] } }
    const statement: { resourceType: string; note?: unknown; [key: string]: unknown } = { resourceType: 'MedicationStatement', id: 's1', medicationReference: { reference: 'Medication/m1' } }
    const bundle = bundleOf(medication, statement)
    expect(applyTransferDegrade(bundle, findSnomedCodings(bundle)).degradedCount).toBe(1)
    expect(statement.note).toEqual([{ text: 'Transfer-degraded from SNOMED CT 999: Odd drug' }])
  })
  it('leaves a code unchanged when there is nowhere to keep the original', () => {
    const medication = { resourceType: 'Medication', id: 'm1', code: { coding: [sct('999', 'Odd drug')] } }
    const bundle = bundleOf(medication)
    expect(applyTransferDegrade(bundle, findSnomedCodings(bundle)).degradedCount).toBe(0)
    expect(medication.code.coding[0].code).toBe('999')
  })
})
