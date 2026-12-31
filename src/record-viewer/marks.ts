// Markers for what the app's load processing found: NOPAT labels, transfer
// degrades and terminology status. Read from the same record the Clinical View uses.
import { createContext } from 'react'
import { degradeOriginsById, type DegradeOrigin } from '../fhir/degradeNote'
import type { GpConnectBundle, SnomedStatusMap } from '../fhir/types'
import { DEGRADED_TEXT_PATTERN } from '../components/clinical/degradedText'

export interface Mark {
  /** Every resource id whose degrade notes belong to this entry. */
  ids?: Array<string | undefined>
  /** SNOMED CT / dm+d codes to look up in the status check. */
  codes?: Array<string | undefined>
  notForPfs?: boolean
  /** Arrived already transfer-degraded. */
  received?: boolean
  /** Records saved by earlier versions carry the degrade in the term itself. */
  text?: string
}

export interface MarkSource {
  origins: Map<string, DegradeOrigin[]>
  status?: SnomedStatusMap
}

export type Tone = 'restricted' | 'warning' | 'danger' | 'neutral'
export interface Tag { label: string; tone: Tone; title: string }

export function originsOf(mark: Mark, source: MarkSource): DegradeOrigin[] {
  const found = (mark.ids ?? []).flatMap(id => (id ? source.origins.get(id.split('/').pop()!) ?? [] : []))
  const legacy = mark.text?.match(DEGRADED_TEXT_PATTERN)
  if (legacy) found.push({ originalCode: legacy[2], originalTerm: legacy[1] })
  return [...new Map(found.map(o => [`${o.originalCode}|${o.originalTerm ?? ''}`, o])).values()]
}

export function tagsFor(mark: Mark, source: MarkSource): Tag[] {
  const tags: Tag[] = []
  if (mark.notForPfs) tags.push({ label: 'Not for PFS', tone: 'restricted', title: 'Tagged with a NOPAT security label: withheld from patient-facing services' })
  const origins = originsOf(mark, source)
  if (origins.length) {
    tags.push({ label: 'Degrade', tone: 'warning', title: `Transfer-degraded from SNOMED CT ${origins.map(o => o.originalCode).join(', ')}` })
  } else if (mark.received) {
    tags.push({ label: 'Degrade', tone: 'warning', title: 'Arrived transfer-degraded: the original term is held as text' })
  }
  const statuses = (mark.codes ?? []).map(c => (c ? source.status?.[c] : undefined))
  if (statuses.some(s => s?.notDmd)) tags.push({ label: 'Not dm+d', tone: 'danger', title: 'Not a dm+d VMP or AMP code' })
  else if (statuses.some(s => s?.inactive && s.withdrawn)) tags.push({ label: 'Withdrawn', tone: 'danger', title: 'Discontinued prescribing or availability status' })
  else if (statuses.some(s => s?.inactive)) tags.push({ label: 'Inactive', tone: 'neutral', title: 'Marked inactive on the terminology server' })
  return tags
}

const cache = new WeakMap<GpConnectBundle, MarkSource>()

export function markSource(record: GpConnectBundle): MarkSource {
  let source = cache.get(record)
  if (!source) {
    source = { origins: degradeOriginsById(record.fhir), status: record.snomedStatus }
    cache.set(record, source)
  }
  return source
}

export const MarkContext = createContext<MarkSource>({ origins: new Map() })
