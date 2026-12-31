import { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { api, isAuthEnabled } from '../lib/api'
import { useAuth } from '../auth/AuthContext'
import { TOURS } from './tourDefinitions'

const LOCAL_TOURS_KEY = 'gpc-tour-completed'
const LOCAL_HINTS_KEY = 'gpc-hint-dismissed'
const LATER_KEY = 'gpc-tour-later'

function readSet(storage: () => Storage, key: string): Set<string> {
  try {
    const arr = JSON.parse(storage().getItem(key) ?? '[]')
    return new Set(Array.isArray(arr) ? arr : [])
  } catch {
    return new Set()
  }
}

function writeSet(storage: () => Storage, key: string, set: Set<string>) {
  try {
    storage().setItem(key, JSON.stringify([...set]))
  } catch { /* storage unavailable */ }
}

const local = () => localStorage
const session = () => sessionStorage

interface Progress {
  userId: string | null
  status: 'loading' | 'ready' | 'failed'
  /** Tutorials finished or dismissed for good. */
  tours: Set<string>
  hints: Set<string>
  /** Put off until the next browser session. */
  later: Set<string>
}

function initialProgress(userId: string | null): Progress {
  const later = readSet(session, `${LATER_KEY}:${userId}`)
  return isAuthEnabled
    ? { userId, status: 'loading', tours: new Set(), hints: new Set(), later }
    : { userId, status: 'ready', tours: readSet(local, LOCAL_TOURS_KEY), hints: readSet(local, LOCAL_HINTS_KEY), later }
}

interface OnboardingContextValue {
  /** Saved progress has arrived. Nothing may start by itself before this. */
  ready: boolean
  isTourDone: (tourId: string) => boolean
  isTourSnoozed: (tourId: string) => boolean
  activeTour: string | null
  activeStepIndex: number
  startTour: (tourId: string) => void
  restartTour: (tourId: string) => void
  nextStep: () => void
  prevStep: () => void
  /** "View later": close the open tutorial and leave it for another session. */
  snoozeTour: () => void
  /** "Dismiss forever". */
  dismissTour: () => void
  snooze: (tourId: string) => void
  dismiss: (tourId: string) => void
  /** Make a tutorial (or, with no id, every tutorial) show again. */
  resetTours: (tourId?: string) => void
  isHintDismissed: (hintId: string) => boolean
  dismissHint: (hintId: string) => void
  resetAllHints: () => void
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null)

// The open tutorial is one state object, updated only via single, non-nested
// setState calls: React (Strict Mode, dev) runs updater functions twice, so a
// setState nested inside one would double-advance the step.
interface ActiveTourState {
  userId: string | null
  tourId: string
  stepIndex: number
}

export function OnboardingProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const [stored, setProgress] = useState<Progress>(() => initialProgress(userId))
  // Another user's progress never applies, even for the render before the reload below.
  const progress = stored.userId === userId ? stored : initialProgress(userId)
  const [activeState, setActive] = useState<ActiveTourState | null>(null)
  const active = activeState?.userId === userId ? activeState : null

  // Load this user's progress from the server, so it follows them between devices.
  useEffect(() => {
    setProgress(initialProgress(userId))
    if (!isAuthEnabled || !userId) return
    let cancelled = false
    api.get<{ tours: string[]; hints: string[] }>('/me/onboarding')
      .then(({ tours, hints }) => {
        if (!cancelled) setProgress(p => ({ ...p, status: 'ready', tours: new Set(tours), hints: new Set(hints) }))
      })
      .catch(() => { if (!cancelled) setProgress(p => ({ ...p, status: 'failed' })) })
    return () => { cancelled = true }
  }, [userId])

  const ready = progress.status === 'ready' && (!isAuthEnabled || !!userId)
  const isTourDone = useCallback((id: string) => progress.tours.has(id), [progress.tours])
  const isTourSnoozed = useCallback((id: string) => progress.later.has(id), [progress.later])
  // Hidden while loading so that nothing flashes up and vanishes.
  const isHintDismissed = useCallback(
    (id: string) => progress.status === 'loading' || progress.hints.has(id),
    [progress.status, progress.hints],
  )

  const dismiss = useCallback((tourId: string) => {
    setProgress(p => {
      const tours = new Set(p.tours).add(tourId)
      if (!isAuthEnabled) writeSet(local, LOCAL_TOURS_KEY, tours)
      return { ...p, tours }
    })
    if (isAuthEnabled && userId) {
      api.put(`/me/tours/${encodeURIComponent(tourId)}`).catch(() => {})
    }
  }, [userId])

  const snooze = useCallback((tourId: string) => {
    setProgress(p => {
      const later = new Set(p.later).add(tourId)
      writeSet(session, `${LATER_KEY}:${userId}`, later)
      return { ...p, later }
    })
  }, [userId])

  const resetTours = useCallback((tourId?: string) => {
    const ids = tourId ? [tourId] : [...progress.tours]
    setProgress(p => {
      const tours = new Set(p.tours)
      const later = new Set(tourId ? p.later : [])
      for (const id of ids) { tours.delete(id); later.delete(id) }
      if (!isAuthEnabled) writeSet(local, LOCAL_TOURS_KEY, tours)
      writeSet(session, `${LATER_KEY}:${userId}`, later)
      return { ...p, tours, later }
    })
    if (isAuthEnabled && userId) {
      for (const id of ids) api.delete(`/me/tours/${encodeURIComponent(id)}`).catch(() => {})
    }
  }, [progress.tours, userId])

  const startTour = useCallback((tourId: string) => {
    setActive(prev => (prev && prev.userId === userId ? prev : { userId, tourId, stepIndex: 0 }))
  }, [userId])

  const restartTour = useCallback((tourId: string) => {
    setActive({ userId, tourId, stepIndex: 0 })
  }, [userId])

  const nextStep = useCallback(() => {
    if (!active) return
    if (active.stepIndex + 1 >= TOURS[active.tourId].steps.length) {
      dismiss(active.tourId)
      setActive(null)
    } else {
      setActive({ ...active, stepIndex: active.stepIndex + 1 })
    }
  }, [active, dismiss])

  const prevStep = useCallback(() => {
    setActive(current => (current ? { ...current, stepIndex: Math.max(0, current.stepIndex - 1) } : current))
  }, [])

  const snoozeTour = useCallback(() => {
    if (active) snooze(active.tourId)
    setActive(null)
  }, [active, snooze])

  const dismissTour = useCallback(() => {
    if (active) dismiss(active.tourId)
    setActive(null)
  }, [active, dismiss])

  const dismissHint = useCallback((hintId: string) => {
    setProgress(p => {
      const hints = new Set(p.hints).add(hintId)
      if (!isAuthEnabled) writeSet(local, LOCAL_HINTS_KEY, hints)
      return { ...p, hints }
    })
    if (isAuthEnabled && userId) {
      api.put(`/me/hints/${encodeURIComponent(hintId)}`).catch(() => {})
    }
  }, [userId])

  const resetAllHints = useCallback(() => {
    setProgress(p => ({ ...p, hints: new Set() }))
    if (!isAuthEnabled) writeSet(local, LOCAL_HINTS_KEY, new Set())
    if (isAuthEnabled && userId && progress.hints.size > 0) {
      api.delete('/me/hints').catch(() => {})
    }
  }, [progress.hints, userId])

  return (
    <OnboardingContext.Provider
      value={{
        ready, isTourDone, isTourSnoozed, activeTour: active?.tourId ?? null, activeStepIndex: active?.stepIndex ?? 0,
        startTour, restartTour, nextStep, prevStep, snoozeTour, dismissTour, snooze, dismiss, resetTours,
        isHintDismissed, dismissHint, resetAllHints,
      }}
    >
      {children}
    </OnboardingContext.Provider>
  )
}

export function useOnboarding() {
  const ctx = useContext(OnboardingContext)
  if (!ctx) throw new Error('useOnboarding must be used inside OnboardingProvider')
  return ctx
}
