// When the app transfer-degrades a SNOMED CT code, CodeableConcept.text holds
// only the original term. The original code and term are kept as a line of free
// text in the resource's own comment or notes field, in the format below, which
// is read back to mark the entry as degraded.

export interface DegradeOrigin {
  originalCode: string
  originalTerm?: string
}

/** The free-text fields a degrade note can be written to, per resource type. */
interface NoteFields {
  note?: Array<{ text?: string }> | { text?: string }
  comment?: string
  conclusion?: string
  description?: string
}

const NOTE_ARRAY_TYPES = new Set([
  'AllergyIntolerance', 'Condition', 'Immunization', 'List', 'MedicationRequest',
  'MedicationStatement', 'ProcedureRequest', 'ReferralRequest', 'Specimen',
])

const STRING_FIELD: Record<string, 'comment' | 'conclusion' | 'description'> = {
  Observation: 'comment',
  DiagnosticReport: 'conclusion',
  DocumentReference: 'description',
}

const LINE = /^Transfer-degraded from SNOMED CT (\S+?)(?:: (.*?))?(?: \[coded term: .*\])?$/

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()

export function formatDegradeNote(code: string, term: string | undefined, codedTerm: string | undefined): string {
  const coded = codedTerm && codedTerm !== term ? ` [coded term: ${oneLine(codedTerm)}]` : ''
  return `Transfer-degraded from SNOMED CT ${code}${term ? `: ${oneLine(term)}` : ''}${coded}`
}

export function canHoldDegradeNote(resourceType: string): boolean {
  return NOTE_ARRAY_TYPES.has(resourceType) || resourceType in STRING_FIELD
}

/** Appends `line` to the resource's comment or notes, keeping what is there. */
export function addDegradeNote(resource: { resourceType: string }, line: string): void {
  const fields = resource as NoteFields
  if (NOTE_ARRAY_TYPES.has(resource.resourceType)) {
    const notes = [fields.note ?? []].flat()
    if (!notes.some(n => n.text === line)) fields.note = [...notes, { text: line }]
    return
  }
  const key = STRING_FIELD[resource.resourceType]
  if (!key) return
  const existing = fields[key]
  if (!existing?.split('\n').includes(line)) fields[key] = existing ? `${existing}\n${line}` : line
}

export function readDegradeNotes(resource: object): DegradeOrigin[] {
  const { note, comment, conclusion, description } = resource as NoteFields
  return [...[note ?? []].flat().map(n => n.text), comment, conclusion, description]
    .flatMap(text => text?.split(/\r?\n/) ?? [])
    .flatMap(line => {
      const match = line.trim().match(LINE)
      return match ? [{ originalCode: match[1], originalTerm: match[2] }] : []
    })
}

/** Degrade notes of every resource in a bundle (contained ones too), by resource id. */
export function degradeOriginsById(bundle: fhir3.Bundle | undefined): Map<string, DegradeOrigin[]> {
  const out = new Map<string, DegradeOrigin[]>()
  const visit = (resource: fhir3.Resource & { contained?: fhir3.Resource[] }) => {
    const origins = resource.id ? readDegradeNotes(resource) : []
    if (origins.length) out.set(resource.id!, origins)
    for (const c of resource.contained ?? []) visit(c)
  }
  for (const entry of bundle?.entry ?? []) if (entry.resource) visit(entry.resource)
  return out
}

/** The origin matching a displayed term, if that term was degraded. */
export function findDegradeOrigin(origins: DegradeOrigin[] | undefined, term: string | undefined): DegradeOrigin | undefined {
  if (!term) return undefined
  return origins?.find(o => o.originalTerm === oneLine(term))
}
