import { useContext } from 'react'
import { MarkContext, originsOf, tagsFor, type Mark } from './marks'

export function Markers({ mark }: { mark: Mark }) {
  const tags = tagsFor(mark, useContext(MarkContext))
  return <>{tags.map(t => <span key={t.label} className={`rv-tag rv-tag--${t.tone}`} title={t.title}>{t.label}</span>)}</>
}

/** For the side panel: the markers, and each original coding in words. */
export function MarkDetail({ mark }: { mark: Mark }) {
  const source = useContext(MarkContext)
  if (!tagsFor(mark, source).length) return null
  return (
    <div>
      <div><Markers mark={mark} /></div>
      {originsOf(mark, source).map(o => (
        <div key={`${o.originalCode}|${o.originalTerm}`} className="rv-note">
          Transfer-degraded from SNOMED CT {o.originalCode}{o.originalTerm ? `: ${o.originalTerm}` : ''}
        </div>
      ))}
    </div>
  )
}
