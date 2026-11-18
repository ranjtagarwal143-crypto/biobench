import { test } from 'node:test';
import assert from 'node:assert/strict';
import { complement, detectType, reverseComplement, toRNA, cleanResidues, columnToResidue, residueToColumn, iupacToRegex } from '../../src/core/seq/alphabet.ts';
import { GENETIC_CODES, translate, translateCodon, translateFrame, backTranslateAA, isStartCodon } from '../../src/core/seq/genetic-code.ts';

test('genetic code tables are well formed', () => {
  for (const c of GENETIC_CODES) {
    assert.equal(c.aa.length, 64, `aa length code ${c.id}`);
    assert.equal(c.starts.length, 64, `starts length code ${c.id}`);
  }
  assert.equal(new Set(GENETIC_CODES.map(c => c.id)).size, GENETIC_CODES.length);
});

test('standard and mitochondrial translation', () => {
  assert.equal(translate('ATGGCCTGA'), 'MA*');
  assert.equal(translate('ATGGCCTGA', { code: 2 }), 'MAW');
  assert.equal(translate('ATGAGATAA', { code: 2 }), 'M**');
  assert.equal(translateCodon('GCN'), 'A');
  assert.equal(translateCodon('YTN'), 'X'); // L or F
  assert.equal(translateCodon('---'), '-');
  assert.equal(translateCodon('A-G'), 'X');
  assert.equal(translateCodon('aug'), 'M');
  assert.equal(translate('ATGTAAGGG', { toStop: true }), 'M');
  assert.ok(isStartCodon('TTG', 11));
  assert.ok(!isStartCodon('TTG', 11, true));
});

test('six frames', () => {
  const s = 'ATGAAACCCGGGTTTTAG';
  assert.equal(translateFrame(s, '+1'), 'MKPGF*');
  assert.equal(translateFrame(s, '-1'), translate(reverseComplement(s)));
});

test('alphabet helpers', () => {
  assert.equal(detectType('ACGTACGTNN'), 'DNA');
  assert.equal(detectType('ACGUACGU'), 'RNA');
  assert.equal(detectType('MKVLAAGIVE'), 'PROTEIN');
  assert.equal(detectType('---'), 'UNKNOWN');
  assert.equal(reverseComplement('AACGtR-'), '-YaCGTT');
  assert.equal(reverseComplement('ACGU'), 'ACGU');
  assert.equal(complement('ACGU'), 'UGCA');
  assert.equal(toRNA('ATtg'), 'AUug');
  assert.equal(cleanResidues(' 1 acg t..~\n'), 'acgt---');
  assert.equal(columnToResidue('A--CG', 3), 1);
  assert.equal(columnToResidue('A--CG', 1), -1);
  assert.equal(residueToColumn('A--CG', 2), 4);
  assert.equal(new RegExp(iupacToRegex('GAATTC')).test('GAAUUC'), true);
  assert.equal(backTranslateAA('M'), 'ATG');
  assert.equal(backTranslateAA('A'), 'GCN');
});
