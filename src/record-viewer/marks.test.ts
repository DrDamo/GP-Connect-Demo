import { describe, expect, it } from 'vitest'
import { formatDegradeNote } from '../fhir/degradeNote'
import { markSource, tagsFor } from './marks'
import type { GpConnectBundle } from '../fhir/types'

const record = {
  fhir: { resourceType: 'Bundle', type: 'collection', entry: [{ resource: { resourceType: 'MedicationRequest', id: 'plan1', note: [{ text: formatDegradeNote('123', 'Old drug', undefined) }] } }] },
  snomedStatus: { '9': { inactive: true }, '8': { notDmd: true, inactive: true } },
} as unknown as GpConnectBundle
const labels = (mark: Parameters<typeof tagsFor>[0]) => tagsFor(mark, markSource(record)).map(t => t.label)

describe('markers', () => {
  it('marks a NOPAT entry Not for PFS', () => {
    expect(labels({ notForPfs: true })).toEqual(['Not for PFS'])
  })
  it('finds a degrade note on a linked request, given as a reference', () => {
    expect(labels({ ids: ['statement1', 'MedicationRequest/plan1'] })).toEqual(['Degrade'])
  })
  it('marks entries that arrived degraded, and legacy term suffixes', () => {
    expect(labels({ received: true })).toEqual(['Degrade'])
    expect(labels({ text: 'Asthma (degraded from SNOMED CT 55)' })).toEqual(['Degrade'])
  })
  it('shows terminology status, with not dm+d taking precedence', () => {
    expect(labels({ codes: ['9'] })).toEqual(['Inactive'])
    expect(labels({ codes: ['8'] })).toEqual(['Not dm+d'])
    expect(labels({ codes: ['unchecked'] })).toEqual([])
  })
})
