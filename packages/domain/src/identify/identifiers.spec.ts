import { describe, expect, it } from 'vitest';
import { casCheckDigit, isValidCas, nameKey, normalizeCas, parseQuery } from './identifiers.ts';

describe('CAS numbers', () => {
  it.each([
    ['67-64-1', true], // acetone
    ['7732-18-5', true], // water
    ['7664-93-9', true], // sulfuric acid
    ['143-33-9', true], // sodium cyanide
    ['67-64-2', false],
    ['315-8-4', false], // malformed entry present in the published P-list
    ['abc', false],
  ])('validates %s → %s', (cas, ok) => {
    expect(isValidCas(cas)).toBe(ok);
  });

  it('computes the check digit', () => {
    expect(casCheckDigit('773218')).toBe(5);
  });

  it('normalizes compact and zero-padded forms', () => {
    expect(normalizeCas('67641')).toBe('67-64-1');
    expect(normalizeCas('0067-64-1')).toBe('67-64-1');
    expect(normalizeCas('7732185')).toBe('7732-18-5');
    expect(normalizeCas('123')).toBeNull();
    expect(normalizeCas('00001')).toBeNull();
    expect(normalizeCas('acetone')).toBeNull();
  });
});

describe('parseQuery', () => {
  it.each([
    ['67-64-1', { kind: 'cas', value: '67-64-1', valid: true }],
    ['67-64-2', { kind: 'cas', value: '67-64-2', valid: false }],
    ['UN1090', { kind: 'un', value: 'UN1090', valid: true }],
    ['un 1090', { kind: 'un', value: 'UN1090', valid: true }],
    ['NA1993', { kind: 'na', value: 'NA1993', valid: true }],
    ['ID8000', { kind: 'un', value: 'ID8000', valid: true }],
    ['1090', { kind: 'un', value: 'UN1090', valid: true }],
    ['u002', { kind: 'rcra', value: 'U002', valid: true }],
    ['D001', { kind: 'rcra', value: 'D001', valid: true }],
    ['CID 180', { kind: 'cid', value: '180', valid: true }],
    ['180', { kind: 'cid', value: '180', valid: true }],
    ['  sulfuric   acid ', { kind: 'name', value: 'sulfuric acid', valid: true }],
    ['', { kind: 'name', value: '', valid: false }],
  ])('parses %j', (input, expected) => {
    expect(parseQuery(input)).toEqual(expected);
  });
});

describe('nameKey', () => {
  it('ignores case, punctuation and diacritics', () => {
    expect(nameKey('Acetone, 2-Propanone')).toBe('acetone 2 propanone');
    expect(nameKey('Naïve  Acid')).toBe('naive acid');
  });
});
