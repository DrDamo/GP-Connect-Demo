import { useDegradeOrigin } from './degradeContext'
import { Fragment, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type React from 'react'
import { SNOMED_SYSTEM } from '../../fhir/snomedDegrade'
import { useAnchoredDropdown } from '../../hooks/useAnchoredDropdown'
import type { CodeStatus } from '../../fhir/types'
import { ViewFhirContext } from './viewFhirContext'
import { ViewFhirLink } from './ViewFhirLink'

export interface DomainColumn<T> {
  label: string
  className?: string
  render: (item: T) => React.ReactNode
}

const STATUS_CLASSES: Record<string, string> = {
  active:             'bg-green-100 text-green-800 border-green-300',
  confirmed:          'bg-green-100 text-green-800 border-green-300',
  completed:          'bg-nhs-grey-5 text-nhs-grey-2 border-nhs-grey-4',
  resolved:           'bg-nhs-grey-5 text-nhs-grey-2 border-nhs-grey-4',
  inactive:           'bg-nhs-grey-5 text-nhs-grey-2 border-nhs-grey-4',
  cancelled:          'bg-red-100 text-red-800 border-red-300',
  'entered-in-error': 'bg-red-100 text-red-800 border-red-300',
  stat:               'bg-red-100 text-red-800 border-red-300',
  draft:              'bg-blue-100 text-blue-800 border-blue-300',
  intended:           'bg-blue-100 text-blue-800 border-blue-300',
  'not-done':         'bg-yellow-100 text-yellow-800 border-yellow-300',
  'on-hold':          'bg-yellow-100 text-yellow-800 border-yellow-300',
  urgent:             'bg-orange-100 text-orange-800 border-orange-300',
  asap:               'bg-orange-100 text-orange-800 border-orange-300',
}

const FALLBACK_CLASS = 'bg-nhs-grey-5 text-nhs-grey-2 border-nhs-grey-4'

export function StatusBadge({ value }: { value: string }) {
  const key = value.toLowerCase()
  const cls = STATUS_CLASSES[key] ?? FALLBACK_CLASS
  const label = value.charAt(0).toUpperCase() + value.slice(1)
  return (
    <span className={`inline-block px-2 py-0.5 text-xs font-semibold rounded border ${cls}`}>
      {label}
    </span>
  )
}

// Tags any item carrying a NOPAT security label (see src/fhir/utils.ts hasNopatSecurity) —
// shown wherever the record was withheld from patient-facing services.
export function NotForPfsBadge() {
  return (
    <span
      className="inline-block px-2 py-0.5 text-xs font-semibold rounded border bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-700"
      title="Tagged with a NOPAT security label — withheld from patient-facing services"
    >
      Not for PFS
    </span>
  )
}

// "Inactive"/"Withdrawn"/"Not DM+D" tag for a SNOMED CT or dm+d coding —
// status comes from bundle.snomedStatus (populated after load, see
// checkSnomedStatuses in src/fhir/snomedDegrade.ts). This is purely a UI tag:
// an inactive concept is still a valid, real one and is never
// transfer-degraded (see DegradeBadge below, which is existence-only).
// `notDmd` (medication codes only) takes precedence — it means the code
// isn't a dm+d product at all, which makes inactive/withdrawn status
// meaningless. `withdrawn` is a dm+d-specific refinement of `inactive` — set
// when a medication's AMP has a discontinued prescribing/availability status
// — and takes precedence over the generic "Inactive" label.
export function CodeStatusBadge({ status }: { status?: CodeStatus }) {
  if (status?.notDmd) {
    return (
      <span
        className="inline-block ml-1.5 px-2 py-0.5 text-xs font-semibold rounded border bg-red-100 text-red-800 border-red-300 dark:bg-bad-bg dark:text-bad dark:border-bad-line"
        title="This code is not a member of the dm+d VMP/AMP ValueSet — not a genuine dm+d product code"
      >
        Not DM+D
      </span>
    )
  }
  if (!status?.inactive) return null
  return status.withdrawn ? (
    <span
      className="inline-block ml-1.5 px-2 py-0.5 text-xs font-semibold rounded border bg-red-100 text-red-800 border-red-300 dark:bg-bad-bg dark:text-bad dark:border-bad-line"
      title="This medication's AMP has a discontinued prescribing/availability status"
    >
      Withdrawn
    </span>
  ) : (
    <span
      className="inline-block ml-1.5 px-2 py-0.5 text-xs font-semibold rounded border bg-nhs-grey-5 text-nhs-grey-2 border-nhs-grey-4 dark:bg-raised dark:text-ink-2 dark:border-line-strong"
      title="This code is marked inactive on the terminology server"
    >
      Inactive
    </span>
  )
}

// Amber "Degrade" tag — matches the pre-existing badge used elsewhere for
// GP2GP records that arrived already degraded (see CodedDataView.tsx /
// InvestigationsView.tsx), reused here for codes THIS app degraded on
// import. Hovering it reveals the original coding; positioned via a portal
// (position: fixed, viewport coordinates from useAnchoredDropdown) so it
// isn't clipped by an ancestor with overflow:hidden/auto — a plain
// `position: absolute` tooltip was getting cut off inside scrollable panels.
function DegradeBadge({ originalCode, originalTerm }: { originalCode: string; originalTerm: string }) {
  const [hovered, setHovered] = useState(false)
  const anchorRef = useRef<HTMLSpanElement>(null)
  const pos = useAnchoredDropdown(anchorRef, hovered)

  return (
    <>
      <span
        ref={anchorRef}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        className="inline-block ml-1.5 cursor-help text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 border border-amber-200 font-medium leading-none align-middle"
      >
        Degrade
      </span>
      {hovered && pos && createPortal(
        <div
          style={{ position: 'fixed', top: pos.top, left: pos.left }}
          className="pointer-events-none z-50 w-80 rounded-md border border-nhs-grey-4 bg-white p-2.5 text-xs font-normal leading-snug text-nhs-grey-1 shadow-lg dark:border-line-strong dark:bg-surface dark:text-ink"
        >
          <span className="block font-semibold text-nhs-grey-1 dark:text-ink">Original coding, before conversion</span>
          <span className="mt-1 block">This SNOMED CT code could not be verified against the terminology server, so it was converted to a transfer-degraded coding:</span>
          <pre className="mt-1.5 whitespace-pre-wrap rounded border border-nhs-grey-4 bg-nhs-grey-5 p-1.5 font-mono text-[11px] text-nhs-grey-1 dark:border-line-strong dark:bg-canvas dark:text-ink">
{JSON.stringify({ system: SNOMED_SYSTEM, code: originalCode, display: originalTerm }, null, 2)}
          </pre>
        </div>,
        document.body
      )}
    </>
  )
}

// Renders a display string plain (same colour as everything else), with a
// "Degrade" tag alongside it when this app converted its code — lets users tell
// a converted code apart from one that was always this way, and recover the
// original code via the tag's hover tooltip. `id` is the resource the term
// came from.
export function DegradedTermText({ id, text }: { id?: string; text?: string }) {
  const origin = useDegradeOrigin(id, text)
  if (!origin) return <>{text}</>
  return (
    <>
      {origin.term}
      <DegradeBadge originalCode={origin.originalCode} originalTerm={origin.term} />
    </>
  )
}

// Flattens a possibly-nested item list (via getChildren) into a single array
// — used only to check for cross-row concerns (like the NOPAT column) that
// must account for every row that could ever render, not just the top level.
function collectWithDescendants<T>(items: T[], getChildren?: (item: T) => T[] | undefined): T[] {
  if (!getChildren) return items
  const all: T[] = []
  const visit = (list: T[]) => {
    for (const item of list) {
      all.push(item)
      const children = getChildren(item)
      if (children?.length) visit(children)
    }
  }
  visit(items)
  return all
}

export function DomainTable<T extends { id: string; notForPfs?: boolean }>({
  columns,
  items,
  selectedId,
  onSelect,
  emptyMessage = 'No records found',
  expandedContent,
  getChildren,
  treeColumnIndex = 0,
  forceExpandIds,
}: {
  columns: DomainColumn<T>[]
  items: T[]
  selectedId?: string
  onSelect?: (id: string) => void
  emptyMessage?: string
  expandedContent?: (item: T) => React.ReactNode
  /** Returns an item's children (e.g. EMIS/TPP grouped/combined/evolved problems). When
   * supplied, `items` should be top-level (root) entries only — children are rendered
   * nested underneath, indented, behind a collapsed-by-default toggle. */
  getChildren?: (item: T) => T[] | undefined
  /** Column index (into `columns`, before any auto-added NOPAT column) that carries the
   * tree toggle and indentation for nested rows. Defaults to the first column. */
  treeColumnIndex?: number
  /** Parent ids to force open (merged into the internal expanded-tree state whenever this
   * changes) — lets a caller navigating to a nested child (e.g. a "Go to item" link onto a
   * grouped/combined/evolved problem) make sure its ancestor row is actually rendered first. */
  forceExpandIds?: string[]
}) {
  const selectedRowRef = useRef<HTMLTableRowElement | null>(null)
  const canViewFhir = !!useContext(ViewFhirContext) && !!onSelect
  const [expandedTreeIds, setExpandedTreeIds] = useState<Set<string>>(() => new Set())
  const toggleTree = (id: string) => setExpandedTreeIds(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  useEffect(() => {
    if (!forceExpandIds || forceExpandIds.length === 0) return
    setExpandedTreeIds(prev => {
      const next = new Set(prev)
      let changed = false
      for (const id of forceExpandIds) {
        if (!next.has(id)) { next.add(id); changed = true }
      }
      return changed ? next : prev
    })
  }, [forceExpandIds])

  // Once per selection. Also watches the tree, as a selected child row only
  // exists after its parents have been expanded.
  const scrolledIdRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!selectedId) scrolledIdRef.current = undefined
    const row = selectedRowRef.current
    if (selectedId && row && scrolledIdRef.current !== selectedId) {
      scrolledIdRef.current = selectedId
      // Stop short of the top by the sticky header's height, or it covers the row.
      const header = row.closest('table')?.tHead
      row.style.scrollMarginTop = `${header?.offsetHeight ?? 0}px`
      row.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [selectedId, expandedTreeIds])

  if (items.length === 0) {
    return (
      <div className="text-center py-10 text-nhs-grey-3">
        <p className="text-sm">{emptyMessage}</p>
      </div>
    )
  }

  // Auto-added to every domain table (rather than each view defining its own)
  // so "Not for PFS" tagging stays consistent — only shown when at least one
  // row actually has it, so tables with no NOPAT items are unaffected.
  const showNotForPfsColumn = collectWithDescendants(items, getChildren).some(item => item.notForPfs)
  const effectiveColumns: DomainColumn<T>[] = [...columns]
  if (showNotForPfsColumn) {
    effectiveColumns.push({ label: '', className: 'w-px whitespace-nowrap', render: item => item.notForPfs ? <NotForPfsBadge /> : null })
  }
  // Always present (filled on the selected row only) so selecting doesn't shift the columns.
  if (canViewFhir) {
    effectiveColumns.push({ label: '', className: 'w-px whitespace-nowrap', render: item => item.id === selectedId ? <ViewFhirLink id={item.id} /> : null })
  }

  const renderRow = (item: T, depth: number): React.ReactNode => {
    const isSelected = item.id === selectedId
    const children = getChildren?.(item)
    const hasChildren = !!children?.length
    const isTreeExpanded = expandedTreeIds.has(item.id)
    return (
      <Fragment key={item.id}>
        <tr
          ref={isSelected ? selectedRowRef : undefined}
          onClick={() => onSelect?.(item.id)}
          className={`transition-colors ${
            isSelected && expandedContent ? '' : 'border-b border-nhs-grey-5'
          } ${
            onSelect ? 'cursor-pointer' : ''
          } ${
            isSelected
              ? 'bg-blue-50'
              : onSelect
                ? 'hover:bg-blue-50'
                : ''
          }`}
        >
          {effectiveColumns.map((col, idx) => (
            <td key={col.label || `col-${idx}`} className={`py-2.5 px-3 text-sm text-nhs-grey-2 ${col.className ?? ''}`}>
              {idx === treeColumnIndex && (depth > 0 || hasChildren) ? (
                <div className="flex items-center gap-1" style={{ paddingLeft: depth * 20 }}>
                  {hasChildren ? (
                    <button
                      onClick={e => { e.stopPropagation(); toggleTree(item.id) }}
                      className="shrink-0 w-4 h-4 flex items-center justify-center text-nhs-grey-3 hover:text-nhs-grey-1"
                      aria-label={isTreeExpanded ? 'Collapse related problems' : 'Expand related problems'}
                      title={isTreeExpanded ? 'Collapse related problems' : `Show ${children!.length} related problem${children!.length !== 1 ? 's' : ''}`}
                    >
                      {isTreeExpanded ? '▾' : '▸'}
                    </button>
                  ) : (
                    <span className="shrink-0 w-4 h-4 flex items-center justify-center text-nhs-grey-4 text-xs">└</span>
                  )}
                  {col.render(item)}
                </div>
              ) : col.render(item)}
            </td>
          ))}
        </tr>
        {isSelected && expandedContent && (
          <tr className="border-b border-nhs-grey-5">
            <td colSpan={effectiveColumns.length} className="px-3 pb-3 pt-0">
              {expandedContent(item)}
            </td>
          </tr>
        )}
        {hasChildren && isTreeExpanded && children!.map(child => renderRow(child, depth + 1))}
      </Fragment>
    )
  }

  return (
    <div className="border border-nhs-grey-5 rounded-lg">
      <table className="w-full text-left border-separate border-spacing-0">
        <thead className="sticky -top-4 z-10">
          <tr className="bg-nhs-grey-5 text-xs font-semibold text-nhs-grey-2 uppercase tracking-wide">
            {effectiveColumns.map((col, idx) => (
              <th
                key={col.label || `col-${idx}`}
                className={`bg-nhs-grey-5 pt-6 pb-2 px-3 ${idx === 0 ? 'rounded-tl-lg' : ''} ${idx === effectiveColumns.length - 1 ? 'rounded-tr-lg' : ''} ${col.className ?? ''}`}
              >
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map(item => renderRow(item, 0))}
        </tbody>
      </table>
    </div>
  )
}
