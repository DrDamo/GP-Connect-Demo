// A plain record viewer built on @clinical-cui/react. It reads the same parsed
// record as the Clinical View and adds nothing to it.
import { useEffect, useState, type ComponentType } from 'react'
import type * as fhir3 from 'fhir/r3'
import { ClinicalLocaleProvider, Message, PageHeader, PatientBanner, SideNav, Stack, type PatientBannerItem } from '@clinical-cui/react'
import '@clinical-cui/react/dist/esm/index.css'
import '@clinical-cui/react/src/styles/tokens.css'
import './recordViewer.css'
import type { GpConnectBundle } from '../fhir/types'
import { DOMAINS, DOMAIN_MAP, type DomainId } from '../components/clinical/domains'
import { useDomainWarnings } from '../components/clinical/DomainWarningBanner'
import { bannerAllergies, capitalise, toIsoDate } from './adapters'
import { Allergies, Consultations, Medications, Problems } from './clinicalSections'
import { CodedData, Immunisations, Investigations } from './resultSections'
import { DiaryEntries, Documents, Lists, Referrals, SupportingResources } from './adminSections'
import { showDate } from './columns'
import { MarkContext, markSource } from './marks'

const SECTIONS: Record<DomainId, ComponentType<{ record: GpConnectBundle }>> = {
  problems: Problems,
  consultations: Consultations,
  medications: Medications,
  allergies: Allergies,
  immunisations: Immunisations,
  'coded-data': CodedData,
  investigations: Investigations,
  documents: Documents,
  'diary-entries': DiaryEntries,
  referrals: Referrals,
  'supporting-resources': SupportingResources,
  lists: Lists,
}

const WARNINGS: Record<string, string> = {
  'data-in-transit': 'Data in transit: this section may be incomplete',
  'data-awaiting-filing': 'Data awaiting filing: this section may be incomplete',
  'confidential-items': 'Confidential items withheld',
}

/** The library themes by `data-theme`; the app uses a `dark` class. Keep them in step. */
function useLibraryTheme() {
  useEffect(() => {
    const root = document.documentElement
    const sync = () => { root.dataset.theme = root.classList.contains('dark') ? 'dark' : 'light' }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => { observer.disconnect(); delete root.dataset.theme }
  }, [])
}

function Banner({ record }: { record: GpConnectBundle }) {
  const p = record.patient
  if (!p) return <Message tone="error" title="This record has no patient" />
  const raw = record.fhir?.entry?.map(e => e.resource as fhir3.Patient | undefined).find(r => r?.resourceType === 'Patient')
  const items: PatientBannerItem[] = []
  if (p.isActive === false) items.push({ id: 'inactive', value: 'Inactive registration', tone: 'warning' })
  if (p.nhsNumberVerified === false) items.push({ id: 'unverified', value: 'NHS number not verified', tone: 'warning' })
  if (p.interpreterRequired) items.push({ id: 'interpreter', value: 'Interpreter required', tone: 'warning' })
  const lines = (values: Array<string | undefined>) => (
    <>{values.filter(Boolean).map((v, i) => <div key={i}>{v}</div>)}</>
  )
  return (
    <PatientBanner
      sticky={false}
      name={{ familyName: p.familyName ?? '', givenName: p.givenName ?? '', title: p.prefix }}
      dateOfBirth={toIsoDate(p.dateOfBirth)}
      dateOfBirthDisplay={p.dateOfBirth && !toIsoDate(p.dateOfBirth) ? p.dateOfBirth : undefined}
      deceased={!!(raw?.deceasedDateTime || raw?.deceasedBoolean)}
      dateOfDeath={raw?.deceasedDateTime?.slice(0, 10)}
      gender={capitalise(p.gender)}
      nhsNumber={p.nhsNumber}
      items={items}
      address={p.address ? { lines: p.address.split(', ') } : null}
      contacts={{ home: p.phone, email: p.email }}
      allergies={bannerAllergies(record)}
      section3={{
        title: 'Registration',
        content: lines([
          p.registeredGpName && `GP: ${p.registeredGpName}`,
          record.practiceOrganisation && `Practice: ${record.practiceOrganisation}`,
          p.preferredBranchSurgery && `Branch: ${p.preferredBranchSurgery}`,
          p.registrationType && `Type: ${p.registrationType}`,
          p.registrationStart && `Registered: ${showDate(p.registrationStart)}`,
        ]),
      }}
      section4={{
        title: 'Contacts and language',
        content: lines([
          p.preferredLanguage && `Language: ${p.preferredLanguage}`,
          ...(p.contacts ?? []).map(c => [c.name, c.relationship && `(${c.relationship})`, c.phone].filter(Boolean).join(' ')),
        ]),
      }}
    />
  )
}

export default function RecordViewer({ record }: { record: GpConnectBundle }) {
  useLibraryTheme()
  const [section, setSection] = useState<DomainId>('problems')
  const warnings = useDomainWarnings(record)
  const counts: Record<DomainId, number> = {
    problems: record.problems.length,
    consultations: record.consultations.length,
    medications: record.medications.length,
    allergies: record.allergies.length,
    immunisations: record.immunisations.length,
    'coded-data': record.codedData.length,
    investigations: record.investigations.length,
    documents: record.documents.length,
    'diary-entries': record.diaryEntries.length,
    referrals: record.referrals.length,
    'supporting-resources': record.practitioners.length + record.organisations.length + record.healthcareServices.length + record.locations.length + record.fhirMedications.length,
    lists: record.lists.length,
  }
  const Section = SECTIONS[section]
  const warning = warnings[section]

  return (
    <ClinicalLocaleProvider region="GB">
      <MarkContext.Provider value={markSource(record)}>
      <div className="cui-root rv">
        <div className="rv-banner" data-tour="rv-banner"><Banner record={record} /></div>
        <div className="rv-body">
          <div className="rv-nav" data-tour="rv-nav">
          <SideNav
            label="Record sections"
            current={section}
            onSelect={id => setSection(id as DomainId)}
            groups={[{ id: 'record', items: DOMAINS.map(d => ({ id: d.id, label: d.label, count: counts[d.id] })) }]}
          />
          </div>
          <div className="rv-content" data-tour="rv-content">
            <Stack gap={3}>
              <PageHeader title={DOMAIN_MAP[section].label} />
              {record.operationIssues?.map((issue, i) => (
                <Message
                  key={i}
                  tone={issue.severity === 'error' || issue.severity === 'fatal' ? 'error' : 'warning'}
                  title={issue.detailText ?? 'The record was returned with an issue'}
                >
                  {issue.diagnostics}
                </Message>
              ))}
              {warning && <Message tone="warning" title={WARNINGS[warning.code] ?? warning.code}>{warning.note}</Message>}
              {/* Keyed so tabs and open rows reset when the section or patient changes. */}
              <Section key={`${section}-${record.patient?.id}`} record={record} />
            </Stack>
          </div>
        </div>
      </div>
      </MarkContext.Provider>
    </ClinicalLocaleProvider>
  )
}
