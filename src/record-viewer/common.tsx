import { useState, type ReactNode } from 'react'
import {
  DataTable, Drawer, EmptyState, FactList, LineChart, Panel, Stack, Tabs,
  type DataTableColumn,
} from '@clinical-cui/react'
import type { Trend } from './adapters'
import { MarkDetail, Markers } from './markers'
import type { Mark } from './marks'

export function Facts({ items }: { items: Array<[string, ReactNode]> }) {
  const present = items.filter(([, v]) => v !== undefined && v !== null && v !== '')
  return <FactList layout="rows" items={present.map(([label, value]) => ({ label, value }))} />
}

export function Notes({ title, notes }: { title: string; notes: Array<ReactNode> }) {
  if (!notes.length) return null
  return (
    <Panel title={title} headingLevel={3} appearance="section">
      <Stack as="ul" gap={2}>{notes.map((n, i) => <li key={i} className="rv-note">{n}</li>)}</Stack>
    </Panel>
  )
}

/** A library table; selecting a row opens its detail in a drawer. */
export function Records<T extends { id: string }>({ caption, noun, columns, rows, title, detail, empty, mark }: {
  caption: string
  noun: string
  columns: DataTableColumn<NoInfer<T>>[]
  rows: T[]
  title?: (row: NoInfer<T>) => string
  detail?: (row: NoInfer<T>) => ReactNode
  empty?: string
  /** Markers shown beside the row's key column and at the top of its side panel. */
  mark?: (row: NoInfer<T>) => Mark
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  const open = rows.find(r => r.id === openId)
  if (!rows.length) return <EmptyState title={empty ?? `No ${noun} in this record`} />
  return (
    <>
      <DataTable<T>
        caption={caption}
        captionHidden
        rowNoun={noun}
        columns={mark
          ? columns.map(c => (c.isRowKey && c.render ? { ...c, render: (r: T) => <>{c.render!(r)}<Markers mark={mark(r)} /></> } : c))
          : columns}
        rows={rows}
        getRowKey={r => r.id}
        getRowLabel={title}
        selectionMode={detail ? 'single' : 'none'}
        selectedKeys={openId ? [openId] : []}
        onSelectionChange={keys => setOpenId(keys[0] ?? null)}
        onOpenRow={detail ? r => setOpenId(r.id) : undefined}
      />
      {detail && (
        <Drawer open={!!open} onClose={() => setOpenId(null)} title={open ? (title?.(open) ?? caption) : caption} size="lg">
          {open && <Stack gap={4}>{mark && <MarkDetail mark={mark(open)} />}{detail(open)}</Stack>}
        </Drawer>
      )}
    </>
  )
}

export function TabbedRecords({ label, tabs }: { label: string; tabs: Array<{ id: string; label: string; count: number; content: ReactNode }> }) {
  const [chosen, setChosen] = useState<string>()
  const value = tabs.find(t => t.id === chosen)?.id ?? (tabs.find(t => t.count > 0) ?? tabs[0]).id
  return <Tabs label={label} items={tabs} value={value} onChange={setChosen} />
}

export function Trends({ trends }: { trends: Trend[] }) {
  if (!trends.length) return <EmptyState title="No numeric values recorded on two or more dates" />
  return (
    <Stack gap={4}>
      {trends.map(t => (
        <LineChart key={t.id} title={t.name} unit={t.unit} description={t.flags.length ? `Includes entries marked: ${t.flags.join(', ')}` : undefined} showTableToggle series={[{ id: t.id, label: t.name, points: t.points }]} />
      ))}
    </Stack>
  )
}
