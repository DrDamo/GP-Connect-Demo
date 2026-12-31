import { describe, expect, it } from 'vitest'
import type { GpConnectBundle } from '../fhir/types'
import { bannerAllergies, dateSortKey, toIsoDate, trends } from './adapters'

const record = (allergies: object[], lists: object[] = []) => ({ allergies, lists }) as unknown as GpConnectBundle
const list = { listCode: '886921000000105' }

describe('dates', () => {
  it('reads the extractor formats, including en-GB "Sept"', () => {
    expect(toIsoDate('13 Oct 1986')).toBe('1986-10-13')
    expect(toIsoDate('01 Sept 2024')).toBe('2024-09-01')
  })
  it('never invents a day for a partial date', () => {
    expect(toIsoDate('Apr 1985')).toBeNull()
    expect(toIsoDate('1989')).toBeNull()
    expect(dateSortKey('Apr 1985')).toBe('1985-04-01')
  })
})

describe('bannerAllergies', () => {
  it('names active allergies', () => {
    const r = bannerAllergies(record([{ status: 'active', causativeAgent: 'Latex' }]))
    expect(r.status).toBe('known')
  })
  it('says none known only when that is recorded', () => {
    expect(bannerAllergies(record([{ status: 'active', snomedCode: '716186003' }], [list])).status).toBe('none-known')
  })
  it('does not turn an empty or ended-only list into "no known allergies"', () => {
    expect(bannerAllergies(record([], [list])).status).toBe('not-recorded')
    expect(bannerAllergies(record([{ status: 'resolved' }], [list])).status).toBe('not-recorded')
  })
  it('is unavailable when the list is absent or items are withheld', () => {
    expect(bannerAllergies(record([])).status).toBe('unavailable')
    expect(bannerAllergies(record([], [{ ...list, warningCode: 'confidential-items' }])).status).toBe('unavailable')
  })
})

describe('trends', () => {
  it('labels each point with the value as recorded, not rounded', () => {
    const [t] = trends([
      { name: 'Basophils', value: '0.02', date: '01 Jan 2023' },
      { name: 'Basophils', value: '1.25', date: '01 Jan 2024' },
    ])
    expect(t.points.map(p => p.display)).toEqual(['0.02', '1.25'])
  })
  it('plots only exact numbers on two or more dates', () => {
    const r = trends([
      { name: 'Weight', value: '80', unit: 'kg', date: '01 Jan 2024' },
      { name: 'Weight', value: '82', unit: 'kg', date: '01 Jan 2023' },
      { name: 'CRP', value: '<5', date: '01 Jan 2024' },
      { name: 'CRP', value: '7', date: '02 Jan 2024' },
    ])
    expect(r).toHaveLength(1)
    expect(r[0].points.map(p => p.value)).toEqual([82, 80])
  })
})
