import type { ValidationIssue, SnomedStatusMap } from './types'
import { extractOriginalTermText } from './utils'
import { addDegradeNote, canHoldDegradeNote, formatDegradeNote } from './degradeNote'
import { terminologyHeaders } from '../lib/terminologyAuth'
import { terminologyServer } from '../lib/terminologyConfig'

// ---------------------------------------------------------------------------
// SNOMED CT concept ID validation + GP2GP transfer-degrade conversion.
//
// On load, every SNOMED CT coding in a bundle is checked against the real
// terminology server. A concept ID that doesn't resolve is rewritten to the
// appropriate "Transfer-degraded ..." SNOMED concept (per GP2GP/UK Core
// guidance for codes a receiving system doesn't recognise), with the
// original term in CodeableConcept.text and the original code and term kept in
// the resource's comment or notes (see degradeNote.ts).
// ---------------------------------------------------------------------------

export const SNOMED_SYSTEM = 'http://snomed.info/sct'

interface DegradeCode {
  code: string
  display: string
}

// Verified live against the NHS terminology server (all active, real
// concepts under parent 196411000000103 "Transfer-degraded record entry").
const GENERIC_DEGRADE: DegradeCode = { code: '196411000000103', display: 'Transfer-degraded record entry' }
const MEDICATION_DEGRADE: DegradeCode = { code: '196421000000109', display: 'Transfer-degraded medication entry' }
const DRUG_ALLERGY_DEGRADE: DegradeCode = { code: '196461000000101', display: 'Transfer-degraded drug allergy' }
const NON_DRUG_ALLERGY_DEGRADE: DegradeCode = { code: '196471000000108', display: 'Transfer-degraded non-drug allergy' }
const REFERRAL_DEGRADE: DegradeCode = { code: '196431000000106', display: 'Transfer-degraded referral' }
const REQUEST_DEGRADE: DegradeCode = { code: '196441000000102', display: 'Transfer-degraded request' }

const RESOURCE_TYPE_DEGRADE_CODES: Record<string, DegradeCode> = {
  MedicationStatement: MEDICATION_DEGRADE,
  MedicationRequest: MEDICATION_DEGRADE,
  Medication: MEDICATION_DEGRADE,
  ReferralRequest: REFERRAL_DEGRADE,
  ProcedureRequest: REQUEST_DEGRADE,
}

interface AnyResource {
  resourceType: string
  id?: string
}

export interface SnomedCodingRef {
  resourceType: string
  resourceId: string | undefined
  path: string
  codeableConcept: { coding?: unknown[]; text?: string }
  coding: { system?: string; code?: string; display?: string; userSelected?: boolean }
  /** The resource holding the coding — a contained resource where there is one. */
  resource: AnyResource
}

/**
 * Walks every resource in the bundle looking for CodeableConcept-shaped
 * objects (anything with a `coding` array — the only place FHIR ever puts
 * one) and collects every coding whose system is SNOMED CT. Returned refs
 * hold live object references, so mutating `.coding`/`.codeableConcept`
 * mutates the bundle in place.
 */
export function findSnomedCodings(bundle: fhir3.Bundle): SnomedCodingRef[] {
  const refs: SnomedCodingRef[] = []

  function walk(obj: unknown, path: string, resourceType: string, resourceId: string | undefined, holder: AnyResource) {
    if (!obj || typeof obj !== 'object') return
    if (Array.isArray(obj)) {
      obj.forEach((item, i) => walk(item, `${path}[${i}]`, resourceType, resourceId, holder))
      return
    }
    const record = obj as Record<string, unknown>
    const owner = typeof record.resourceType === 'string' ? record as unknown as AnyResource : holder
    if (Array.isArray(record.coding)) {
      for (const coding of record.coding as SnomedCodingRef['coding'][]) {
        if (coding && coding.system === SNOMED_SYSTEM && coding.code) {
          refs.push({
            resourceType,
            resourceId,
            path,
            codeableConcept: record as SnomedCodingRef['codeableConcept'],
            coding,
            resource: owner,
          })
        }
      }
    }
    for (const [key, value] of Object.entries(record)) {
      if (key !== 'coding') walk(value, `${path}.${key}`, resourceType, resourceId, owner)
    }
  }

  for (const entry of bundle.entry ?? []) {
    const resource = entry.resource as (fhir3.Resource & AnyResource) | undefined
    if (!resource) continue
    walk(resource, `${resource.resourceType}/${resource.id ?? '(no id)'}`, resource.resourceType, resource.id, resource)
  }

  return refs
}

// Where to write a coding's degrade note: its own resource, or — for a
// Medication, which has no notes — the statements and requests that use it.
function noteHolders(bundle: fhir3.Bundle, resource: AnyResource): AnyResource[] {
  if (canHoldDegradeNote(resource.resourceType)) return [resource]
  if (resource.resourceType !== 'Medication' || !resource.id) return []
  return (bundle.entry ?? [])
    .map(e => e.resource as (AnyResource & { medicationReference?: fhir3.Reference }) | undefined)
    .filter((r): r is AnyResource => r?.medicationReference?.reference?.split('/').pop() === resource.id)
}

/**
 * Rewrites an invalid SNOMED coding to the appropriate transfer-degraded
 * concept. CodeableConcept.text keeps the original term, and the original code
 * and term are added to the resource's comment or notes. Returns false, leaving
 * the coding untouched, where there is nowhere to keep the original.
 */
export function degradeCoding(bundle: fhir3.Bundle, ref: SnomedCodingRef): boolean {
  const holders = noteHolders(bundle, ref.resource)
  if (!holders.length) return false

  const originalCode = ref.coding.code!
  const originalTerm = extractOriginalTermText(ref.codeableConcept as unknown as fhir3.CodeableConcept)
  const line = formatDegradeNote(originalCode, originalTerm, ref.coding.display)

  let degrade: DegradeCode
  if (ref.resource.resourceType === 'AllergyIntolerance') {
    const category = (ref.resource as AnyResource & { category?: string[] }).category
    degrade = category?.includes('medication') ? DRUG_ALLERGY_DEGRADE : NON_DRUG_ALLERGY_DEGRADE
  } else {
    degrade = RESOURCE_TYPE_DEGRADE_CODES[ref.resource.resourceType] ?? GENERIC_DEGRADE
  }

  ref.coding.system = SNOMED_SYSTEM
  ref.coding.code = degrade.code
  ref.coding.display = degrade.display
  // The old concept's description no longer applies, and userSelected is never
  // sent as false (absence means false).
  delete ref.coding.userSelected
  const withExt = ref.coding as fhir3.Coding
  const kept = withExt.extension?.filter(e => !/sctdesc/i.test(e.url ?? ''))
  if (kept?.length) withExt.extension = kept
  else delete withExt.extension

  if (originalTerm) ref.codeableConcept.text = originalTerm
  for (const holder of holders) addDegradeNote(holder, line)
  return true
}

// ---------------------------------------------------------------------------
// Terminology server call
// ---------------------------------------------------------------------------

async function validateCodesBatch(codes: string[]): Promise<Record<string, boolean>> {
  if (codes.length === 0) return {}
  const { serverUrl, token } = terminologyServer()
  const headers = await terminologyHeaders(token, { 'Content-Type': 'application/json' })

  const res = await fetch(`${serverUrl}/api/snomed/validate-batch`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ codes }),
  })
  if (!res.ok) {
    throw new Error(`SNOMED validate-batch failed (HTTP ${res.status})`)
  }
  const json = (await res.json()) as { results: Record<string, boolean> }
  return json.results
}

const MEDICATION_RESOURCE_TYPES = new Set(['MedicationStatement', 'MedicationRequest', 'Medication'])

async function validateDmdCodesBatch(codes: string[]): Promise<Record<string, boolean>> {
  if (codes.length === 0) return {}
  const { serverUrl, token } = terminologyServer()
  const headers = await terminologyHeaders(token, { 'Content-Type': 'application/json' })

  const res = await fetch(`${serverUrl}/api/dmd/validate-batch`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ codes }),
  })
  if (!res.ok) {
    throw new Error(`dm+d validate-batch failed (HTTP ${res.status})`)
  }
  const json = (await res.json()) as { results: Record<string, boolean> }
  return json.results
}

/**
 * Bulk active/inactive (+ dm+d "withdrawn") status for every SNOMED CT coding
 * in the bundle — purely a UI tag, never fed into the transfer-degrade check
 * above (inactive concepts are still valid and must not be degraded). Also
 * checks every medication coding for dm+d ValueSet membership, tagging
 * `notDmd` for any that aren't a genuine VMP/AMP product — merged into the
 * same map (rather than a separate caller-side fetch) so there's only ever
 * one write to record.snomedStatus per load, avoiding a last-write-wins race
 * between two concurrent checks.
 */
export async function checkSnomedStatuses(bundle: fhir3.Bundle): Promise<SnomedStatusMap> {
  const refs = findSnomedCodings(bundle)
  const uniqueCodes = [...new Set(refs.map(r => r.coding.code).filter((c): c is string => !!c))]
  if (uniqueCodes.length === 0) return {}

  const medicationCodes = [...new Set(
    refs.filter(r => MEDICATION_RESOURCE_TYPES.has(r.resourceType) && r.coding.code).map(r => r.coding.code!),
  )]

  const { serverUrl, token } = terminologyServer()
  const headers = await terminologyHeaders(token, { 'Content-Type': 'application/json' })

  const [statusResult, dmdResult] = await Promise.all([
    fetch(`${serverUrl}/api/snomed/status-batch`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ codes: uniqueCodes, medicationCodes }),
    }).then(async res => {
      if (!res.ok) throw new Error(`SNOMED status-batch failed (HTTP ${res.status})`)
      return ((await res.json()) as { results: SnomedStatusMap }).results
    }),
    validateDmdCodesBatch(medicationCodes),
  ])

  const results: SnomedStatusMap = { ...statusResult }
  for (const [code, foundInDmd] of Object.entries(dmdResult)) {
    if (foundInDmd) continue
    results[code] = { ...results[code], notDmd: true }
  }
  return results
}

export interface SnomedCheckResult {
  issues: ValidationIssue[]
  degradedCount: number
  checkFailed: boolean
  /** Title for the validation "passed" list — only set when every SNOMED
   * coding found in the bundle was successfully verified. */
  passed: string[]
}

export interface SnomedValidationOutcome {
  /** Every SNOMED CT coding found in the bundle, whether valid or not. */
  refs: SnomedCodingRef[]
  /** The subset of `refs` whose code the terminology server didn't recognise
   * — candidates for transfer-degrade, but not yet mutated. */
  invalidRefs: SnomedCodingRef[]
  uniqueCodesChecked: number
  /** Codes the terminology server returned no verdict for (a failed or
   * missing batch entry). Neither valid nor invalid — never degraded. */
  uncheckedCodes: string[]
  checkFailed: boolean
  errorMessage?: string
}

/** Info issue for codes the server couldn't give a verdict on, if any. */
export function uncheckedCodesIssues(uncheckedCodes: string[]): ValidationIssue[] {
  if (uncheckedCodes.length === 0) return []
  const n = uncheckedCodes.length
  const sample = uncheckedCodes.slice(0, 5).join(', ') + (n > 5 ? ', …' : '')
  return [{
    severity: 'info',
    message: `${n} SNOMED CT code${n === 1 ? '' : 's'} could not be verified — the terminology server did not return a result (${sample}). ${n === 1 ? 'It was' : 'They were'} left unchanged.`,
    path: 'Bundle',
  }]
}

/**
 * Validates every SNOMED CT coding in the bundle against the terminology
 * server WITHOUT mutating anything. Used to find out whether transfer-degrade
 * would be needed before committing to it, so the caller can ask the user
 * first instead of degrading unconditionally.
 */
export async function validateSnomedCodes(bundle: fhir3.Bundle): Promise<SnomedValidationOutcome> {
  const refs = findSnomedCodings(bundle)
  const uniqueCodes = [...new Set(refs.map(r => r.coding.code).filter((c): c is string => !!c))]

  if (uniqueCodes.length === 0) {
    return { refs, invalidRefs: [], uniqueCodesChecked: 0, uncheckedCodes: [], checkFailed: false }
  }

  let results: Record<string, boolean>
  try {
    results = await validateCodesBatch(uniqueCodes)
  } catch (err) {
    return {
      refs,
      invalidRefs: [],
      uniqueCodesChecked: uniqueCodes.length,
      uncheckedCodes: uniqueCodes,
      checkFailed: true,
      errorMessage: err instanceof Error ? err.message : String(err),
    }
  }

  // Only an explicit `false` is invalid. A code missing from `results` got no
  // verdict from the server and must not be offered for transfer-degrade.
  const invalidRefs = refs.filter(r => r.coding.code && results[r.coding.code] === false)
  const uncheckedCodes = uniqueCodes.filter(c => typeof results[c] !== 'boolean')
  return { refs, invalidRefs, uniqueCodesChecked: uniqueCodes.length, uncheckedCodes, checkFailed: false }
}

function termSuffixFor(ref: SnomedCodingRef): string {
  const originalTerm = extractOriginalTermText(ref.codeableConcept as unknown as fhir3.CodeableConcept)
  return originalTerm ? ` ("${originalTerm}")` : ''
}

/**
 * Mutates the bundle to transfer-degrade every ref in `invalidRefs`, exactly
 * as a real GP2GP-receiving consumer system would with codes it doesn't
 * recognise, keeping the original code and term (see degradeCoding).
 */
export function applyTransferDegrade(bundle: fhir3.Bundle, invalidRefs: SnomedCodingRef[]): { issues: ValidationIssue[]; degradedCount: number } {
  const issues: ValidationIssue[] = []
  let degradedCount = 0
  for (const ref of invalidRefs) {
    const code = ref.coding.code!
    const originalTerm = extractOriginalTermText(ref.codeableConcept as unknown as fhir3.CodeableConcept)
    const termSuffix = termSuffixFor(ref)
    const at = { path: ref.path, resourceId: ref.resourceId }
    if (!degradeCoding(bundle, ref)) {
      issues.push({
        severity: 'warning',
        message: `SNOMED CT code "${code}"${termSuffix} is not a valid concept — kept unchanged, as this ${ref.resource.resourceType} has nowhere to record the original code`,
        ...at,
      })
      continue
    }
    degradedCount++
    issues.push({
      severity: 'warning',
      message: `SNOMED CT code "${code}"${termSuffix} is not a valid concept — degraded to "${ref.coding.code} ${ref.coding.display}"`,
      ...at,
      snomedDegrade: {
        originalCode: code,
        originalDisplay: originalTerm,
        degradedCode: ref.coding.code!,
        degradedDisplay: ref.coding.display!,
      },
    })
  }
  return { issues, degradedCount }
}

/**
 * Builds report-only validation issues for invalid codes that were left
 * unchanged rather than degraded — either because the user chose to keep the
 * JSON as imported, or because the bundle is XML (no serializer exists to
 * write changes back).
 */
export function buildUnmutatedIssues(invalidRefs: SnomedCodingRef[], reason: 'kept' | 'xml'): ValidationIssue[] {
  return invalidRefs.map(ref => ({
    severity: 'warning',
    message: reason === 'kept'
      ? `SNOMED CT code "${ref.coding.code}"${termSuffixFor(ref)} is not a valid concept — kept unchanged as imported (transfer-degrade was skipped)`
      : `SNOMED CT code "${ref.coding.code}"${termSuffixFor(ref)} is not a valid concept. Automatic degradation is only available for JSON-format files.`,
    path: ref.path,
    resourceId: ref.resourceId,
  }))
}

export function passedSnomedMessage(uniqueCodesChecked: number, invalidCount: number, uncheckedCount = 0): string[] {
  if (uniqueCodesChecked === 0 || invalidCount > 0 || uncheckedCount > 0) return []
  return [`All ${uniqueCodesChecked} SNOMED CT concept ID${uniqueCodesChecked === 1 ? '' : 's'} verified against the terminology server`]
}

/**
 * Checks every SNOMED CT coding in the bundle. When `mutate` is true (JSON
 * bundles), invalid codes are rewritten to a transfer-degraded coding in
 * place. When false (XML bundles — no serializer exists to write changes
 * back), invalid codes are only reported as validation issues.
 */
export async function checkAndDegradeSnomedCodes(
  bundle: fhir3.Bundle,
  { mutate }: { mutate: boolean },
): Promise<SnomedCheckResult> {
  const validation = await validateSnomedCodes(bundle)

  if (validation.checkFailed) {
    return {
      issues: [{
        severity: 'info',
        message: `Could not verify SNOMED CT codes — terminology server unavailable (${validation.errorMessage})`,
        path: 'Bundle',
      }],
      degradedCount: 0,
      checkFailed: true,
      passed: [],
    }
  }

  if (validation.uniqueCodesChecked === 0) {
    return { issues: [], degradedCount: 0, checkFailed: false, passed: [] }
  }

  const passed = passedSnomedMessage(validation.uniqueCodesChecked, validation.invalidRefs.length, validation.uncheckedCodes.length)
  const unchecked = uncheckedCodesIssues(validation.uncheckedCodes)

  if (mutate) {
    const { issues, degradedCount } = applyTransferDegrade(bundle, validation.invalidRefs)
    return { issues: [...issues, ...unchecked], degradedCount, checkFailed: false, passed }
  }

  return { issues: [...buildUnmutatedIssues(validation.invalidRefs, 'xml'), ...unchecked], degradedCount: 0, checkFailed: false, passed }
}
