import { useState } from 'react'
import type { GpConnectBundle, GpConnectImmunisation } from '../../fhir/types'
import { DomainTable, StatusBadge, DegradedTermText } from './DomainTable'
import { SnomedCodeChip } from './SnomedDetailPopup'
import type { DomainColumn } from './DomainTable'
import { ReferencedResources } from './ReferencedResources'
import { ReferencedBy } from './ReferencedBy'
import { ReferenceChip } from './ResourceCard'
import { type DomainId } from './domains'
import { InfoHint } from '../../onboarding/InfoHint'
import { SearchFilterBox } from './SearchFilterBox'

function immunisationSearchText(imm: GpConnectImmunisation): string {
  return [
    imm.vaccine, imm.dateGiven, imm.dateRecorded, imm.vaccinationProcedureDisplay, imm.vaccinationProcedureCodedTerm,
    imm.vaccinationProcedureCode, imm.vaccineCodeDisplay, imm.administeringPractitioner, imm.enteringPractitioner,
    imm.route, imm.site, imm.siteDisplay, imm.siteCode, imm.locationName, imm.explanationCode, imm.explanationDisplay,
    imm.explanationText, imm.batchNumber, imm.expirationDate, imm.status, ...imm.notes,
    imm.vaccineCodeSnomed, ...(imm.targetDiseases ?? []).flatMap(t => [t.term, t.snomedCode]),
  ].filter(Boolean).join(' ').toLowerCase()
}

interface Props {
  bundle: GpConnectBundle
  selectedId?: string
  onSelect?: (id: string) => void
  onJumpToSource?: (id: string) => void
  onJumpToRecord?: (domain: DomainId, id: string) => void
}

// Amber marker for an element the supplier didn't send. In
// CareConnect-GPC-Immunization-1 vaccineCode is 1..1; vaccinationProtocol is
// 0..* but each protocol must carry a targetDisease (1..*). EMIS/TPP commonly
// omit the protocol, and sometimes send vaccineCode only as a NullFlavor.
const NOT_SUPPLIED_TITLES: Record<string, string> = {
  vaccineCode: 'vaccineCode is mandatory (1..1) in GP Connect but no real code was supplied in this record',
  'Target disease': 'No vaccinationProtocol.targetDisease was supplied. The protocol is optional in GP Connect, but targetDisease is required whenever one is sent',
}

function NotSuppliedTag({ field }: { field: string }) {
  return (
    <span
      className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-200 font-medium leading-none align-middle"
      title={NOT_SUPPLIED_TITLES[field] ?? `${field} was not supplied in this record`}
    >
      Not supplied
    </span>
  )
}

function targetDiseaseLabel(item: GpConnectImmunisation): string | undefined {
  return item.targetDiseases?.length ? item.targetDiseases.map(t => t.term).join(', ') : undefined
}

const COLUMNS: DomainColumn<GpConnectImmunisation>[] = [
  { label: 'Date given',     className: 'w-32', render: item => item.dateGiven ?? '—' },
  {
    label: 'Procedure',
    // VaccinationProcedure extension's valueCodeableConcept — for Observations
    // pulled in from the Immunisations List (no VaccinationProcedure of their
    // own), this holds their coded term instead, tagged as such.
    render: item => item.entryType === 'observation' ? (
      <span className="flex items-center gap-1.5">
        <span className="font-medium text-nhs-grey-1"><DegradedTermText id={item.id} text={item.vaccinationProcedureDisplay} /></span>
        <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-nhs-grey-5 text-nhs-grey-2 border border-nhs-grey-4 font-medium">
          Observation
        </span>
        <InfoHint topic="clinical.immunisations.observation-badge" />
      </span>
    ) : (
      item.vaccinationProcedureDisplay
        ? <DegradedTermText id={item.id} text={item.vaccinationProcedureDisplay} />
        : '—'
    ),
  },
  {
    label: 'Vaccine',
    // The base vaccineCode field — left blank (not "Unknown") when it's a
    // NullFlavor placeholder, and Observations have no vaccineCode at all.
    render: item => item.entryType === 'observation' ? '' : (
      <span className="font-medium text-nhs-grey-1">
        <DegradedTermText id={item.id} text={item.vaccineCodeDisplay} />
        {item.vaccineCodeMissing && <span className={item.vaccineCodeDisplay ? 'ml-1.5' : ''}><NotSuppliedTag field="vaccineCode" /></span>}
      </span>
    ),
  },
  {
    label: 'Target disease',
    // vaccinationProtocol[].targetDisease — Observations have no protocol.
    render: item => item.entryType === 'observation' ? '' : (
      targetDiseaseLabel(item) ?? <NotSuppliedTag field="Target disease" />
    ),
  },
  { label: 'Administered by',                   render: item => item.administeringPractitioner ?? '—' },
]

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  if (!value) return null
  return (
    <div className="flex gap-2 min-w-0">
      <span className="text-xs text-nhs-grey-3 shrink-0 w-36">{label}</span>
      <span className="text-xs text-nhs-grey-1 min-w-0 whitespace-pre-wrap break-words">{value}</span>
    </div>
  )
}

function ImmunisationDetail({ immunisation, bundle, onJumpToSource, onJumpToRecord }: { immunisation: GpConnectImmunisation; bundle: GpConnectBundle; onJumpToSource?: (id: string) => void; onJumpToRecord?: (domain: DomainId, id: string) => void }) {
  const [openResourceId, setOpenResourceId] = useState<string | null>(null)
  const toggle = (id: string) => setOpenResourceId(prev => prev === id ? null : id)

  const refs = [
    immunisation.administeringPractitionerId ? { type: 'Practitioner' as const, id: immunisation.administeringPractitionerId, label: 'Administered by' } : null,
    immunisation.enteringPractitionerId      ? { type: 'Practitioner' as const, id: immunisation.enteringPractitionerId,      label: 'Entered by'      } : null,
    immunisation.locationId                  ? { type: 'Location'     as const, id: immunisation.locationId,                  label: 'Location'        } : null,
    immunisation.encounterId                 ? { type: 'Encounter'    as const, id: immunisation.encounterId,                 label: 'Encounter'       } : null,
  ].filter((r): r is NonNullable<typeof r> => r !== null)

  const hasExplanation = !!(immunisation.explanationCode || immunisation.explanationDisplay || immunisation.explanationText)
  // Always shown for real Immunizations: vaccineCode and targetDisease are
  // mandatory, so their absence is itself worth displaying.
  const isImmunization = immunisation.entryType !== 'observation'
  const hasVaccineDetail = isImmunization || !!(immunisation.vaccineCodeDisplay || immunisation.batchNumber || immunisation.expirationDate)

  return (
    <div className="border border-nhs-blue/20 rounded-lg bg-blue-50/50 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-nhs-grey-1">{immunisation.vaccine}</h3>
        <div className="flex items-center gap-2 shrink-0">
          {immunisation.entryType === 'observation' && immunisation.codedDataId && onJumpToRecord && (
            <button
              onClick={() => onJumpToRecord('coded-data', immunisation.codedDataId!)}
              className="text-[11px] text-nhs-blue hover:underline whitespace-nowrap"
            >
              View in Coded Data →
            </button>
          )}
          <StatusBadge value={immunisation.status} />
        </div>
      </div>

      {/* Procedure section */}
      <div className="space-y-1 pt-1 border-t border-nhs-blue/20">
        <span className="text-xs text-nhs-grey-3 uppercase tracking-wide">Procedure</span>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(20rem,calc(50%_-_1rem))),1fr))] gap-x-8 gap-y-1.5">
          {immunisation.vaccinationProcedureDisplay && (
            <DetailRow label="Procedure" value={<DegradedTermText id={immunisation.id} text={immunisation.vaccinationProcedureDisplay} />} />
          )}
          {immunisation.vaccinationProcedureCodedTerm && immunisation.vaccinationProcedureCodedTerm !== immunisation.vaccinationProcedureDisplay && (
            <DetailRow label="SNOMED term" value={immunisation.vaccinationProcedureCodedTerm} />
          )}
          {immunisation.vaccinationProcedureCode && (
            <DetailRow label="SNOMED code" value={
              <SnomedCodeChip code={immunisation.vaccinationProcedureCode} status={bundle.snomedStatus?.[immunisation.vaccinationProcedureCode]} />
            } />
          )}
          {immunisation.notGiven && (
            <DetailRow label="Not given" value={<span className="px-1.5 py-0.5 rounded text-xs font-semibold bg-amber-100 text-amber-800">Not given</span>} />
          )}
          {immunisation.parentPresent !== undefined && (
            <DetailRow label="Parent" value={immunisation.parentPresent ? 'Present' : 'Not present'} />
          )}
          <DetailRow label="Date given"    value={immunisation.dateGiven} />
          <DetailRow label="Date recorded" value={immunisation.dateRecorded} />
          <DetailRow label="Route"         value={immunisation.route} />
          {immunisation.site && <DetailRow label="Site" value={<DegradedTermText id={immunisation.id} text={immunisation.site} />} />}
          {immunisation.siteDisplay && immunisation.siteDisplay !== immunisation.site && <DetailRow label="Site (coded term)" value={immunisation.siteDisplay} />}
          {immunisation.siteCode    && <DetailRow label="Site (code)"    value={<span className="font-mono">{immunisation.siteCode}</span>} />}
          {immunisation.locationName && <DetailRow label="Location" value={immunisation.locationName} />}
          <DetailRow label="Administered by" value={
            immunisation.administeringPractitioner
              ? immunisation.administeringPractitionerId
                ? <ReferenceChip label={immunisation.administeringPractitioner} onClick={() => toggle(immunisation.administeringPractitionerId!)} active={openResourceId === immunisation.administeringPractitionerId} />
                : immunisation.administeringPractitioner
              : undefined
          } />
          <DetailRow label="Entered by" value={
            immunisation.enteringPractitioner
              ? immunisation.enteringPractitionerId
                ? <ReferenceChip label={immunisation.enteringPractitioner} onClick={() => toggle(immunisation.enteringPractitionerId!)} active={openResourceId === immunisation.enteringPractitionerId} />
                : immunisation.enteringPractitioner
              : undefined
          } />
        </div>
      </div>

      {/* Explanation section */}
      {hasExplanation && (
        <div className="space-y-1 pt-1 border-t border-nhs-blue/20">
          <span className="text-xs text-nhs-grey-3 uppercase tracking-wide">
            {immunisation.explanationIsReasonNotGiven ? 'Reason not given' : 'Explanation'}
          </span>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(20rem,calc(50%_-_1rem))),1fr))] gap-x-8 gap-y-1.5">
            {immunisation.explanationText    && <DetailRow label="Reason" value={<DegradedTermText id={immunisation.id} text={immunisation.explanationText} />} />}
            {immunisation.explanationDisplay && immunisation.explanationDisplay !== immunisation.explanationText && <DetailRow label="Coded term" value={immunisation.explanationDisplay} />}
            {immunisation.explanationCode    && <DetailRow label="Code"    value={<span className="font-mono">{immunisation.explanationCode}</span>} />}
          </div>
        </div>
      )}

      {/* Vaccine section */}
      {hasVaccineDetail && (
        <div className="space-y-1 pt-1 border-t border-nhs-blue/20">
          <span className="text-xs text-nhs-grey-3 uppercase tracking-wide">Vaccine</span>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(20rem,calc(50%_-_1rem))),1fr))] gap-x-8 gap-y-1.5">
            {isImmunization ? (
              <DetailRow label="Vaccine code" value={
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {immunisation.vaccineCodeDisplay && <DegradedTermText id={immunisation.id} text={immunisation.vaccineCodeDisplay} />}
                  {immunisation.vaccineCodeSnomed && (
                    <SnomedCodeChip code={immunisation.vaccineCodeSnomed} status={bundle.snomedStatus?.[immunisation.vaccineCodeSnomed]} />
                  )}
                  {immunisation.vaccineCodeMissing && <NotSuppliedTag field="vaccineCode" />}
                </span>
              } />
            ) : immunisation.vaccineCodeDisplay && <DetailRow label="Vaccine" value={immunisation.vaccineCodeDisplay} />}
            {isImmunization && (
              <DetailRow label="Target disease" value={
                immunisation.targetDiseases?.length ? (
                  <span className="flex flex-col gap-1">
                    {immunisation.targetDiseases.map((t, i) => (
                      <span key={i} className="inline-flex flex-wrap items-center gap-1.5">
                        {t.term}
                        {t.snomedCode && <SnomedCodeChip code={t.snomedCode} status={bundle.snomedStatus?.[t.snomedCode]} />}
                      </span>
                    ))}
                  </span>
                ) : <NotSuppliedTag field="Target disease" />
              } />
            )}
            {immunisation.batchNumber && (
              <DetailRow label="Batch number" value={<span className="font-mono">{immunisation.batchNumber}</span>} />
            )}
            {immunisation.expirationDate && <DetailRow label="Expiry date" value={immunisation.expirationDate} />}
          </div>
        </div>
      )}

      {/* Notes section */}
      {immunisation.notes.length > 0 && (
        <div className="space-y-1 pt-1 border-t border-nhs-blue/20">
          <span className="text-xs text-nhs-grey-3 uppercase tracking-wide">Notes</span>
          {immunisation.notes.map((note, i) => (
            <p key={i} className="text-xs text-nhs-grey-1 whitespace-pre-wrap break-words">{note}</p>
          ))}
        </div>
      )}

      <ReferencedResources
        refs={refs}
        practitioners={bundle.practitioners}
        organisations={bundle.organisations}
        healthcareServices={bundle.healthcareServices}
        locations={bundle.locations}
        consultations={bundle.consultations}
        highlightedId={openResourceId ?? undefined}
        onJumpToSource={onJumpToSource}
        onJumpToRecord={onJumpToRecord}
      />
      <ReferencedBy
        record={bundle}
        self={`${immunisation.entryType === 'observation' ? 'Observation' : 'Immunization'}/${immunisation.id}`}
        onJumpToSource={onJumpToSource}
        onJumpToRecord={onJumpToRecord}
      />
    </div>
  )
}

export function ImmunisationsView({ bundle, selectedId, onSelect, onJumpToSource, onJumpToRecord }: Props) {
  const count = bundle.immunisations.length
  const [searchQuery, setSearchQuery] = useState('')
  const trimmedQuery = searchQuery.trim().toLowerCase()
  const filteredImmunisations = trimmedQuery
    ? bundle.immunisations.filter(i => immunisationSearchText(i).includes(trimmedQuery))
    : bundle.immunisations
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-nhs-grey-1">Immunisations</h2>
          <p className="text-xs text-nhs-grey-3 mt-0.5 flex items-center gap-1">
            {count} record{count !== 1 ? 's' : ''}
            {onSelect ? ' · click a row to expand' : ''}
            <InfoHint topic="clinical.immunisations.procedure-vs-vaccine" />
          </p>
        </div>
        <span className="px-2 py-1 bg-nhs-blue text-white text-xs font-semibold rounded">GP Connect STU3</span>
      </div>
      <SearchFilterBox
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Search immunisations…"
        matchCount={filteredImmunisations.length}
        totalCount={count}
      />
      <DomainTable
        columns={COLUMNS}
        items={filteredImmunisations}
        selectedId={selectedId}
        onSelect={onSelect}
        emptyMessage="No immunisation records found in this bundle"
        expandedContent={immunisation => <ImmunisationDetail immunisation={immunisation} bundle={bundle} onJumpToSource={onJumpToSource} onJumpToRecord={onJumpToRecord} />}
      />
    </div>
  )
}
