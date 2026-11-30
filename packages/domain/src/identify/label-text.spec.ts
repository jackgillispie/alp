import { describe, expect, it } from 'vitest';
import { extractLabelCandidates } from './label-text.ts';

describe('extractLabelCandidates', () => {
  it('reads a typical reagent label', () => {
    const text = [
      'FISHER SCIENTIFIC',
      'ACETONE',
      'Certified ACS',
      'CAS No. 67-64-1',
      'UN1090',
      'DANGER! FLAMMABLE LIQUID AND VAPOR',
      'Lot 123456  Cat A18-4',
      'H225 H319 H336',
    ].join('\n');
    const c = extractLabelCandidates(text);
    expect(c.cas).toEqual(['67-64-1']);
    expect(c.unNumbers).toEqual(['UN1090']);
    expect(c.names[0]).toBe('ACETONE');
    expect(c.hazardWords).toEqual(expect.arrayContaining(['flammable', 'danger']));
  });

  it('repairs common OCR confusions, but only keeps check-digit-valid CAS numbers', () => {
    expect(extractLabelCandidates('CAS 67-6A-1 and 7664-93-9').cas).toEqual(['7664-93-9']);
    expect(extractLabelCandidates('CAS: 67-64-l').cas).toEqual(['67-64-1']);
    expect(extractLabelCandidates('CAS 7732 - 18 - S').cas).toEqual(['7732-18-5']);
    expect(extractLabelCandidates('CAS No: 67641').cas).toEqual(['67-64-1']);
    expect(extractLabelCandidates('Part 12-34-5').cas).toEqual([]);
  });

  it('finds UN/NA numbers, placard numbers and RCRA codes', () => {
    const c = extractLabelCandidates(
      'NA 1993\nUN-183O\n1830\nHAZARDOUS WASTE D001 D002 F005 D200 U154',
    );
    expect(c.unNumbers).toEqual(['NA1993', 'UN1830']);
    expect(c.rcraCodes).toEqual(['D001', 'D002', 'F005', 'U154']);
  });

  it('ranks chemical-looking names over boilerplate', () => {
    const c = extractLabelCandidates(
      'Keep container closed\nSodium Hydroxide 50% Solution\nwww.example.com\nMade in USA',
    );
    expect(c.names[0]).toBe('Sodium Hydroxide 50% Solution');
    expect(c.names).not.toContain('Made in USA');
  });
});
