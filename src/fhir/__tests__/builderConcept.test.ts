import { describe, expect, it } from 'vitest'
import { snomedConcept } from '../../builder/generate/concept'
import { extractOriginalTermText } from '../utils'

describe('snomedConcept', () => {
  it('flags a picked code as userSelected and does not repeat the term as text', () => {
    const cc = snomedConcept('22298006', 'Myocardial infarction')
    expect(cc).toEqual({ coding: [{ system: 'http://snomed.info/sct', code: '22298006', display: 'Myocardial infarction', userSelected: true }] })
    expect(extractOriginalTermText(cc)).toBe('Myocardial infarction')
  })
  it('sends an uncoded term as text with no coding', () => {
    expect(snomedConcept(undefined, 'Heart trouble')).toEqual({ text: 'Heart trouble' })
    expect(snomedConcept(undefined, undefined)).toBeUndefined()
  })
})
