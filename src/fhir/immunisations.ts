import type { GpConnectImmunisation, GpConnectTargetDisease } from './types'
import { getEntries, resolveReference, formatDate, resolvePractitionerRef, getExtensionValue, extractSnomedCode, extractOriginalTermText, extractId, fhirDateKey, hasNopatSecurity, preferredCoding } from './utils'

const IMMUNISATIONS_LIST_CODE = '1102181000000102'

// Suppliers send \r\n, bare \r or \n; CSS pre-wrap does not break on a bare \r.
function normaliseNote(text?: string): string {
  return (text ?? '').replace(/\r\n?/g, '\n').trim()
}

export function extractImmunisations(bundle: fhir3.Bundle): GpConnectImmunisation[] {
  // Sort keys are the raw FHIR dates: dateGiven is already formatted for
  // display ("04 Mar 2021"), which doesn't sort chronologically.
  const sortKey = new Map<string, string>()
  const immunizationEntries = getEntries<fhir3.Immunization>(bundle, 'Immunization')
    .map((resource): GpConnectImmunisation => {
    const cast = resource as unknown as Record<string, unknown>

    // VaccinationProcedure extension carries the real SNOMED code when vaccineCode = UNK
    const vpExt = getExtensionValue(resource.extension, 'Extension-CareConnect-VaccinationProcedure-1')
    const vpCC = vpExt?.valueCodeableConcept as fhir3.CodeableConcept | undefined
    const vaccinationProcedureCode = extractSnomedCode(vpCC?.coding)
    const vpSnomedCoding = preferredCoding(vpCC?.coding)
    // Display = the original term text; the SNOMED coding's own display is kept
    // alongside as the coded term.
    const vaccinationProcedureDisplay = extractOriginalTermText(vpCC)
    const vaccinationProcedureCodedTerm = vpSnomedCoding?.display

    // Date recorded extension (distinct from date given)
    const dateRecordedExt = getExtensionValue(resource.extension, 'Extension-CareConnect-DateRecorded-1')
    const dateRecorded = formatDate((dateRecordedExt?.valueDateTime ?? dateRecordedExt?.valueDate) as string | undefined)

    // Parent present extension
    const parentPresentExt = getExtensionValue(resource.extension, 'Extension-CareConnect-ParentPresent-1')
    const parentPresent = parentPresentExt?.valueBoolean as boolean | undefined

    const vaccineCodings = resource.vaccineCode?.coding
    const vaccineCodeIsNullFlavor = vaccineCodings?.every(c => c.system === 'http://hl7.org/fhir/v3/NullFlavor')
    // extractSnomedCode falls back to the first coding, which for a NullFlavor
    // placeholder is "UNK" — not a code, so don't let it mask the procedure code.
    const vaccineSnomedCode = vaccineCodeIsNullFlavor ? undefined : extractSnomedCode(vaccineCodings)
    // Fall back to vaccination procedure code when vaccineCode is UNK
    const snomedCode = vaccineSnomedCode ?? vaccinationProcedureCode

    // STU3: targetDisease sits inside vaccinationProtocol (0..*), each carrying 1..*.
    const protocols = (cast.vaccinationProtocol ?? []) as Array<{ targetDisease?: fhir3.CodeableConcept[] }>
    const targetDiseases: GpConnectTargetDisease[] = []
    for (const cc of protocols.flatMap(p => p.targetDisease ?? [])) {
      const snomed = extractSnomedCode(cc.coding)
      const term = extractOriginalTermText(cc) ?? cc.coding?.find(c => c.display)?.display ?? snomed
      if (!term) continue
      if (targetDiseases.some(t => (snomed && t.snomedCode === snomed) || t.term === term)) continue
      targetDiseases.push({ term, snomedCode: snomed })
    }

    const site = resource.site
    const routeCC = cast.route as fhir3.CodeableConcept | undefined

    const practitioners = resource.practitioner ?? []
    function extractPractitionerByRole(roleCode: string) {
      // A single practitioner entry can carry more than one role code (e.g. both
      // EP and AP in its role.coding array) — check all codings, not just the first.
      const match = practitioners.find(p => p.role?.coding?.some(c => c.code === roleCode))
        ?? (roleCode === 'AP' ? practitioners.find(p => !(p.role?.coding?.length)) : undefined)
      if (!match) return { name: undefined, id: undefined }
      const ref = (match.actor as fhir3.Reference | undefined)?.reference
      const display = (match.actor as fhir3.Reference | undefined)?.display
      const { name: resolved, id } = resolvePractitionerRef(bundle, ref)
      return { name: resolved ?? display, id }
    }
    const { name: administeringPractitioner, id: administeringPractitionerId } = extractPractitionerByRole('AP')
    const { name: enteringPractitioner, id: enteringPractitionerId } = extractPractitionerByRole('EP')

    const cast2 = resource as unknown as { encounter?: { reference?: string }; location?: { reference?: string } }
    const encounterId = extractId(cast2.encounter?.reference)
    const locationId = extractId(cast2.location?.reference)
    const locationResource = resolveReference(bundle, cast2.location?.reference) as fhir3.Location | undefined
    const locationName = locationResource?.name

    const explanationReason = resource.explanation?.reason?.[0] as fhir3.CodeableConcept | undefined
    const explanationReasonNotGiven = resource.explanation?.reasonNotGiven?.[0] as fhir3.CodeableConcept | undefined
    // When the vaccine wasn't given, the clinically meaningful reason lives in
    // explanation.reasonNotGiven (e.g. "Did not attend") rather than explanation.reason.
    const chosenExplanation = explanationReasonNotGiven ?? explanationReason
    const explanationCode = preferredCoding(chosenExplanation?.coding)?.code
    const explanationDisplay = preferredCoding(chosenExplanation?.coding)?.display
    const explanationText = extractOriginalTermText(chosenExplanation)
    const explanationIsReasonNotGiven = !!explanationReasonNotGiven

    const id = resource.id ?? crypto.randomUUID()
    sortKey.set(id, fhirDateKey(resource.date))
    return {
      id,
      vaccine: (vaccineCodeIsNullFlavor ? resource.vaccineCode?.text : extractOriginalTermText(resource.vaccineCode))
        ?? vaccinationProcedureDisplay
        ?? 'Unknown',
      snomedCode,
      vaccinationProcedureCode,
      vaccinationProcedureDisplay,
      vaccinationProcedureCodedTerm,
      // The raw vaccineCode's own label — left blank (not falling back to the
      // procedure name) when vaccineCode is a NullFlavor placeholder, so the
      // "Vaccine" column faithfully reflects only what vaccineCode itself says.
      vaccineCodeDisplay: vaccineCodeIsNullFlavor ? resource.vaccineCode?.text : extractOriginalTermText(resource.vaccineCode),
      vaccineCodeSnomed: vaccineSnomedCode,
      vaccineCodeMissing: !vaccineCodings?.length || !!vaccineCodeIsNullFlavor,
      targetDiseases,
      dateGiven: formatDate(resource.date),
      dateRecorded,
      status: resource.status ?? 'unknown',
      notGiven: cast.notGiven as boolean | undefined,
      site: extractOriginalTermText(site),
      siteDisplay: preferredCoding(site?.coding)?.display,
      siteCode: preferredCoding(site?.coding)?.code,
      route: extractOriginalTermText(routeCC),
      batchNumber: resource.lotNumber,
      expirationDate: formatDate(cast.expirationDate as string | undefined),
      administeringPractitioner,
      administeringPractitionerId,
      enteringPractitioner,
      enteringPractitionerId,
      locationId,
      locationName,
      encounterId,
      explanationCode,
      explanationDisplay,
      explanationText,
      explanationIsReasonNotGiven,
      parentPresent,
      notes: (resource.note ?? []).map(n => normaliseNote(n.text)).filter(Boolean),
      notForPfs: hasNopatSecurity(resource),
    }
  })

  // Immunisation-related Observations (declined/consent/contraindication/DNA)
  // referenced by the primary Immunisations List belong alongside actual
  // administered vaccines in this view — they also remain in Coded Data,
  // since that's their canonical FHIR home.
  const immsList = getEntries<fhir3.List>(bundle, 'List')
    .find(list => list.code?.coding?.some(c => c.code === IMMUNISATIONS_LIST_CODE))
  const observationIds = new Set(
    (immsList?.entry ?? [])
      .filter(e => e.item.reference?.startsWith('Observation/'))
      .map(e => extractId(e.item.reference))
      .filter((id): id is string => !!id)
  )
  const observationEntries: GpConnectImmunisation[] = getEntries<fhir3.Observation>(bundle, 'Observation')
    .filter(obs => obs.id && observationIds.has(obs.id))
    .map(obs => {
      const description = extractOriginalTermText(obs.code) ?? 'Unknown'
      // These Observations carry no vaccineCode of their own — their coded term
      // belongs in the Procedure column, matching how real Immunizations use
      // vaccinationProcedureDisplay for their coded entry.
      const comment = (obs as unknown as { comment?: string }).comment
      const effective = (obs as unknown as { effectiveDateTime?: string }).effectiveDateTime
      sortKey.set(obs.id!, fhirDateKey(effective))
      return {
        id: obs.id!,
        entryType: 'observation' as const,
        vaccine: description,
        vaccinationProcedureDisplay: description,
        dateGiven: formatDate(effective),
        status: obs.status ?? 'unknown',
        notes: [normaliseNote(comment)].filter(Boolean),
        codedDataId: obs.id,
        notForPfs: hasNopatSecurity(obs),
      }
    })

  return [...immunizationEntries, ...observationEntries]
    .sort((a, b) => (sortKey.get(b.id) ?? '').localeCompare(sortKey.get(a.id) ?? ''))
}
