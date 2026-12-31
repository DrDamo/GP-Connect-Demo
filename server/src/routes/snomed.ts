import { Router } from 'express'
import { sendUpstreamError, UpstreamError } from '../errors.js'
import { parseCodeList, parseLimit, isSctid, MAX_QUERY_LENGTH, SNOMED_SYSTEM } from '../validation.js'
import { expandValueSet } from '../fhir/expand.js'
import { lookupCode, validateCodesBatch, lookupStatusBatch, checkCodesBatch, looksLikeDescriptionId, resolveDescriptionIdToConcept } from '../fhir/lookup.js'
import { snomedValueSetUrl, snomedSubsetValueSetUrl, toSnomedResult, toSnomedDetail } from '../fhir/mappers.js'
import { conceptTerms, conceptOfDescription } from '../fhir/reference.js'

export const snomedRouter = Router()

// GET /api/snomed/search?q=diabetes&limit=10&semantic_tag=disorder,finding
// Response matches the SnomedPicker contract: { codes: SnomedResult[] }
snomedRouter.get('/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
  const limit = parseLimit(req.query.limit, 10)
  const semanticTag = typeof req.query.semantic_tag === 'string' ? req.query.semantic_tag : undefined
  const subset = typeof req.query.subset === 'string' ? req.query.subset : undefined
  const subsetUrl = subset ? snomedSubsetValueSetUrl(subset) : undefined
  if (subset && !subsetUrl) {
    res.status(400).json({ error: `Unknown subset: ${subset}` })
    return
  }

  if (q.length < 2) {
    res.json({ codes: [] })
    return
  }
  if (q.length > MAX_QUERY_LENGTH) {
    res.status(400).json({ error: `q must be at most ${MAX_QUERY_LENGTH} characters` })
    return
  }

  try {
    const vsUrl = subsetUrl ?? snomedValueSetUrl(semanticTag)
    const items = await expandValueSet(vsUrl, q, limit)
    res.json({ codes: items.map(toSnomedResult) })
  } catch (err) {
    sendUpstreamError(res, 'snomed/search', err)
  }
})

// GET /api/snomed/descriptions/22298006 — the concept's description IDs and
// terms: { available, preferred, terms }. `available` is false when the
// reference API is unset, unreachable or has no data for the concept.
snomedRouter.get('/descriptions/:conceptId', async (req, res) => {
  if (!isSctid(req.params.conceptId)) {
    res.status(400).json({ error: 'Not a SNOMED CT identifier' })
    return
  }
  res.json(await conceptTerms(req.params.conceptId))
})

// GET /api/snomed/lookup?code=73211009&system=http://snomed.info/sct
// system defaults to SNOMED CT. Response: { raw: Parameters, detail: SnomedDetail } —
// raw is the full FHIR CodeSystem/$lookup response (for inspecting anything
// the mapper doesn't surface), detail pulls out inactive/parent/child/
// designations/attributes generically (see toSnomedDetail — there's no fixed
// attribute set for arbitrary SNOMED concepts the way there is for dm+d).
snomedRouter.get('/lookup', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code.trim() : ''
  const system = typeof req.query.system === 'string' && req.query.system
    ? req.query.system
    : SNOMED_SYSTEM

  if (!code) {
    res.status(400).json({ error: 'code is required' })
    return
  }
  if (system !== SNOMED_SYSTEM) {
    res.status(400).json({ error: `Only ${SNOMED_SYSTEM} codes can be looked up` })
    return
  }
  if (!isSctid(code)) {
    res.status(400).json({ error: `${code.slice(0, 40)} is not a SNOMED CT identifier` })
    return
  }

  try {
    const raw = await lookupCode(system, code)
    res.json({ raw, detail: toSnomedDetail(raw) })
  } catch (err) {
    // $lookup only resolves concept ids — if this looks like a SNOMED CT
    // description id instead (e.g. a Coding's `descriptionId` extension
    // value from a GP Connect/CareConnect record), resolve it to its owning
    // concept and look that up instead (see resolveDescriptionIdToConcept).
    if (system === SNOMED_SYSTEM && looksLikeDescriptionId(code)) {
      try {
        // The reference data knows inactive descriptions too, which the
        // terminology server's search cannot find
        const conceptCode = await conceptOfDescription(code) ?? await resolveDescriptionIdToConcept(code)
        if (conceptCode) {
          const raw = await lookupCode(system, conceptCode)
          res.json({ raw, detail: toSnomedDetail(raw), resolvedFromDescriptionId: code })
          return
        }
        // Structurally a description id, but resolveDescriptionIdToConcept's
        // $expand search found no match — confirmed live that this Ontoserver
        // instance's search index only covers active descriptions, so this is
        // almost always an inactive/historical description (e.g. a
        // superseded synonym still referenced by an old clinical record),
        // not a genuinely made-up number. There's no FHIR-standard operation
        // to resolve those, so this is a real terminology-server limitation,
        // not something retryable.
        res.status(502).json({
          error: `Could not resolve description ID ${code} to a concept — it looks like an inactive/historical SNOMED CT description, which this terminology server's search doesn't index.`,
        })
        return
      } catch { /* resolution itself errored (network/server) — fall through to the original error below */ }
    }
    // $lookup answers an unknown code with HTTP 404 — pass that through as a
    // real 404 so the client can say "not found" without reading upstream text.
    if (err instanceof UpstreamError && err.status === 404) {
      res.status(404).json({ error: `No SNOMED CT concept found for code ${code}` })
      return
    }
    sendUpstreamError(res, 'snomed/lookup', err)
  }
})

// POST /api/snomed/validate-batch  { codes: string[] }
// Response: { results: { [code]: boolean } } — whether each code is a valid
// SNOMED CT concept ID. Used to check every SNOMED coding in a loaded GP
// Connect bundle in one round trip rather than one $lookup per code.
snomedRouter.post('/validate-batch', async (req, res) => {
  const codes = parseCodeList(req.body?.codes, 'codes')
  if (!Array.isArray(codes)) { res.status(400).json(codes); return }

  try {
    const results = await validateCodesBatch(codes)
    res.json({ results })
  } catch (err) {
    sendUpstreamError(res, 'snomed/validate-batch', err)
  }
})

// POST /api/snomed/status-batch  { codes: string[], medicationCodes?: string[] }
// Response: { results: { [code]: { inactive?: boolean; withdrawn?: boolean } } }
// Bulk active/inactive check for every SNOMED CT coding in a loaded bundle,
// tagging in the UI only — this never feeds the transfer-degrade check above
// (inactive concepts are still valid and must not be degraded). Codes in
// `medicationCodes` (a subset of `codes`) also get a `withdrawn` flag when
// their dm+d prescribing/non-availability status indicates the AMP's been
// discontinued.
snomedRouter.post('/status-batch', async (req, res) => {
  const codes = parseCodeList(req.body?.codes, 'codes')
  if (!Array.isArray(codes)) { res.status(400).json(codes); return }
  const rawMedicationCodes = req.body?.medicationCodes
  const medicationCodes = rawMedicationCodes === undefined ? [] : parseCodeList(rawMedicationCodes, 'medicationCodes')
  if (!Array.isArray(medicationCodes)) { res.status(400).json(medicationCodes); return }

  try {
    const results = await lookupStatusBatch(codes, new Set(medicationCodes))
    res.json({ results })
  } catch (err) {
    sendUpstreamError(res, 'snomed/status-batch', err)
  }
})

// POST /api/snomed/check-batch  { codes: string[] }
// Response: { results: { [code]: { found, inactive?, display?, fsn? } } }
// Powers the Tools → SNOMED CT Code Checker: existence, active/inactive
// status and matched term for an arbitrary pasted/imported list of codes.
snomedRouter.post('/check-batch', async (req, res) => {
  const codes = parseCodeList(req.body?.codes, 'codes')
  if (!Array.isArray(codes)) { res.status(400).json(codes); return }

  try {
    const results = await checkCodesBatch(codes)
    res.json({ results })
  } catch (err) {
    sendUpstreamError(res, 'snomed/check-batch', err)
  }
})
