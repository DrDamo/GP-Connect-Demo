import { useState, useRef, useEffect } from 'react'
import { useOnboarding } from './OnboardingContext'
import { FEATURE_TUTORIALS, PAGE_TOURS, type FeatureTutorial, type PageId } from './tourDefinitions'
import { targetElement } from './placement'

interface Props {
  currentTab: PageId
  onOpenGuide: () => void
}

export function HelpMenu({ currentTab, onOpenGuide }: Props) {
  // The feature tutorials on screen when the menu was opened; null while closed.
  const [features, setFeatures] = useState<FeatureTutorial[] | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const { restartTour } = useOnboarding()
  const open = features !== null
  const pageTour = PAGE_TOURS[currentTab]

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setFeatures(null)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [open])

  const toggle = () => setFeatures(open
    ? null
    : FEATURE_TUTORIALS.filter(f => f.pages.includes(currentTab) && targetElement(f.trigger)))

  const item = 'w-full text-left px-3 py-2 text-xs hover:bg-nhs-grey-5 dark:hover:bg-raised'
  const start = (id: string) => { setFeatures(null); restartTour(id) }

  return (
    <div className="relative" ref={ref} data-tour="header-help">
      <button
        onClick={toggle}
        className="text-white opacity-70 hover:opacity-100 border border-white/40 hover:border-white/80 p-1.5 rounded transition-all"
        title="Help"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.451.999-1.451 1.827v.5m.75 3h.008v.008h-.008V16.5zM21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      </button>
      {features && (
        <div className="absolute right-0 top-full mt-1 w-64 bg-white dark:bg-canvas text-nhs-grey-1 dark:text-ink rounded-lg shadow-xl border border-nhs-grey-4 dark:border-line py-1 z-50">
          <button onClick={() => start(pageTour.id)} className={item}>Restart tour: {pageTour.label}</button>
          {features.map(f => (
            <button key={f.id} onClick={() => start(f.id)} className={item}>Tutorial: {f.label}</button>
          ))}
          <button onClick={() => { setFeatures(null); onOpenGuide() }} className={`${item} border-t border-nhs-grey-4 dark:border-line`}>
            Open App Guide
          </button>
        </div>
      )}
    </div>
  )
}
