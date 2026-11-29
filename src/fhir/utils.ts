import type { GpConnectPatient, GpConnectContact, GpConnectCodedDataItem } from './types'
import { getBundleIndex, lookupReference, type AnyResource } from './bundleIndex'

export type { AnyResource }

// De-duplicated by id (see getBundleIndex). Returns a copy so callers can
// sort or filter without disturbing the cached index.
export function getEntries<T extends fhir3.Resource>(bundle: fhir3.Bundle, resourceType: string): T[] {
  return (getBundleIndex(bundle).byType.get(resourceType) ?? []).slice() as unknown as T[]
}

export function resolveReference(bundle: fhir3.Bundle, ref: string | undefined): AnyResource | undefined {
  return lookupReference(getBundleIndex(bundle), ref)
}

/** Returns a lexicographically sortable key from any FHIR date/datetime string.
 *  Partial dates are padded so year < year-month < year-month-day ordering is preserved.
 *  Missing dates return '' so they sort to the end of a descending sort. */
export function fhirDateKey(dateStr: string | undefined | null): string {
  if (!dateStr) return ''
  if (/^\d{4}$/.test(dateStr)) return `${dateStr}-00-00`
  if (/^\d{4}-\d{2}$/.test(dateStr)) return `${dateStr}-00`
  return dateStr.substring(0, 10)
}

export function formatDate(dateStr: string | undefined): string | undefined {
  if (!dateStr) return undefined

  // Year-only: "1989"
  if (/^\d{4}$/.test(dateStr)) return dateStr

  // Year-month: "1985-04" → "Apr 1985"
  if (/^\d{4}-\d{2}$/.test(dateStr)) {
    const [y, m] = dateStr.split('-').map(Number)
    try {
      return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    } catch {
      return dateStr
    }
  }

  try {
    // Date-only "YYYY-MM-DD" — parse as UTC to avoid timezone-shift rendering as previous day
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [y, m, d] = dateStr.split('-').map(Number)
      return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
    }
    // Datetime with timezone info — let the engine handle it in local time
    return new Date(dateStr).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  } catch {
    return dateStr
  }
}

/** Formats a coded-data item's value for display, falling back to pairing
 * systolic/diastolic components (e.g. blood pressure) when there's no
 * top-level value — used so the Coded Data view, Consultations view, and
 * Inspector all show BP-style composite observations the same way. */
export function formatCodedDataValue(item: GpConnectCodedDataItem): string | undefined {
  if (item.value !== undefined || item.unit) {
    return [item.value, item.unit].filter(Boolean).join(' ')
  }
  if (item.components?.length) {
    const sys = item.components.find(c => /systolic/i.test(c.name))
    const dia = item.components.find(c => /diastolic/i.test(c.name))
    if (sys?.value !== undefined && dia?.value !== undefined) {
      const unit = sys.unit ?? dia.unit
      return [sys.value + '/' + dia.value, unit].filter(Boolean).join(' ') || undefined
    }
  }
  return undefined
}

export function getExtensionValue(extensions: fhir3.Extension[] | undefined, url: string): fhir3.Extension | undefined {
  return extensions?.find(e => e.url === url || e.url?.endsWith(url))
}

/** Whether a resource carries the NOPAT security label (withheld from patient-facing services) —
 * see https://simplifier.net/guide/gpconnect-data-model/Home/Build/FHIR-resources — "Resources not to be disclosed to a patient". */
export function hasNopatSecurity(resource: { meta?: fhir3.Meta } | undefined): boolean {
  return (resource?.meta?.security ?? []).some(s => s.code === 'NOPAT')
}

const SNOMED_CT = 'http://snomed.info/sct'

/** Extract SNOMED CT code from a coding array, preferring system='http://snomed.info/sct' over coding[0].
 *  Needed because EMIS places proprietary/Read v2 codes as coding[0] with SNOMED as coding[1]. */
export function extractSnomedCode(codings: fhir3.Coding[] | undefined): string | undefined {
  return preferredCoding(codings)?.code
}

// GP Connect (STU3) carries the SNOMED description display via the complex
// "coding-sctdescid" extension — a wrapper extension with nested
// descriptionId/descriptionDisplay sub-extensions, NOT a flat valueString —
// e.g. { url: '.../Extension-coding-sctdescid', extension: [
//   { url: 'descriptionId', valueId: '...' },
//   { url: 'descriptionDisplay', valueString: '...' },
// ] }. This is the CareConnect/GP Connect STU3 shape (confirmed against a
// real EMIS-exported bundle). The host varies by supplier, and the GP Connect
// guidance itself also spells the name "Extension-codingsctdescid" and
// "Extensioncoding-sctdescid", so all three are accepted.
const CODING_SCT_DESC_ID_EXT = /Extension-?coding-?sctdescid$/i

// EMIS also sends, on dosage site codings in STU3 bundles, a flat variant:
// a flat `coding-sctdescid` (valueId only) alongside a separate UK Core
// description-display extension carrying the term as a plain valueString.
// Seen in real INT exports, so honoured as a fallback.
const UKCORE_SCT_DESC_DISPLAY_EXT = 'Extension-UKCore-CodingSCTDescDisplay'

function findDescriptionDisplay(coding: fhir3.Coding): string | undefined {
  const wrapper = coding.extension?.find(e => CODING_SCT_DESC_ID_EXT.test(e.url ?? ''))
  const subExtensions = (wrapper as unknown as { extension?: fhir3.Extension[] } | undefined)?.extension
  const valueString = subExtensions?.find(e => e.url === 'descriptionDisplay')?.valueString
    ?? getExtensionValue(coding.extension, UKCORE_SCT_DESC_DISPLAY_EXT)?.valueString
  return typeof valueString === 'string' && valueString ? valueString : undefined
}

/** The SNOMED CT coding if there is one, else the first coding. Legacy (Read v2,
 *  CTV3) and local (e.g. EGTON) codings are ignored where a SNOMED CT mapping exists. */
export function preferredCoding(codings: fhir3.Coding[] | undefined): fhir3.Coding | undefined {
  return codings?.find(c => c.system === SNOMED_CT) ?? codings?.[0]
}

// The best term among some codings: a description display (the chosen synonym)
// beats a display (the preferred term).
function codingTerm(codings: fhir3.Coding[]): string | undefined {
  return codings.map(findDescriptionDisplay).find(Boolean) ?? codings.map(c => c.display).find(Boolean)
}

/**
 * The term to display for a CodeableConcept — the GP Connect "Original term
 * text" rules:
 * https://simplifier.net/guide/gpconnect-data-model/Home/Build/Codeable-Concept#Original-term-text
 * 1. CodeableConcept.text, which beats everything (used where the wording can't
 *    be expressed by a concept ID or description ID).
 * 2. The coding's description display extension — the chosen synonym.
 * 3. The coding's display — the preferred term.
 *
 * Rules 2 and 3 are read from the SNOMED CT coding whenever there is one, so
 * legacy and local codings are ignored even if flagged userSelected. userSelected
 * only decides between codings of the same standing, and is often not populated.
 * (It is also accepted as the string "true", as the guidance's examples send it.)
 */
export function extractOriginalTermText(cc: fhir3.CodeableConcept | undefined): string | undefined {
  if (!cc) return undefined
  if (cc.text) return cc.text

  const codings = cc.coding ?? []
  const snomed = codings.filter(c => c.system === SNOMED_CT)
  const candidates = snomed.length ? snomed : codings
  return codingTerm(candidates.filter(c => String(c.userSelected) === 'true'))
    ?? codingTerm(candidates)
    ?? codingTerm(codings)
}

export function getOrganisationName(bundle: fhir3.Bundle): string | undefined {
  const org = getEntries<fhir3.Organization>(bundle, 'Organization')[0]
  return org?.name
}

export function extractId(ref: string | undefined): string | undefined {
  if (!ref) return undefined
  return ref.split('/').pop()
}

export function resolvePractitionerRef(
  bundle: fhir3.Bundle,
  ref: string | undefined
): { name?: string; id?: string } {
  if (!ref) return {}
  return { name: resolvePractitionerName(bundle, ref), id: extractId(ref) }
}

export function resolvePractitionerName(bundle: fhir3.Bundle, ref: string | undefined): string | undefined {
  if (!ref) return undefined
  const practitioner = resolveReference(bundle, ref) as fhir3.Practitioner | undefined
  if (!practitioner) return undefined
  const name = practitioner.name?.[0]
  if (!name) return undefined
  const given = (name.given ?? []).join(' ')
  const family = name.family ?? ''
  const prefix = (name.prefix ?? []).join(' ')
  return [prefix, given, family].filter(Boolean).join(' ')
}

/** The fields resolveItemDisplay reads, across the resource types it labels. */
interface ItemDisplayFields {
  resourceType: string
  type?: fhir3.CodeableConcept[] | fhir3.CodeableConcept
  code?: fhir3.CodeableConcept
  vaccineCode?: fhir3.CodeableConcept
  medicationCodeableConcept?: fhir3.CodeableConcept
  medicationReference?: fhir3.Reference
  extension?: fhir3.Extension[]
  description?: string
  valueString?: string
  valueQuantity?: fhir3.Quantity
  valueCodeableConcept?: fhir3.CodeableConcept
  valueBoolean?: boolean
  component?: fhir3.ObservationComponent[]
  name?: fhir3.HumanName[] | string
  reasonCode?: fhir3.CodeableConcept[]
}

/** Resolve a human-readable label for any clinical resource referenced by a FHIR reference string. */
export function resolveItemDisplay(bundle: fhir3.Bundle, ref: string | undefined): string | undefined {
  if (!ref) return undefined
  const resource = resolveReference(bundle, ref)
  if (!resource) return undefined
  const r = resource as ItemDisplayFields

  // Encounter: type is an array — pick first entry's original term text
  if (resource.resourceType === 'Encounter') {
    const typeArr = r.type as fhir3.CodeableConcept[] | undefined
    return extractOriginalTermText(typeArr?.[0])
  }

  // MedicationStatement / MedicationRequest: follow medicationReference to Medication resource
  if (resource.resourceType === 'MedicationStatement' || resource.resourceType === 'MedicationRequest') {
    const inline = extractOriginalTermText(r.medicationCodeableConcept as fhir3.CodeableConcept | undefined)
    if (inline) return inline
    const medRef = (r.medicationReference as { reference?: string } | undefined)?.reference
    if (medRef) {
      const med = resolveReference(bundle, medRef) as { code?: fhir3.CodeableConcept } | undefined
      return extractOriginalTermText(med?.code)
    }
    return undefined
  }

  // Immunization: vaccineCode is often a NullFlavor placeholder ("unknown"/UNK) —
  // fall back to the VaccinationProcedure extension, which carries the real term.
  if (resource.resourceType === 'Immunization') {
    const vaccineCodings = r.vaccineCode?.coding as fhir3.Coding[] | undefined
    const isNullFlavor = vaccineCodings?.every(c => c.system === 'http://hl7.org/fhir/v3/NullFlavor')
    const vaccineDisplay = isNullFlavor ? r.vaccineCode?.text : extractOriginalTermText(r.vaccineCode as fhir3.CodeableConcept | undefined)
    if (vaccineDisplay) return vaccineDisplay
    const vpExt = getExtensionValue(r.extension, 'Extension-CareConnect-VaccinationProcedure-1')
    const vpCC = vpExt?.valueCodeableConcept as fhir3.CodeableConcept | undefined
    return extractOriginalTermText(vpCC)
  }

  const codeName =
    extractOriginalTermText(r.code as fhir3.CodeableConcept | undefined) ??
    extractOriginalTermText(r.vaccineCode as fhir3.CodeableConcept | undefined) ??
    extractOriginalTermText(r.medicationCodeableConcept as fhir3.CodeableConcept | undefined) ??
    extractOriginalTermText(r.type as fhir3.CodeableConcept | undefined) ??
    r.description as string | undefined

  if (resource.resourceType === 'Observation') {
    let valueStr: string | undefined
    if (typeof r.valueString === 'string') {
      valueStr = r.valueString
    } else if (r.valueQuantity) {
      const v = r.valueQuantity.value !== undefined ? String(r.valueQuantity.value) : ''
      const u = r.valueQuantity.unit ?? r.valueQuantity.code ?? ''
      valueStr = [v, u].filter(Boolean).join(' ')
    } else if (r.valueCodeableConcept) {
      valueStr = extractOriginalTermText(r.valueCodeableConcept as fhir3.CodeableConcept | undefined)
    } else if (typeof r.valueBoolean === 'boolean') {
      valueStr = r.valueBoolean ? 'Yes' : 'No'
    } else if (r.component?.length) {
      // e.g. blood pressure — show as "val1 / val2 unit"
      const parts = r.component.map(c => {
        const v = c.valueQuantity?.value
        const u = c.valueQuantity?.unit ?? ''
        return v !== undefined ? `${v}\u202F${u}`.trim() : undefined
      }).filter(Boolean)
      if (parts.length) valueStr = parts.join(' / ')
    }
    if (codeName && valueStr) return `${codeName}: ${valueStr}`
    return codeName ?? valueStr
  }

  if (resource.resourceType === 'Practitioner') {
    const name = (r.name as fhir3.HumanName[] | undefined)?.[0]
    if (name) return [name.prefix?.join(' '), name.given?.join(' '), name.family].filter(Boolean).join(' ')
  }
  if (resource.resourceType === 'Organization') return r.name as string | undefined
  if (resource.resourceType === 'ReferralRequest') {
    const reasonCC = (r.reasonCode as fhir3.CodeableConcept[] | undefined)?.[0]
    return extractOriginalTermText(reasonCC) ?? (r.description as string | undefined)
  }

  return codeName
}

export function extractPatientInfo(bundle: fhir3.Bundle): GpConnectPatient | undefined {
  const patient = getEntries<fhir3.Patient>(bundle, 'Patient')[0]
  if (!patient) return undefined

  const id = patient.id

  // NHS number + verification status
  const nhsIdentifier = patient.identifier?.find(
    id => id.system?.includes('nhs-number') || id.system?.includes('PDS')
  )
  const nhsNumber = nhsIdentifier?.value
  const nhsVerifyExt = (nhsIdentifier?.extension ?? []).find(e =>
    e.url?.includes('NHSNumberVerificationStatus')
  )
  const nhsVerifyCoding = nhsVerifyExt?.valueCodeableConcept?.coding?.[0]
  const nhsNumberVerified = nhsVerifyCoding !== undefined ? nhsVerifyCoding.code === '01' : undefined
  const nhsNumberVerificationDisplay = extractOriginalTermText(nhsVerifyExt?.valueCodeableConcept)

  const name = patient.name?.[0]
  const prefix = (name?.prefix ?? []).join(' ') || undefined
  const given = (name?.given ?? []).join(' ')
  const family = name?.family ?? ''

  const isActive = patient.active

  // Registration extension
  const regExt = (patient.extension ?? []).find(e => e.url?.includes('RegistrationDetails'))
  const regSubExts: fhir3.Extension[] = regExt?.extension ?? []
  const registrationType = extractOriginalTermText(
    regSubExts.find(e => e.url === 'registrationType')?.valueCodeableConcept)
  const regPeriodStart = regSubExts.find(e => e.url === 'registrationPeriod')
    ?.valuePeriod?.start as string | undefined
  const registrationStart = formatDate(regPeriodStart)

  // Preferred branch surgery — resolve by id from bundle
  const branchRef = regSubExts.find(e => e.url === 'preferredBranchSurgery')
    ?.valueReference?.reference as string | undefined
  const branchId = extractId(branchRef)
  const branchResource = branchId
    ? (bundle.entry ?? []).find(e => e.resource?.id === branchId)?.resource as { name?: string } | undefined
    : undefined
  const preferredBranchSurgery = branchResource?.name as string | undefined

  // Address
  const addr = patient.address?.find(a => a.use === 'home') ?? patient.address?.[0]
  const address = addr
    ? [...(addr.line ?? []), addr.city, addr.district, addr.postalCode].filter(Boolean).join(', ')
    : undefined

  // Telecom
  const telecoms = patient.telecom ?? []
  const phone = telecoms.find(t => t.system === 'phone')?.value
  const email = telecoms.find(t => t.system === 'email')?.value

  // Registered GP
  const gpRef = (patient.generalPractitioner as fhir3.Reference[] | undefined)?.[0]?.reference
  const gpId = gpRef ? extractId(gpRef) : undefined
  const gpResource = gpId
    ? (bundle.entry ?? []).find(e => e.resource?.id === gpId)?.resource as fhir3.Practitioner | undefined
    : undefined
  const gpName = gpResource
    ? (() => {
        const n = gpResource.name?.[0]
        return [n?.prefix?.join(' '), n?.given?.join(' '), n?.family].filter(Boolean).join(' ') || undefined
      })()
    : undefined

  // Managing organisation
  const managingOrgRef = (patient.managingOrganization as fhir3.Reference | undefined)?.reference
  const managingOrgId = extractId(managingOrgRef)
  const managingOrgResource = resolveReference(bundle, managingOrgRef) as fhir3.Organization | undefined
  const managingOrganisationName = managingOrgResource?.name

  // Preferred spoken/written language (NHSCommunication extension)
  const commExts = (patient.extension ?? []).filter(e => e.url?.includes('NHSCommunication'))
  const commSubExtsList = commExts.map(
    (e): fhir3.Extension[] => e.extension ?? []
  )
  const preferredCommSubExts =
    commSubExtsList.find(subs => subs.find(s => s.url === 'preferred')?.valueBoolean === true) ??
    commSubExtsList[0] ?? []
  const preferredLanguage = extractOriginalTermText(
    preferredCommSubExts.find(e => e.url === 'language')?.valueCodeableConcept)
  const communicationProficiency = extractOriginalTermText(
    preferredCommSubExts.find(e => e.url === 'communicationProficiency')?.valueCodeableConcept)
  const modeOfCommunication = extractOriginalTermText(
    preferredCommSubExts.find(e => e.url === 'modeOfCommunication')?.valueCodeableConcept)
  const interpreterRequired = preferredCommSubExts.find(e => e.url === 'interpreterRequired')
    ?.valueBoolean as boolean | undefined

  // Next of kin / emergency contact
  const contacts: GpConnectContact[] = (patient.contact ?? []).map(c => {
    const cn = c.name
    const contactName = [
      (cn?.prefix ?? []).join(' '),
      (cn?.given ?? []).join(' '),
      cn?.family,
    ].filter(Boolean).join(' ') || undefined
    const relationship = (c.relationship ?? [])
      .map(r => extractOriginalTermText(r))
      .filter(Boolean)
      .join(', ') || undefined
    const contactPhone = c.telecom?.find(t => t.system === 'phone')?.value
    return { name: contactName, relationship, phone: contactPhone, gender: c.gender }
  })

  return {
    id,
    nhsNumber,
    nhsNumberVerified,
    nhsNumberVerificationDisplay,
    prefix,
    familyName: family || undefined,
    givenName: given || undefined,
    dateOfBirth: formatDate(patient.birthDate),
    gender: patient.gender,
    isActive,
    registrationType,
    registrationStart,
    preferredBranchSurgery,
    address,
    phone,
    email,
    registeredGpName: gpName,
    registeredGpId: gpId,
    preferredLanguage,
    interpreterRequired,
    communicationProficiency,
    modeOfCommunication,
    managingOrganisationName,
    managingOrganisationId: managingOrgId,
    contacts: contacts.length ? contacts : undefined,
  }
}
