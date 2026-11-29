import { config } from '../config.js'

// SNOMED CT description IDs and terms, which the NHS Terminology Server does
// not provide. They come from the SNOMED codelist tool's reference API. It is
// optional: every caller carries on without it when it is unset or down.

export interface ReferenceDescription {
  description_id: string
  concept_id: string
  term: string
  type: 'fsn' | 'synonym'
  active: boolean
  acceptability: 'preferred' | 'acceptable' | 'none'
}

export interface ConceptTerms {
  available: boolean
  preferred: { descriptionId: string; term: string } | null
  /** Active terms a record may use, preferred first */
  terms: { descriptionId: string; term: string }[]
}

const TIMEOUT_MS = 3000
const CACHE_TTL_MS = 60 * 60_000
const CACHE_MAX = 500
const cache = new Map<string, { at: number; value: ConceptTerms }>()
const UNAVAILABLE: ConceptTerms = { available: false, preferred: null, terms: [] }

async function call<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T | undefined> {
  if (!config.referenceApiUrl || !config.referenceApiToken) return undefined
  try {
    const res = await fetch(`${config.referenceApiUrl}/api/reference/v1${path}`, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${config.referenceApiToken}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json()) as T
  } catch (err) {
    console.warn('[reference] unavailable:', err instanceof Error ? err.message : err)
    return undefined
  }
}

export function toConceptTerms(body: {
  preferred: ReferenceDescription | null
  descriptions: ReferenceDescription[]
}): ConceptTerms {
  const term = (d: ReferenceDescription) => ({ descriptionId: d.description_id, term: d.term })
  const preferred = body.preferred ? term(body.preferred) : null
  const others = body.descriptions
    .filter(d => d.active && d.type === 'synonym' && d.acceptability !== 'none' && d.description_id !== preferred?.descriptionId)
    .map(term)
  return { available: !!preferred, preferred, terms: preferred ? [preferred, ...others] : [] }
}

export async function conceptTerms(conceptId: string): Promise<ConceptTerms> {
  const hit = cache.get(conceptId)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value
  const body = await call<Parameters<typeof toConceptTerms>[0]>(`/concepts/${conceptId}/descriptions`)
  if (!body) return UNAVAILABLE
  const value = toConceptTerms(body)
  // Only real answers are kept, so a data load or outage is picked up promptly
  if (value.available) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!)
    cache.set(conceptId, { at: Date.now(), value })
  }
  return value
}

/** The concept a description ID (active or not) belongs to. */
export async function conceptOfDescription(descriptionId: string): Promise<string | undefined> {
  const body = await call<{ descriptions: Record<string, ReferenceDescription> }>(
    '/descriptions/lookup', { method: 'POST', body: { ids: [descriptionId] } })
  return body?.descriptions[descriptionId]?.concept_id
}
