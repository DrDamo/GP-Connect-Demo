import type { GpConnectBundle } from '../fhir/types'
import { formatCodedDataValue } from '../fhir/utils'
import { markSource, tagsFor, type Mark } from './marks'

/** The markers of any item, found by id. */
function markOf(record: GpConnectBundle, id: string): Mark {
  const med = record.medications.find(m => m.id === id || m.medicationRequestIds.some(r => r.endsWith(id)))
  if (med) return { ids: [med.id, ...med.medicationRequestIds], codes: [med.snomedCode], notForPfs: med.notForPfs }
  const results = record.investigations.flatMap(i => i.results)
  const item = [
    record.problems, record.allergies, record.codedData, record.immunisations, record.investigations,
    results, record.referrals, record.diaryEntries, record.documents,
  ].flatMap(rows => rows as Array<{ id: string; notForPfs?: boolean; isTransferDegraded?: boolean; snomedCode?: string }>)
    .find(row => row.id === id)
  return { ids: [id], codes: [item?.snomedCode], notForPfs: item?.notForPfs, received: item?.isTransferDegraded }
}

/** A readable label for any item another item points at, with its markers. */
export function describe(record: GpConnectBundle, id: string, fallback?: string): string {
  const tags = tagsFor(markOf(record, id), markSource(record))
  return [label(record, id, fallback), ...tags.map(t => `[${t.label}]`)].join(' ')
}

function label(record: GpConnectBundle, id: string, fallback?: string): string {
  const med = record.medications.find(m => m.id === id || m.medicationRequestIds.some(r => r.endsWith(id)))
  if (med) return `Medication: ${med.drugName}`
  const problem = record.problems.find(p => p.id === id)
  if (problem) return `Problem: ${problem.problem}`
  const allergy = record.allergies.find(a => a.id === id)
  if (allergy) return `Allergy: ${allergy.causativeAgent}`
  const coded = record.codedData.find(c => c.id === id)
  if (coded) return [coded.description, formatCodedDataValue(coded), coded.comment].filter(Boolean).join(' · ')
  const immunisation = record.immunisations.find(i => i.id === id)
  if (immunisation) return `Immunisation: ${immunisation.vaccine}`
  for (const inv of record.investigations) {
    if (inv.id === id) return `Investigation: ${inv.name}`
    const result = inv.results.find(r => r.id === id)
    if (result) return [result.name, [result.value, result.unit].filter(Boolean).join(' '), result.comment].filter(Boolean).join(' · ')
  }
  const referral = record.referrals.find(r => r.id === id)
  if (referral) return `Referral: ${referral.recipient ?? referral.description ?? referral.reason ?? ''}`
  const diary = record.diaryEntries.find(d => d.id === id)
  if (diary) return `Diary entry: ${diary.description}`
  const document = record.documents.find(d => d.id === id)
  if (document) return `Document: ${document.description ?? document.type}`
  return fallback ?? 'Item not included in this record'
}
