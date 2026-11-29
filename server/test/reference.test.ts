import assert from 'node:assert/strict'
import { test } from 'node:test'

process.env.NHS_CLIENT_ID ??= 'test'
process.env.NHS_CLIENT_SECRET ??= 'test'
process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:1/test'

const { toConceptTerms } = await import('../src/fhir/reference.js')

const d = (description_id: string, term: string, extra: object = {}) => ({
  description_id, concept_id: '22298006', term, type: 'synonym' as const, active: true,
  acceptability: 'acceptable' as const, ...extra,
})

test('toConceptTerms offers active acceptable synonyms, preferred first', () => {
  const preferred = d('37436014', 'Myocardial infarction', { acceptability: 'preferred' })
  const result = toConceptTerms({
    preferred,
    descriptions: [
      d('37443015', 'Heart attack'), preferred,
      d('751689013', 'Myocardial infarction (disorder)', { type: 'fsn' }),
      d('1', 'Retired', { active: false }),
      d('2', 'Not for the NHS', { acceptability: 'none' }),
    ],
  })
  assert.deepEqual(result.terms.map(t => t.descriptionId), ['37436014', '37443015'])
  assert.equal(result.available, true)
})

test('toConceptTerms reports unavailable where the concept has no preferred term', () => {
  assert.deepEqual(toConceptTerms({ preferred: null, descriptions: [] }), { available: false, preferred: null, terms: [] })
})
