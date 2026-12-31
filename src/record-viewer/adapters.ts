// Pure mappings from the app's parsed record to what @clinical-cui/react expects.
import type { GpConnectBundle, GpConnectMedication } from '../fhir/types'
import { markSource, tagsFor } from './marks'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** A full date the extractors formatted ("13 Oct 1986", "01 Sept 2024") back to ISO.
 * Anything less precise returns null, so no day is ever invented. */
export function toIsoDate(text: string | undefined): string | null {
  const m = /^(\d{1,2}) ([A-Za-z]{3,}) (\d{4})$/.exec(text ?? '')
  if (!m) return null
  const month = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1
  if (!month) return null
  return `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`
}

/** Sort key only (never displayed): also orders "Apr 1985" and "1989". */
export function dateSortKey(text: string | undefined): string | null {
  const full = toIsoDate(text)
  if (full) return full
  if (/^\d{4}$/.test(text ?? '')) return `${text}-01-01`
  return toIsoDate(`01 ${text}`)
}

export const capitalise = (s: string | undefined): string | undefined =>
  s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ') : undefined

export type PrescriptionGroup = 'acute' | 'repeat' | 'repeat-dispensing' | 'elsewhere' | 'other' | 'past'

/** Same grouping as the Clinical View's medication tabs. */
export function prescriptionGroup(med: GpConnectMedication): PrescriptionGroup {
  if (!med.isCurrent) return 'past'
  if (med.prescribingAgency && med.prescribingAgency !== 'prescribed-at-gp-practice') return 'elsewhere'
  const type = med.prescriptionType?.toLowerCase() ?? ''
  if (type.includes('elsewhere')) return 'elsewhere'
  if (type.includes('dispensing')) return 'repeat-dispensing'
  if (type === 'repeat') return 'repeat'
  if (type === 'acute') return 'acute'
  return 'other'
}

const ALLERGY_LIST_CODE = '886921000000105'
const NO_KNOWN_ALLERGY_CODES = new Set(['716186003', '409137002', '429625007'])

/**
 * The banner's allergy state. Absence is never reported as "no known allergies":
 * that needs a recorded "no known allergy" entry.
 */
export function bannerAllergies(record: GpConnectBundle) {
  const active = record.allergies.filter(a => a.status === 'active')
  const none = (a: (typeof active)[number]) => NO_KNOWN_ALLERGY_CODES.has(a.snomedCode ?? '')
  const real = active.filter(a => !none(a))
  if (real.length) {
    return {
      status: 'known' as const,
      items: real.map(a => ({
        name: a.causativeAgent,
        reaction: a.reaction,
        lastUpdated: toIsoDate(a.dateRecorded),
        note: tagsFor({ ids: [a.id], notForPfs: a.notForPfs, received: a.isTransferDegraded }, markSource(record))
          .map(t => t.label).join(', ') || undefined,
      })),
    }
  }
  if (active.length) return { status: 'none-known' as const }
  const list = record.lists.find(l => l.listCode === ALLERGY_LIST_CODE)
  if (!list || list.warningCode === 'confidential-items') return { status: 'unavailable' as const }
  return { status: 'not-recorded' as const }
}

export interface TrendReading { name: string; value?: string; unit?: string; date?: string; flags?: string[] }
export interface Trend { id: string; name: string; unit?: string; points: Array<{ time: string; value: number; display: string }>; flags: string[] }

/** Numeric readings with the same name and unit on at least two dates. Values such
 * as "<5" are left out rather than plotted as if they were exact. */
export function trends(readings: TrendReading[]): Trend[] {
  const groups = new Map<string, Trend>()
  for (const r of readings) {
    const time = toIsoDate(r.date)
    if (!time || !r.value || !/^-?\d+(\.\d+)?$/.test(r.value.trim())) continue
    const id = `${r.name.toLowerCase()}|${r.unit ?? ''}`
    const trend = groups.get(id) ?? { id, name: r.name, unit: r.unit, points: [], flags: [] }
    // `display` keeps the recorded text: LineChart otherwise rounds to one decimal place.
    trend.points.push({ time, value: Number(r.value), display: r.value.trim() })
    trend.flags = [...new Set([...trend.flags, ...(r.flags ?? [])])]
    groups.set(id, trend)
  }
  return [...groups.values()]
    .filter(t => new Set(t.points.map(p => p.time)).size > 1)
    .map(t => ({ ...t, points: [...t.points].sort((a, b) => a.time.localeCompare(b.time)) }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
