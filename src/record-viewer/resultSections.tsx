import { Panel } from '@clinical-cui/react'
import type { GpConnectBundle } from '../fhir/types'
import { formatCodedDataValue } from '../fhir/utils'
import { capitalise, trends, type TrendReading } from './adapters'
import { Markers } from './markers'
import { markSource, tagsFor } from './marks'
import { column, dateColumn, showDate } from './columns'
import { Facts, Notes, Records, TabbedRecords, Trends } from './common'

export function Immunisations({ record }: { record: GpConnectBundle }) {
  const status = (i: GpConnectBundle['immunisations'][number]) =>
    i.entryType === 'observation' ? 'Related entry (not a vaccination)' : i.notGiven ? 'Not given' : capitalise(i.status)
  return (
    <Records<GpConnectBundle['immunisations'][number]>
      caption="Immunisations"
      noun="immunisations"
      rows={record.immunisations}
      title={i => i.vaccine}
      mark={i => ({ ids: [i.id], codes: [i.vaccinationProcedureCode, i.vaccineCodeSnomed], notForPfs: i.notForPfs, text: i.vaccine })}
      columns={[
        column('vaccine', 'Vaccine', i => i.vaccine, { isRowKey: true }),
        column('status', 'Status', status),
        dateColumn('given', 'Date given', i => i.dateGiven),
        column('site', 'Site', i => i.siteDisplay ?? i.site),
        column('route', 'Route', i => i.route),
        column('batch', 'Batch', i => i.batchNumber),
      ]}
      detail={i => (
        <>
          <Facts items={[
            ['Status', status(i)], ['Date given', showDate(i.dateGiven)], ['Date recorded', showDate(i.dateRecorded)],
            ['Procedure', i.vaccinationProcedureDisplay], ['Product', i.vaccineCodeDisplay],
            ['Target diseases', i.targetDiseases?.map(t => t.term).join(', ')], ['Site', i.siteDisplay ?? i.site],
            ['Route', i.route], ['Batch', i.batchNumber], ['Expires', showDate(i.expirationDate)],
            ['Given by', i.administeringPractitioner], ['Entered by', i.enteringPractitioner], ['Location', i.locationName],
            [i.explanationIsReasonNotGiven ? 'Reason not given' : 'Reason', i.explanationText ?? i.explanationDisplay],
          ]} />
          <Notes title="Notes" notes={i.notes} />
        </>
      )}
    />
  )
}

export function CodedData({ record }: { record: GpConnectBundle }) {
  const source = markSource(record)
  const flags = (c: GpConnectBundle['codedData'][number]) =>
    tagsFor({ ids: [c.id], notForPfs: c.notForPfs, received: c.isTransferDegraded }, source).map(t => t.label)
  const readings: TrendReading[] = record.codedData.flatMap(c =>
    c.components?.length
      ? c.components.map(p => ({ name: `${c.description}: ${p.name}`, value: p.value, unit: p.unit, date: c.date, flags: flags(c) }))
      : [{ name: c.description, value: c.value, unit: c.unit, date: c.date, flags: flags(c) }])
  const series = trends(readings)
  return (
    <TabbedRecords label="Coded data views" tabs={[
      {
        id: 'entries', label: 'Entries', count: record.codedData.length,
        content: (
          <Records<GpConnectBundle['codedData'][number]>
            caption="Coded data"
            noun="entries"
            rows={record.codedData}
            title={c => c.description}
            mark={c => ({ ids: [c.id], codes: [c.snomedCode], notForPfs: c.notForPfs, received: c.isTransferDegraded, text: c.description })}
            columns={[
              dateColumn('date', 'Date', c => c.date),
              column('description', 'Description', c => c.description, { isRowKey: true }),
              column('value', 'Value', c => formatCodedDataValue(c)),
              column('interpretation', 'Interpretation', c => c.interpretation),
              column('comment', 'Comment', c => c.comment),
            ]}
            detail={c => (
              <>
                <Facts items={[
                  ['Date', showDate(c.date)], ['Value', formatCodedDataValue(c)], ['Interpretation', c.interpretation],
                  ['Category', c.category], ['Comment', c.comment], ['Performer', c.performer], ['Organisation', c.organisation],
                ]} />
                <Notes title="Components" notes={(c.components ?? []).map(p => [p.name, p.value, p.unit].filter(Boolean).join(' '))} />
                <Notes title="Template entries" notes={(c.group?.members ?? []).map(m => [m.description, m.value].filter(Boolean).join(': '))} />
              </>
            )}
          />
        ),
      },
      { id: 'trends', label: 'Trends', count: series.length, content: <Trends trends={series} /> },
    ]} />
  )
}

export function Investigations({ record }: { record: GpConnectBundle }) {
  const series = trends(record.investigations.flatMap(inv =>
    inv.results.map(r => ({
      name: r.name, value: r.value, unit: r.unit, date: inv.date,
      flags: tagsFor({ ids: [r.id], notForPfs: inv.notForPfs, received: r.isTransferDegraded }, markSource(record)).map(t => t.label),
    }))))
  return (
    <TabbedRecords label="Investigation views" tabs={[
      {
        id: 'reports', label: 'Reports', count: record.investigations.length,
        content: (
          <Records<GpConnectBundle['investigations'][number]>
            caption="Investigation reports"
            noun="reports"
            rows={record.investigations}
            title={i => i.name}
            mark={i => ({
              ids: [i.id, i.procedureRequest?.id, ...i.results.map(r => r.id), ...i.testGroups.map(g => g.id)],
              codes: [i.snomedCode],
              notForPfs: i.notForPfs,
              received: i.results.some(r => r.isTransferDegraded) || i.testGroups.some(g => g.isTransferDegraded),
              text: i.name,
            })}
            columns={[
              dateColumn('date', 'Date', i => i.date),
              column('name', 'Investigation', i => i.name, { isRowKey: true }),
              column('status', 'Status', i => capitalise(i.status)),
              column('performer', 'Requestor', i => i.performer),
              column('comment', 'Filing comment', i => i.filingComment),
            ]}
            detail={inv => {
              const specimens = [...(inv.specimens ?? []), ...inv.testGroups.flatMap(g => (g.specimen ? [g.specimen] : []))]
              const grouped = new Set(inv.testGroups.flatMap(g => g.results.map(r => r.id)))
              const groups = [
                ...inv.testGroups,
                { id: `${inv.id}-ungrouped`, name: 'Results', comment: undefined, results: inv.results.filter(r => !grouped.has(r.id)) },
              ].filter(g => g.results.length || g.comment)
              return (
                <>
                  <Facts items={[
                    ['Date', showDate(inv.date)], ['Status', capitalise(inv.status)], ['Category', inv.category],
                    ['Requestor', inv.performer], ['Test requested', inv.procedureRequest?.name],
                    ['Filing comment', inv.filingComment], ['Filed by', inv.filingCommentPerformer],
                  ]} />
                  <Notes title="Report comments" notes={(inv.resultComments ?? []).map(c => c.text)} />
                  {groups.map(g => (
                    <Panel key={g.id} title={<>{g.name}<Markers mark={{ ids: [g.id], received: 'isTransferDegraded' in g && !!g.isTransferDegraded }} /></>} headingLevel={3} subtitle={g.comment}>
                      {g.results.length > 0 && (
                        <Records<GpConnectBundle['investigations'][number]['results'][number]>
                          caption={g.name}
                          mark={r => ({ ids: [r.id], codes: [r.snomedCode], received: r.isTransferDegraded, text: r.name })}
                          noun="results"
                          rows={g.results}
                          columns={[
                            column('name', 'Test', r => r.name, { isRowKey: true }),
                            column('value', 'Result', r => r.components?.length
                              ? r.components.map(p => [p.name, p.value, p.unit].filter(Boolean).join(' ')).join('; ')
                              : [r.isApproximate ? 'Approximately' : '', r.value, r.unit].filter(Boolean).join(' ')),
                            column('range', 'Reference range', r => r.referenceRange),
                            column('interpretation', 'Interpretation', r => r.interpretation),
                            column('comment', 'Comment', r => r.comment),
                          ]}
                        />
                      )}
                    </Panel>
                  ))}
                  <Notes title="Specimens" notes={specimens.map(s => [s.type, s.collectedDateTime && `collected ${showDate(s.collectedDateTime)}`, s.note].filter(Boolean).join(' · '))} />
                </>
              )
            }}
          />
        ),
      },
      { id: 'trends', label: 'Trends', count: series.length, content: <Trends trends={series} /> },
    ]} />
  )
}
