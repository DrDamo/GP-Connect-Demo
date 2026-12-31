import type { TourStep } from './tourDefinitions'

export interface Rect { top: number; left: number; width: number; height: number }

const GAP = 12
const EDGE = 8

export const targetElement = (name: string) => document.querySelector<HTMLElement>(`[data-tour="${name}"]`)

/** Puts a card beside its target on the preferred side, kept inside the window. */
export function placeCard(target: Rect, card: { width: number; height: number }, placement: TourStep['placement'] = 'bottom') {
  const clamp = (v: number, size: number, max: number) => Math.max(EDGE, Math.min(v, max - size - EDGE))
  const at = {
    top: { top: target.top - GAP - card.height, left: target.left },
    bottom: { top: target.top + target.height + GAP, left: target.left },
    left: { top: target.top, left: target.left - GAP - card.width },
    right: { top: target.top, left: target.left + target.width + GAP },
  }[placement]
  return { top: clamp(at.top, card.height, window.innerHeight), left: clamp(at.left, card.width, window.innerWidth) }
}
