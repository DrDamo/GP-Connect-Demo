import { Panel, type DataTableColumn } from '@clinical-cui/react'
import type { GpConnectBundle } from '../fhir/types'
import { capitalise } from './adapters'
import { column, dateColumn, showDate } from './columns'
import { Facts, Notes, Records, TabbedRecords } from './common'
import { describe } from './describe'
import { Markers } from './markers'

export function Documents({ record }: { record: GpConnectBundle }) {
  const size = (bytes?: number) => (bytes === undefined ? undefined : bytes < 1024 ? `${bytes} B` : `${Math.round(bytes / 1024)} KB`)
  return (
    <Records<GpConnectBundle['documents'][number]>
      caption="Documents"
      noun="documents"
      rows={record.documents}
      title={d => d.description ?? d.type}
      mark={d => ({ ids: [d.id], notForPfs: d.notForPfs })}
      columns={[
        dateColumn('date', 'Date', d => d.date),
        column('type', 'Type', d => d.type, { isRowKey: true }),
        column('description', 'Description', d => d.description),
        column('author', 'Author', d => d.author),
        column('format', 'Format', d => d.mimeType),
        column('status', 'Status', d => capitalise(d.status)),
      ]}
      detail={d => (
        <Facts items={[
          ['Date', showDate(d.date)], ['Type', d.type], ['Description', d.description], ['File', d.attachmentTitle],
          ['Format', d.mimeType], ['Size', size(d.attachmentSize)], ['Author', d.author], ['Held by', d.custodian],
          ['Status', capitalise(d.status)],
        ]} />
      )}
    />
  )
}

export function DiaryEntries({ record }: { record: GpConnectBundle }) {
  return (
    <Records<GpConnectBundle['diaryEntries'][number]>
      caption="Diary entries"
      noun="diary entries"
      rows={record.diaryEntries}
      title={d => d.description}
      mark={d => ({ ids: [d.id], codes: [d.snomedCode], notForPfs: d.notForPfs, text: d.description })}
      columns={[
        dateColumn('date', 'Recorded', d => d.date),
        column('description', 'Description', d => d.description, { isRowKey: true }),
        dateColumn('due', 'Due', d => d.occurrenceStart),
        column('clinician', 'Clinician', d => d.clinician),
        column('priority', 'Priority', d => capitalise(d.priority)),
        column('status', 'Status', d => capitalise(d.status)),
      ]}
      detail={d => (
        <>
          <Facts items={[
            ['Recorded', showDate(d.date)], ['Due from', showDate(d.occurrenceStart)], ['Due until', showDate(d.occurrenceEnd)],
            ['Clinician', d.clinician], ['Priority', capitalise(d.priority)], ['Intent', capitalise(d.intent)], ['Status', capitalise(d.status)],
          ]} />
          <Notes title="Notes" notes={d.notes.map(n => [n.text, n.author, showDate(n.time)].filter(Boolean).join(' · '))} />
        </>
      )}
    />
  )
}

export function Referrals({ record }: { record: GpConnectBundle }) {
  return (
    <Records<GpConnectBundle['referrals'][number]>
      caption="Referrals"
      noun="referrals"
      rows={record.referrals}
      title={r => r.recipient ?? r.description ?? r.reason ?? 'Referral'}
      mark={r => ({ ids: [r.id], notForPfs: r.notForPfs })}
      columns={[
        dateColumn('date', 'Date', r => r.date),
        column('recipient', 'Referred to', r => r.recipient, { isRowKey: true }),
        column('reason', 'Reason', r => r.reason ?? r.description),
        column('priority', 'Priority', r => capitalise(r.priority)),
        column('status', 'Status', r => capitalise(r.status)),
      ]}
      detail={r => (
        <>
          <Facts items={[
            ['Date', showDate(r.date)], ['Referred to', r.recipient], ['Referred by', r.requester], ['Reason', r.reason],
            ['Description', r.description], ['Priority', capitalise(r.priority)], ['Status', capitalise(r.status)],
          ]} />
          <Notes title="Notes" notes={r.notes} />
          <Notes title="Supporting documents" notes={r.supportingDocs.map(d => [d.title, d.description, showDate(d.date)].filter(Boolean).join(' · '))} />
        </>
      )}
    />
  )
}

export function SupportingResources({ record }: { record: GpConnectBundle }) {
  const orgName = (id?: string) => record.organisations.find(o => o.id === id)?.name
  const role = (id: string) => record.practitionerRoles.filter(r => r.practitionerId === id)
  const tab = <T extends { id: string }>(id: string, label: string, rows: T[], columns: DataTableColumn<T>[]) =>
    ({ id, label, count: rows.length, content: <Records<T> caption={label} noun={label.toLowerCase()} rows={rows} columns={columns} /> })
  return (
    <TabbedRecords label="Resource types" tabs={[
      tab<GpConnectBundle['practitioners'][number]>('practitioners', 'Practitioners', record.practitioners, [
        column('name', 'Name', p => p.name, { isRowKey: true }),
        column('role', 'Role', p => role(p.id).map(r => r.jobRole).filter(Boolean).join(', ')),
        column('org', 'Organisation', p => role(p.id).map(r => orgName(r.organisationId)).filter(Boolean).join(', ')),
        column('sds', 'SDS user ID', p => p.sdsUserId),
      ]),
      tab<GpConnectBundle['organisations'][number]>('organisations', 'Organisations', record.organisations, [
        column('name', 'Name', o => o.name, { isRowKey: true }),
        column('ods', 'ODS code', o => o.odsCode),
        column('phone', 'Phone', o => o.phone),
        column('address', 'Address', o => o.address),
        column('site', 'Main site', o => o.mainLocationName),
      ]),
      tab<GpConnectBundle['healthcareServices'][number]>('services', 'Healthcare services', record.healthcareServices, [
        column('name', 'Name', s => s.name, { isRowKey: true }),
        column('specialty', 'Specialty', s => s.specialty),
        column('provider', 'Provided by', s => orgName(s.providedBy) ?? s.providedBy),
        column('comment', 'Comment', s => s.comment),
      ]),
      tab<GpConnectBundle['locations'][number]>('locations', 'Locations', record.locations, [
        column('name', 'Name', l => l.name, { isRowKey: true }),
        column('address', 'Address', l => l.address),
      ]),
      tab<GpConnectBundle['fhirMedications'][number]>('medications', 'Medication items', record.fhirMedications, [
        column('name', 'Name', m => <>{m.name}<Markers mark={{ codes: [m.snomedCode] }} /></>, { isRowKey: true, getValue: m => m.name }),
        column('code', 'SNOMED CT code', m => m.snomedCode),
      ]),
    ]} />
  )
}

export function Lists({ record }: { record: GpConnectBundle }) {
  return (
    <Records<GpConnectBundle['lists'][number]>
      caption="Lists"
      noun="lists"
      rows={record.lists}
      title={l => l.title ?? 'Untitled list'}
      mark={l => ({ ids: [l.id], notForPfs: l.notForPfs })}
      columns={[
        column('title', 'List', l => l.title, { isRowKey: true }),
        dateColumn('date', 'Date', l => (l.date ? new Date(l.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : undefined)),
        column('status', 'Status', l => capitalise(l.status)),
        column('entries', 'Entries', l => l.entries.length, { dataType: 'integer' }),
        column('empty', 'Why empty', l => l.emptyReason),
      ]}
      detail={l => (
        <>
          <Facts items={[
            ['Status', capitalise(l.status)], ['Ordered by', l.orderedBy], ['Clinical setting', l.clinicalSetting],
            ['Why empty', l.emptyReason], ['Note', l.note],
          ]} />
          {l.entries.length > 0 && (
            <Panel title="Entries" headingLevel={3} count={l.entries.length}>
              <Notes title="Items" notes={l.entries.map(e => [describe(record, e.resourceId, e.display), e.flag, e.deleted && 'Deleted'].filter(Boolean).join(' · '))} />
            </Panel>
          )}
        </>
      )}
    />
  )
}
