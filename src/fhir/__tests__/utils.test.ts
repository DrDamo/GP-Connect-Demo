import { describe, expect, it } from 'vitest'
import { extractOriginalTermText, extractSnomedCode, extractId, fhirDateKey, formatDate } from '../utils'
import { SCT, sct } from './fixtures'

describe('fhirDateKey', () => {
  it('pads partial dates so they sort before fuller ones in the same period', () => {
    expect(fhirDateKey('1989')).toBe('1989-00-00')
    expect(fhirDateKey('1985-04')).toBe('1985-04-00')
    expect(fhirDateKey('2020-01-02T10:00:00+00:00')).toBe('2020-01-02')
    expect(fhirDateKey(undefined)).toBe('')
  })
})

describe('formatDate', () => {
  it('keeps the precision the record was given in', () => {
    expect(formatDate('1989')).toBe('1989')
    expect(formatDate('1985-04')).toBe('Apr 1985')
    expect(formatDate('2020-01-02')).toBe('02 Jan 2020')
    expect(formatDate(undefined)).toBeUndefined()
  })
})

describe('extractSnomedCode', () => {
  it('prefers the SNOMED coding over a Read code listed first (EMIS)', () => {
    expect(extractSnomedCode([{ system: 'http://read.info/readv2', code: 'H33..' }, sct('195967001')])).toBe('195967001')
  })
  it('falls back to the first coding', () => {
    expect(extractSnomedCode([{ system: 'urn:x', code: 'abc' }])).toBe('abc')
    expect(extractSnomedCode(undefined)).toBeUndefined()
  })
})

describe('extractOriginalTermText', () => {
  it('uses CodeableConcept.text first', () => {
    expect(extractOriginalTermText({ text: 'Asthma', coding: [sct('195967001', 'Asthma (disorder)')] })).toBe('Asthma')
  })
  it('uses the STU3 coding-sctdescid descriptionDisplay of the selected coding', () => {
    const coding: fhir3.Coding = {
      ...sct('195967001', 'Asthma (disorder)'),
      extension: [{
        url: 'https://fhir.hl7.org.uk/STU3/StructureDefinition/Extension-coding-sctdescid',
        extension: [{ url: 'descriptionId', valueId: '1' }, { url: 'descriptionDisplay', valueString: 'Asthma' }],
      } as fhir3.Extension],
    }
    expect(extractOriginalTermText({ coding: [coding] })).toBe('Asthma')
  })
  const withDescription = (coding: fhir3.Coding, term: string, name = 'Extension-coding-sctdescid'): fhir3.Coding => ({
    ...coding,
    extension: [{
      url: `https://fhir.hl7.org.uk/STU3/StructureDefinition/${name}`,
      extension: [{ url: 'descriptionDisplay', valueString: term }],
    } as fhir3.Extension],
  })
  it('accepts each spelling of the extension name the guidance uses', () => {
    for (const name of ['Extension-coding-sctdescid', 'Extension-codingsctdescid', 'Extensioncoding-sctdescid']) {
      expect(extractOriginalTermText({ coding: [withDescription(sct('1', 'Preferred'), 'Chosen', name)] })).toBe('Chosen')
    }
  })
  it('ignores legacy and local codings where SNOMED CT is mapped, even if userSelected', () => {
    const read: fhir3.Coding = { system: 'http://read.info/readv2', code: 'H33..', display: 'Read term', userSelected: true }
    expect(extractOriginalTermText({ coding: [read, sct('1', 'Preferred')] })).toBe('Preferred')
    expect(extractOriginalTermText({ coding: [read, withDescription(sct('1', 'Preferred'), 'Synonym')] })).toBe('Synonym')
    expect(extractOriginalTermText({ text: 'Typed', coding: [read, sct('1', 'Preferred')] })).toBe('Typed')
  })
  it('uses a legacy coding when there is no SNOMED CT term', () => {
    expect(extractOriginalTermText({ coding: [{ system: 'http://read.info/ctv3', code: 'X', display: 'CTV3 term' }] })).toBe('CTV3 term')
  })
  it('accepts userSelected sent as a string', () => {
    expect(extractOriginalTermText({ coding: [
      sct('1', 'Not this'),
      { ...sct('2', 'This one'), userSelected: 'true' as unknown as boolean },
    ] })).toBe('This one')
  })
  it('takes a description display over a display when userSelected is unset', () => {
    expect(extractOriginalTermText({ coding: [sct('1', 'Preferred'), withDescription(sct('2', 'Other'), 'Synonym')] })).toBe('Synonym')
  })
  it('prefers the userSelected coding when several are present', () => {
    expect(extractOriginalTermText({ coding: [
      { system: SCT, code: '1', display: 'Not this' },
      { system: SCT, code: '2', display: 'This one', userSelected: true },
    ] })).toBe('This one')
  })
})

describe('extractId', () => {
  it('takes the id from a relative or absolute reference', () => {
    expect(extractId('Practitioner/abc')).toBe('abc')
    expect(extractId(undefined)).toBeUndefined()
  })
})
