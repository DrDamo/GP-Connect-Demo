import { Panel } from '@clinical-cui/react'
import type { GpConnectBundle, GpConnectConsultationItem, GpConnectMedication, GpConnectProblem, GpConnectAllergy } from '../fhir/types'
import { capitalise, prescriptionGroup, type PrescriptionGroup } from './adapters'
import { column, dateColumn, showDate } from './columns'
import { Facts, Notes, Records, TabbedRecords } from './common'
import { describe } from './describe'

export function Problems({ record }: { record: GpConnectBundle }) {
  const active = record.problems.filter(p => p.clinicalStatus === 'active')
  const past = record.problems.filter(p => p.clinicalStatus !== 'active')
  const table = (caption: string, rows: GpConnectProblem[]) => (
    <Records<GpConnectProblem>
      caption={caption}
      noun="problems"
      rows={rows}
      title={p => p.problem}
      mark={p => ({ ids: [p.id], codes: [p.snomedCode], notForPfs: p.notForPfs, text: p.problem })}
      columns={[
        column('problem', 'Problem', p => p.problem, { isRowKey: true }),
        column('status', 'Status', p => capitalise(p.clinicalStatus)),
        column('significance', 'Significance', p => capitalise(p.significance)),
        dateColumn('start', 'Started', p => p.startDate),
        dateColumn('end', 'Ended', p => p.endDate),
      ]}
      detail={p => (
        <>
          <Facts items={[
            ['Status', capitalise(p.clinicalStatus)], ['Significance', capitalise(p.significance)],
            ['Started', showDate(p.startDate)], ['Ended', showDate(p.endDate)],
            ['Asserted', showDate(p.assertedDate)], ['Asserted by', p.asserter],
          ]} />
          <Notes title="Notes" notes={p.notes} />
          <Notes title="Related problems" notes={p.relatedProblems.map(r => `${capitalise(r.type)}: ${describe(record, r.targetId)}`)} />
          <Notes title="Linked items" notes={p.linkedItems.map(l => describe(record, l.id, l.description))} />
        </>
      )}
    />
  )
  const major = past.filter(p => p.significance?.toLowerCase() === 'major')
  const minor = past.filter(p => p.significance?.toLowerCase() !== 'major')
  return (
    <TabbedRecords label="Problem groups" tabs={[
      { id: 'active', label: 'Active', count: active.length, content: table('Active problems', active) },
      { id: 'major', label: 'Significant past', count: major.length, content: table('Significant past problems', major) },
      { id: 'minor', label: 'Other past', count: minor.length, content: table('Other past problems', minor) },
    ]} />
  )
}

export function Consultations({ record }: { record: GpConnectBundle }) {
  const line = (item: GpConnectConsultationItem) => item.narrativeText || describe(record, item.resourceId, item.display)
  return (
    <Records<GpConnectBundle['consultations'][number]>
      caption="Consultations"
      noun="consultations"
      rows={record.consultations}
      title={c => [showDate(c.date), c.type].filter(Boolean).join(' · ') || 'Consultation'}
      mark={c => ({ ids: [c.id, c.consultationListId], notForPfs: c.notForPfs })}
      columns={[
        { ...dateColumn<GpConnectBundle['consultations'][number]>('date', 'Date', c => c.date), isRowKey: true },
        column('type', 'Type', c => c.type),
        column('clinician', 'Clinician', c => c.clinician ?? c.recorder),
        column('organisation', 'Organisation', c => c.organisation),
        column('topics', 'Topics', c => c.topics.map(t => t.title ?? t.relatedProblemDisplay).filter(Boolean).join(', ')),
      ]}
      detail={c => (
        <>
          <Facts items={[
            ['Date', showDate(c.date)], ['Type', c.type], ['Clinician', c.clinician], ['Recorded by', c.recorder],
            ['Organisation', c.organisation], ['Location', c.location],
          ]} />
          {c.topics.map(topic => (
            <Panel key={topic.id} title={topic.title ?? topic.relatedProblemDisplay ?? 'Topic'} headingLevel={3}>
              {topic.categories.map(cat => <Notes key={cat.id} title={cat.title ?? 'Entries'} notes={cat.items.map(line)} />)}
              {topic.items.length > 0 && <Notes title="Entries" notes={topic.items.map(line)} />}
            </Panel>
          ))}
        </>
      )}
    />
  )
}

const MEDICATION_GROUPS: Array<[PrescriptionGroup, string]> = [
  ['acute', 'Acute'], ['repeat', 'Repeat'], ['repeat-dispensing', 'Repeat dispensing'],
  ['elsewhere', 'Prescribed elsewhere'], ['other', 'Type not specified'], ['past', 'Past'],
]

export function Medications({ record }: { record: GpConnectBundle }) {
  // Drug names and dose instructions are shown exactly as recorded: the library's
  // MedicationLine re-cases names and expects a structured dose.
  const table = (caption: string, rows: GpConnectMedication[]) => (
    <Records<GpConnectMedication>
      caption={caption}
      noun="medications"
      rows={rows}
      title={m => m.drugName}
      mark={m => ({ ids: [m.id, ...m.medicationRequestIds], codes: [m.snomedCode], notForPfs: m.notForPfs, text: m.drugName })}
      columns={[
        column('drug', 'Drug', m => <strong>{m.drugName}</strong>, { isRowKey: true, getValue: m => m.drugName }),
        column('dose', 'Dose instruction', m => m.dosageInstruction),
        column('quantity', 'Quantity', m => m.prescribedQuantity),
        column('status', 'Status', m => capitalise(m.status)),
        dateColumn('start', 'Started', m => m.startDate),
        dateColumn('issued', 'Last issued', m => m.lastIssuedDate),
      ]}
      detail={m => (
        <>
          <Facts items={[
            ['Dose instruction', m.dosageInstruction], ['Status', capitalise(m.status)], ['Type', capitalise(m.prescriptionType)],
            ['Quantity', m.prescribedQuantity], ['Supply duration', m.expectedSupplyDuration], ['Route', m.route], ['Site', m.site],
            ['Started', showDate(m.startDate)], ['Ended', showDate(m.endDate)], ['Review date', showDate(m.reviewDate)],
            ['Authorisation expires', showDate(m.authorisationExpiryDate)], ['Repeats allowed', m.numberOfRepeatsAllowed],
            ['Issued so far', m.numberOfIssued], ['Prescriber', m.prescriber], ['Recorded by', m.recorder],
            ['Organisation', m.prescriberOrganisation], ['Patient instructions', m.patientInstructions],
            ['Pharmacy instructions', m.pharmacyInstructions], ['Status reason', m.statusReason],
            ['Status changed', showDate(m.statusChangeDate)], ['Additional information', m.additionalInformation],
          ]} />
          {m.issues.length > 0 && (
            <Panel title="Issues" headingLevel={3} count={m.issues.length}>
              <Records<GpConnectMedication['issues'][number]>
                caption="Issues"
                mark={i => ({ ids: [i.id] })}
                noun="issues"
                rows={m.issues}
                columns={[
                  { ...dateColumn<GpConnectMedication['issues'][number]>('date', 'Issued', i => i.issueDate ?? i.startDate), isRowKey: true },
                  column('quantity', 'Quantity', i => i.quantity),
                  column('duration', 'Duration', i => i.supplyDuration),
                  column('dose', 'Dose instruction', i => i.dosageInstruction),
                  column('status', 'Status', i => capitalise(i.status)),
                ]}
              />
            </Panel>
          )}
        </>
      )}
    />
  )
  return (
    <TabbedRecords label="Medication groups" tabs={MEDICATION_GROUPS.map(([id, label]) => {
      const rows = record.medications.filter(m => prescriptionGroup(m) === id)
      return { id, label, count: rows.length, content: table(`${label} medications`, rows) }
    }).filter(t => t.id !== 'other' || t.count > 0)} />
  )
}

export function Allergies({ record }: { record: GpConnectBundle }) {
  const table = (caption: string, rows: GpConnectAllergy[]) => (
    <Records<GpConnectAllergy>
      caption={caption}
      noun="allergy records"
      rows={rows}
      title={a => a.causativeAgent}
      mark={a => ({ ids: [a.id], codes: [a.snomedCode], notForPfs: a.notForPfs, received: a.isTransferDegraded, text: a.causativeAgent })}
      columns={[
        column('agent', 'Causative agent', a => <strong>{a.causativeAgent}</strong>, { isRowKey: true, getValue: a => a.causativeAgent }),
        column('reaction', 'Reaction', a => a.reaction),
        column('criticality', 'Criticality', a => capitalise(a.criticality)),
        column('category', 'Category', a => capitalise(a.category)),
        dateColumn('asserted', 'Asserted', a => a.dateRecorded),
        column('status', 'Status', a => capitalise(a.status)),
      ]}
      detail={a => (
        <>
          <Facts items={[
            ['Reaction', a.reaction], ['Criticality', capitalise(a.criticality)], ['Category', capitalise(a.category)],
            ['Status', capitalise(a.status)], ['Verification', capitalise(a.verificationStatus)], ['Onset', showDate(a.onsetDate)],
            ['Asserted', showDate(a.dateRecorded)], ['Recorded by', a.recorder], ['Asserted by', a.asserter],
            ['Ended', showDate(a.endDate)], ['Reason ended', a.endReason],
          ]} />
          <Notes title="Notes" notes={a.notes.map(n => [n.text, n.author, showDate(n.time)].filter(Boolean).join(' · '))} />
        </>
      )}
    />
  )
  const active = record.allergies.filter(a => a.status === 'active')
  const ended = record.allergies.filter(a => a.status !== 'active')
  return (
    <TabbedRecords label="Allergy groups" tabs={[
      { id: 'active', label: 'Active', count: active.length, content: table('Active allergies', active) },
      { id: 'ended', label: 'Ended', count: ended.length, content: table('Ended allergies', ended) },
    ]} />
  )
}
