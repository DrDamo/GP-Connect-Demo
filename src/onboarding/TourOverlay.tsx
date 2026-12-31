import { useEffect, useLayoutEffect, useState, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useOnboarding } from './OnboardingContext'
import { TOURS, type TourStep } from './tourDefinitions'
import { placeCard, targetElement, type Rect } from './placement'

const PAD = 6
/** How long to wait for a step's target (e.g. a lazily loaded view). */
const WAIT_MS = 2000

export function TourOverlay() {
  const { activeTour, activeStepIndex, nextStep, prevStep, snoozeTour, dismissTour } = useOnboarding()
  const [measured, setMeasured] = useState<{ step: TourStep; rect: Rect } | null>(null)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const backwardsRef = useRef(false)
  const shownRef = useRef<string | null>(null)

  const tour = activeTour ? TOURS[activeTour] : null
  const step = tour ? tour.steps[activeStepIndex] : null
  const rect = measured && measured.step === step ? measured.rect : null

  const measure = useCallback(() => {
    const el = step && targetElement(step.target)
    if (!step || !el) return
    const r = el.getBoundingClientRect()
    setMeasured({ step, rect: { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 } })
  }, [step])

  useEffect(() => {
    setMeasured(null)
    if (!step || !tour) return
    let frame = 0
    const started = performance.now()
    const tryMeasure = () => {
      const el = targetElement(step.target)
      if (el) {
        el.scrollIntoView({ block: 'nearest' })
        shownRef.current = tour.id
        measure()
      } else if (performance.now() - started < WAIT_MS) {
        frame = requestAnimationFrame(tryMeasure)
      } else if (backwardsRef.current && activeStepIndex > 0) {
        prevStep()
      } else if (activeStepIndex === tour.steps.length - 1 && shownRef.current !== tour.id) {
        // Nothing in this tutorial is on screen: don't count it as seen.
        snoozeTour()
      } else {
        nextStep()
      }
    }
    tryMeasure()
    return () => cancelAnimationFrame(frame)
  }, [step, tour, activeStepIndex, measure, nextStep, prevStep, snoozeTour])

  useEffect(() => {
    if (!step) return
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [step, measure])

  useLayoutEffect(() => {
    const card = cardRef.current
    setPosition(rect && card ? placeCard(rect, { width: card.offsetWidth, height: card.offsetHeight }, step?.placement) : null)
  }, [rect, step])

  useEffect(() => {
    if (!tour) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') snoozeTour() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tour, snoozeTour])

  if (!tour || !step || !rect) return null

  const isLast = activeStepIndex === tour.steps.length - 1
  const curtain = 'absolute bg-black/50'
  const secondary = 'text-xs text-nhs-grey-3 dark:text-muted hover:underline'

  return createPortal(
    <div className="fixed inset-0 z-[1000]" role="dialog" aria-modal="true" aria-label={step.title}>
      {/* 4-rect dimmed curtain with a spotlight cutout around the target */}
      <div className={curtain} style={{ top: 0, left: 0, right: 0, height: Math.max(0, rect.top) }} onClick={snoozeTour} />
      <div className={curtain} style={{ top: rect.top + rect.height, left: 0, right: 0, bottom: 0 }} onClick={snoozeTour} />
      <div className={curtain} style={{ top: rect.top, left: 0, width: Math.max(0, rect.left), height: rect.height }} onClick={snoozeTour} />
      <div className={curtain} style={{ top: rect.top, left: rect.left + rect.width, right: 0, height: rect.height }} onClick={snoozeTour} />
      <div
        className="absolute rounded-lg ring-2 ring-nhs-blue pointer-events-none"
        style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
      />

      <div
        ref={cardRef}
        className="absolute w-80 bg-white dark:bg-canvas rounded-lg shadow-xl border border-nhs-grey-4 dark:border-line p-4"
        style={position ?? { top: 0, left: 0, visibility: 'hidden' }}
      >
        {tour.steps.length > 1 && (
          <p className="text-[11px] font-semibold text-nhs-blue uppercase tracking-wide mb-1">
            Step {activeStepIndex + 1} of {tour.steps.length}
          </p>
        )}
        <h4 className="text-sm font-semibold text-nhs-grey-1 dark:text-ink mb-1">{step.title}</h4>
        <p className="text-xs text-nhs-grey-2 dark:text-ink-2 leading-relaxed mb-3">{step.body}</p>
        <div className="flex items-center justify-end gap-2">
          {activeStepIndex > 0 && (
            <button
              onClick={() => { backwardsRef.current = true; prevStep() }}
              className="text-xs px-2.5 py-1.5 rounded border border-nhs-grey-4 dark:border-line-strong text-nhs-grey-2 dark:text-ink-2 hover:border-nhs-blue hover:text-nhs-blue"
            >
              Back
            </button>
          )}
          <button
            onClick={() => { backwardsRef.current = false; nextStep() }}
            className="text-xs px-2.5 py-1.5 rounded bg-nhs-blue text-white font-medium hover:bg-nhs-dark-blue"
          >
            {isLast ? 'Done' : 'Next'}
          </button>
        </div>
        <div className="flex items-center justify-between mt-3 pt-2 border-t border-nhs-grey-4 dark:border-line">
          <button onClick={dismissTour} className={secondary}>Dismiss forever</button>
          <button onClick={snoozeTour} className={secondary}>View later</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
