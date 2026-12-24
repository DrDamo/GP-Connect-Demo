import type { ReactNode } from 'react'
import { formatShortDate, type DataTableColumn } from '@clinical-cui/react'
import { dateSortKey, toIsoDate } from './adapters'

/** dd-Mmm-yyyy for a full date; partial dates stay as recorded. */
export function showDate(text: string | undefined): string {
  const iso = toIsoDate(text)
  return iso ? formatShortDate(iso) : (text ?? '')
}

export function dateColumn<T>(id: string, title: string, get: (row: T) => string | undefined): DataTableColumn<T> {
  return { id, title, dataType: 'date', getValue: r => dateSortKey(get(r)), render: r => showDate(get(r)) }
}

export function column<T>(id: string, title: string, get: (row: T) => ReactNode, extra?: Partial<DataTableColumn<T>>): DataTableColumn<T> {
  return { id, title, getValue: r => { const v = get(r); return typeof v === 'string' || typeof v === 'number' ? v : null }, render: get, ...extra }
}
