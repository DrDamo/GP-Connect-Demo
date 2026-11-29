import type { DraftRecord } from '../types'
import type { TempIdMap } from '../idMap'

// Codes, displays and titles for both tables below are from
// https://simplifier.net/guide/gp-connect-access-record-structured/Home/Build/Using-lists-to-return-data
// `title` is given only where it differs from the display.
const LIST_CODES: Record<string, { code: string; display: string; title?: string }> = {
  medications:    { code: '933361000000108', display: 'Medications and medical devices' },
  allergies:      { code: '886921000000105', display: 'Allergies and adverse reactions' },
  problems:       { code: '717711000000103', display: 'Problems' },
  consultations:  { code: '1149501000000101', display: 'List of consultations' },
  immunisations:  { code: '1102181000000102', display: 'Immunisations' },
  investigations: { code: '887191000000108', display: 'Investigations and results' },
  referrals:      { code: '792931000000107', display: 'Outbound referral' },
  diaryEntries:   { code: '714311000000108', display: 'Patient recall administration' },
  codedData:      { code: '826501000000100', display: 'Miscellaneous record', title: 'Uncategorised data' },
}

const EMPTY_REASON_SYSTEM = 'https://fhir.nhs.uk/STU3/CodeSystem/CareConnect-ListEmptyReasonCode-1'
const LIST_PROFILE = 'https://fhir.nhs.uk/STU3/StructureDefinition/CareConnect-GPC-List-1'
const SECONDARY_LIST_SYSTEM = 'https://fhir.hl7.org.uk/STU3/CodeSystem/GPConnect-SecondaryListValues-1'
const ACTUAL_PROBLEM_EXT = 'https://fhir.nhs.uk/STU3/StructureDefinition/Extension-CareConnect-GPC-ActualProblem-1'
const WARNING_CODE_EXT = 'https://fhir.nhs.uk/STU3/StructureDefinition/Extension-CareConnect-GPC-ListWarningCode-1'

// https://simplifier.net/guide/gp-connect-access-record-structured/.../Warning-codes — the
// associated text MUST also be added to List.note whenever this code is used.
const CONFIDENTIAL_ITEMS_WARNING = {
  code: 'confidential-items',
  note: 'Items excluded due to confidentiality and/or patient preferences.',
}

export interface DomainEntries {
  medicationStatementRefs: string[]
  activeAllergyRefs: string[]
  problemRefs: string[]
  encounterRefs: string[]
  immunisationRefs: string[]
  diagnosticReportRefs: string[]
  referralRefs: string[]
  diaryEntryRefs: string[]
  codedDataRefs: string[]
}

/** A List's entries (or why it has none) and, where items were withheld, the
 *  confidential-items warning with its mandatory note. */
export function listContent(refs: string[], hasConfidentialExclusions: boolean): Partial<fhir3.List> {
  return {
    ...(refs.length > 0
      ? { entry: refs.map(ref => ({ item: { reference: ref } })) }
      : {
          emptyReason: {
            coding: [{ system: EMPTY_REASON_SYSTEM, code: 'no-content-recorded', display: 'No content recorded' }],
          },
        }),
    ...(hasConfidentialExclusions
      ? {
          extension: [{ url: WARNING_CODE_EXT, valueCode: CONFIDENTIAL_ITEMS_WARNING.code }],
          note: [{ text: CONFIDENTIAL_ITEMS_WARNING.note }],
        }
      : {}),
  }
}

function makeDomainList(
  domain: string,
  patientRef: string,
  refs: string[],
  today: string,
  hasConfidentialExclusions: boolean,
): fhir3.BundleEntry {
  const listId = crypto.randomUUID()
  const { code, display, title = display } = LIST_CODES[domain]

  const list: fhir3.List = {
    resourceType: 'List',
    id: listId,
    meta: { profile: [LIST_PROFILE] },
    status: 'current',
    mode: 'snapshot',
    title,
    code: {
      coding: [{ system: 'http://snomed.info/sct', code, display }],
    },
    subject: { reference: patientRef },
    date: today,
    orderedBy: {
      coding: [{ system: 'http://hl7.org/fhir/list-order', code: 'event-date' }],
    },
    ...listContent(refs, hasConfidentialExclusions),
  }

  return { fullUrl: `urn:uuid:${listId}`, resource: list }
}

export function generateDomainLists(
  patientRef: string,
  entries: DomainEntries,
  confidentialDomains: Record<string, boolean> = {},
): fhir3.BundleEntry[] {
  const today = new Date().toISOString()
  const excl = (domain: string) => confidentialDomains[domain] ?? false

  return [
    makeDomainList('medications', patientRef, entries.medicationStatementRefs, today, excl('medications')),
    makeDomainList('allergies', patientRef, entries.activeAllergyRefs, today, excl('allergies')),
    makeDomainList('problems', patientRef, entries.problemRefs, today, excl('problems')),
    makeDomainList('consultations', patientRef, entries.encounterRefs, today, excl('consultations')),
    makeDomainList('immunisations', patientRef, entries.immunisationRefs, today, excl('immunisations')),
    makeDomainList('investigations', patientRef, entries.diagnosticReportRefs, today, excl('investigations')),
    makeDomainList('referrals', patientRef, entries.referralRefs, today, excl('referrals')),
    makeDomainList('diaryEntries', patientRef, entries.diaryEntryRefs, today, excl('diaryEntries')),
    makeDomainList('codedData', patientRef, entries.codedDataRefs, today, excl('codedData')),
  ]
}

// ---------------------------------------------------------------------------
// Secondary lists
// ---------------------------------------------------------------------------

/** The linking fields shared by every record that can appear in a secondary list. */
interface LinkedItem {
  _tempId: string
  confidential?: boolean
  linkedConsultationTempId?: string
  linkedProblemTempIds?: string[]
}

interface SecondaryListDef {
  code: string
  display: string
}

// Consultation-grouped secondary list codes
const CONSULTATION_SECONDARY: Record<string, SecondaryListDef> = {
  medications:    { code: 'consultations-medications-contained-in-consultations', display: 'Consultations - medications contained in consultations' },
  allergies:      { code: 'consultations-allergies-contained-in-consultations', display: 'Consultations - allergies contained in consultations' },
  endedAllergies: { code: 'consultations-allergies-that-have-been-ended-contained-in-consultations', display: 'Consultations - allergies that have been ended contained in consultations' },
  problems:       { code: 'consultations-problems-contained-in-consultations', display: 'Consultations - problems contained in consultations' },
  immunisations:  { code: 'consultations-immunisations-contained-in-consultations', display: 'Consultations - immunisations contained in consultations' },
  investigations: { code: 'consultations-investigations-contained-in-consultations', display: 'Consultations - investigations contained in consultations' },
  referrals:      { code: 'consultations-outbound-referrals-in-consultations', display: 'Consultations - outbound referrals in consultations' },
  diaryEntries:   { code: 'consultations-diary-entries-contained-in-consultations', display: 'Consultations - diary entries contained in consultations' },
  codedData:      { code: 'consultations-uncategorised-data-contained-in-consultations', display: 'Consultations - uncategorised data contained in consultations' },
  documents:      { code: 'consultations-documents-contained-in-consultations', display: 'Consultations - documents contained in consultations' },
}

// Problem-grouped secondary list codes
const PROBLEM_SECONDARY: Record<string, SecondaryListDef> = {
  medications:    { code: 'problems-medications-related-to-problems', display: 'Problems - medications related to problems' },
  allergies:      { code: 'problems-allergies-related-to-problems', display: 'Problems - allergies related to problems' },
  endedAllergies: { code: 'problems-allergies-that-have-been-ended-related-to-problems', display: 'Problems - allergies that have been ended related to problems' },
  immunisations:  { code: 'problems-immunisations-related-to-problems', display: 'Problems - immunisations related to problems' },
  investigations: { code: 'problems-investigations-related-to-problems', display: 'Problems - investigations related to problems' },
  referrals:      { code: 'problems-outbound-referrals-related-to-problems', display: 'Problems - outbound referrals related to problems' },
  diaryEntries:   { code: 'problems-diary-entries-related-to-problems', display: 'Problems - diary entries related to problems' },
  codedData:      { code: 'problems-uncategorised-data-related-to-problems', display: 'Problems - uncategorised data related to problems' },
  documents:      { code: 'problems-documents-related-to-problems', display: 'Problems - documents related to problems' },
  consultations:  { code: 'problems-consultations-related-to-problems', display: 'Problems - consultations related to problems' },
  linkedProblems: { code: 'problems-linked-problems-not-relating-to-the-primary-query', display: 'Problems - linked problems not relating to the primary query' },
}

/** What one secondary list would hold: the references it may carry, whether
 *  anything was withheld, and (for ended allergies) the resources themselves. */
interface SecondaryContent {
  refs: string[]
  excluded: boolean
  contained?: fhir3.Resource[]
}

function makeSecondaryList(
  def: SecondaryListDef,
  { refs, excluded, contained }: SecondaryContent,
  patientRef: string,
  today: string,
  encounterRef?: string,
  problemRef?: string,
): fhir3.BundleEntry | null {
  // Only returned where there is data, or a warning that data was withheld
  if (refs.length === 0 && !excluded) return null

  const listId = crypto.randomUUID()
  const content = listContent(refs, excluded)
  const extensions: fhir3.Extension[] = [
    ...(problemRef ? [{ url: ACTUAL_PROBLEM_EXT, valueReference: { reference: problemRef } }] : []),
    ...(content.extension ?? []),
  ]

  const list = {
    resourceType: 'List',
    id: listId,
    meta: { profile: [LIST_PROFILE] },
    status: 'current',
    mode: 'snapshot',
    title: def.display,
    code: {
      coding: [{ system: SECONDARY_LIST_SYSTEM, code: def.code, display: def.display }],
    },
    subject: { reference: patientRef },
    date: today,
    ...content,
    ...(extensions.length > 0 ? { extension: extensions } : {}),
    ...(encounterRef ? { encounter: { reference: encounterRef } } : {}),
    ...(contained?.length ? { contained } : {}),
  } as unknown as fhir3.List

  return { fullUrl: `urn:uuid:${listId}`, resource: list }
}

export function generateSecondaryLists(
  draft: DraftRecord,
  map: TempIdMap,
  patientRef: string,
  endedAllergies: fhir3.AllergyIntolerance[],
): fhir3.BundleEntry[] {
  const today = new Date().toISOString()
  const results: fhir3.BundleEntry[] = []
  const endedById = new Map(endedAllergies.map(a => [a.id, a]))

  /** The lists for the records `linked` selects, by domain. */
  function group(linked: (item: LinkedItem) => boolean): Record<string, SecondaryContent> {
    const content = (items: LinkedItem[], resourceType: string): SecondaryContent => {
      const mine = items.filter(linked)
      return {
        refs: mine.filter(i => !i.confidential).map(i => map.ref(i._tempId, resourceType)),
        excluded: mine.some(i => i.confidential),
      }
    }
    // Ended allergies exist only inside a List, so this one carries its own
    // contained copies and points at those
    const ended = draft.allergies.filter(a => a.status === 'resolved' && linked(a))
    const contained = ended.flatMap(a => endedById.get(map.resolve(a._tempId)) ?? [])
    return {
      medications:    content(draft.medications, 'MedicationStatement'),
      allergies:      content(draft.allergies.filter(a => a.status !== 'resolved'), 'AllergyIntolerance'),
      endedAllergies: { refs: contained.map(a => `#${a.id}`), excluded: ended.some(a => a.confidential), contained },
      problems:       content(draft.problems, 'Condition'),
      immunisations:  content(draft.immunisations, 'Immunization'),
      investigations: content(draft.investigations, 'DiagnosticReport'),
      referrals:      content(draft.referrals, 'ReferralRequest'),
      diaryEntries:   content(draft.diaryEntries, 'ProcedureRequest'),
      codedData:      content(draft.codedData, 'Observation'),
      documents:      content(draft.documents, 'DocumentReference'),
      consultations:  content(draft.consultations, 'Encounter'),
      linkedProblems: content(draft.problems, 'Condition'),
    }
  }

  function addLists(
    defs: Record<string, SecondaryListDef>,
    grouped: Record<string, SecondaryContent>,
    encounterRef?: string,
    problemRef?: string,
  ) {
    for (const [domain, def] of Object.entries(defs)) {
      const entry = makeSecondaryList(def, grouped[domain], patientRef, today, encounterRef, problemRef)
      if (entry) results.push(entry)
    }
  }

  // --- Consultation-grouped lists: items that name it as linkedConsultationTempId ---
  for (const cons of draft.consultations) {
    if (cons.confidential) continue
    addLists(CONSULTATION_SECONDARY, group(i => i.linkedConsultationTempId === cons._tempId),
      map.ref(cons._tempId, 'Encounter'))
  }

  // --- Problem-grouped lists ---
  for (const prob of draft.problems) {
    if (prob.confidential) continue
    addLists(PROBLEM_SECONDARY,
      group(i => i._tempId !== prob._tempId && !!i.linkedProblemTempIds?.includes(prob._tempId)),
      undefined, map.ref(prob._tempId, 'Condition'))
  }

  return results
}
