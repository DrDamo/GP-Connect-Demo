import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useOnboarding } from './OnboardingContext'
import { FEATURE_TUTORIALS, PAGE_TOURS, type FeatureTutorial, type PageId } from './tourDefinitions'
import { placeCard } from './placement'

/** How long the pointer must rest on a feature before it is offered. */
const DWELL_MS = 1200
/** Quiet time after an answer, so offers don't arrive back to back. */
const COOLDOWN_MS = 20_000

interface Offer {
  feature: FeatureTutorial
  page: PageId
  element: HTMLElement
}

/** Asks "Do you want a tutorial for this feature?" over the part being used.
 *  Waits until the page's own tour has been dealt with. */
export function FeaturePrompt({ page, blocked }: { page: PageId; blocked: boolean }) {
  const { ready, activeTour, isTourDone, isTourSnoozed, snooze, dismiss, startTour } = useOnboarding()
  const [pending, setOffer] = useState<Offer | null>(null)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const quietUntilRef = useRef(0)

  const pageTour = PAGE_TOURS[page].id
  const enabled = ready && !blocked && !activeTour && (isTourDone(pageTour) || isTourSnoozed(pageTour))
  const offer = enabled && pending?.page === page ? pending : null

  useEffect(() => {
    if (!enabled || offer) return
    let timer = 0
    let watching: HTMLElement | null = null
    const stop = () => { window.clearTimeout(timer); watching = null }

    /** The innermost part under the pointer that still has a tutorial to offer. */
    const find = (from: Element) => {
      for (let el = from.closest<HTMLElement>('[data-tour]'); el; el = el.parentElement?.closest<HTMLElement>('[data-tour]') ?? null) {
        const feature = FEATURE_TUTORIALS.find(f =>
          f.trigger === el!.dataset.tour && f.pages.includes(page) && !isTourDone(f.id) && !isTourSnoozed(f.id))
        if (feature) return { feature, element: el }
      }
      return null
    }

    const onOver = (e: MouseEvent) => {
      const found = find(e.target as Element)
      if (!found) { stop(); return }
      if (found.element === watching) return
      stop()
      watching = found.element
      timer = window.setTimeout(() => {
        // Never on top of a dialog.
        if (!found.element.isConnected || document.querySelector('[aria-modal="true"], .fixed.inset-0')) return
        setPosition(null)
        setOffer({ ...found, page })
      }, Math.max(DWELL_MS, quietUntilRef.current - Date.now()))
    }

    document.addEventListener('mouseover', onOver)
    document.documentElement.addEventListener('mouseleave', stop)
    return () => {
      stop()
      document.removeEventListener('mouseover', onOver)
      document.documentElement.removeEventListener('mouseleave', stop)
    }
  }, [enabled, offer, page, isTourDone, isTourSnoozed])

  const answer = (choice: 'never' | 'later' | 'yes') => {
    if (!offer) return
    quietUntilRef.current = Date.now() + COOLDOWN_MS
    if (choice === 'never') dismiss(offer.feature.id)
    else if (choice === 'later') snooze(offer.feature.id)
    else startTour(offer.feature.id)
    setOffer(null)
  }

  // Clicking anywhere else counts as "Not this time". The click still goes through.
  useEffect(() => {
    if (!offer) return
    const onDown = (e: MouseEvent) => { if (!cardRef.current?.contains(e.target as Node)) answer('later') }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') answer('later') }
    document.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  })

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!offer || !card) return
    const r = offer.element.getBoundingClientRect()
    const size = { width: card.offsetWidth, height: card.offsetHeight }
    // Below if there is room, else above, else tucked into the top right corner of a large area.
    setPosition(
      r.bottom + size.height + 20 < window.innerHeight ? placeCard(r, size, 'bottom')
        : r.top > size.height + 20 ? placeCard(r, size, 'top')
          : placeCard({ top: r.top, left: r.right - size.width - 12, width: 0, height: 0 }, size, 'bottom'),
    )
  }, [offer])

  if (!offer) return null

  const button = 'text-xs px-2.5 py-1.5 rounded border border-nhs-grey-4 dark:border-line-strong text-nhs-grey-2 dark:text-ink-2 hover:border-nhs-blue hover:text-nhs-blue'

  return createPortal(
    <div
      ref={cardRef}
      role="dialog"
      aria-label={`Tutorial: ${offer.feature.label}`}
      className="fixed z-[950] w-72 bg-white dark:bg-canvas rounded-lg shadow-xl border border-nhs-blue dark:border-accent p-3"
      style={position ?? { top: 0, left: 0, visibility: 'hidden' }}
    >
      <p className="text-[11px] font-semibold text-nhs-blue uppercase tracking-wide">{offer.feature.label}</p>
      <p className="text-sm text-nhs-grey-1 dark:text-ink mt-0.5 mb-3">Do you want a tutorial for this feature?</p>
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => answer('never')} className="text-xs text-nhs-grey-3 dark:text-muted hover:underline">Never</button>
        <div className="flex gap-2">
          <button onClick={() => answer('later')} className={`${button} font-semibold`}>Not this time</button>
          <button onClick={() => answer('yes')} className="text-xs px-2.5 py-1.5 rounded bg-nhs-blue text-white font-medium hover:bg-nhs-dark-blue">Yes please</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
