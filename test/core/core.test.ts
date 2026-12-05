import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectFormat, parseText, writeSequences, gcgChecksum } from '../../src/core/io/formats.ts';
import { formatLocation, parseLocation, extractFeature } from '../../src/core/io/features.ts';
import { makeSequence } from '../../src/core/seq/alphabet.ts';
import { ENZYMES, findSites, digest, parseEnzymeSite } from '../../src/core/analysis/restriction.ts';
import { neighborJoining, upgma, parseNewick, toNewick, midpointRoot, leafNames, majorityConsensus } from '../../src/core/phylo/tree.ts';
import { distanceMatrix, pairDistance, bootstrapTrees } from '../../src/core/phylo/distance.ts';
import { alignMultiple } from '../../src/core/align/msa.ts';
import { consensus, identityMatrix, entropyPlot } from '../../src/core/align/columns.ts';
import { removeGapOnlyColumns, slide, insertGaps } from '../../src/core/align/ops.ts';
import { findOrfs } from '../../src/core/analysis/orf.ts';
import { codonUsage } from '../../src/core/analysis/codon.ts';
import { proteinMW, isoelectricPoint } from '../../src/core/analysis/protein.ts';
import { oligoProperties } from '../../src/core/analysis/primer.ts';
import { foldRna, parseDotBracket } from '../../src/core/analysis/rna.ts';
import { searchMotif, prositeToRegex } from '../../src/core/analysis/motif.ts';
import { dotPlot } from '../../src/core/analysis/dotplot.ts';
import { parseBlastXml } from '../../src/core/web/ncbi.ts';


const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('FASTA parse / write round trip', () => {
  const r = parseText('>s1 first seq\nACGT\nAC-T\n>s2\nMKV*\n');
  assert.equal(r.format, 'fasta');
  assert.equal(r.sequences.length, 2);
  assert.equal(r.sequences[0]!.residues, 'ACGTAC-T');
  assert.equal(r.sequences[0]!.description, 'first seq');
  assert.equal(r.sequences[1]!.type, 'PROTEIN');
  const back = parseText(writeSequences(r.sequences, 'fasta'));
  assert.deepEqual(back.sequences.map(s => s.residues), r.sequences.map(s => s.residues));
});

test('alignment formats round trip', () => {
  const seqs = [makeSequence({ name: 'alpha', residues: 'ACGT-ACGTACGTAAA' }), makeSequence({ name: 'beta', residues: 'ACGTTACG-ACGTAAC' }), makeSequence({ name: 'gamma_long_name', residues: 'ACGTTACGAACG--AC' })];
  for (const f of ['clustal', 'phylip', 'phylip-seq', 'msf', 'mega', 'nexus', 'stockholm', 'fasta', 'pir'] as const) {
    const text = writeSequences(seqs, f);
    const det = detectFormat(text, 'x');
    const r = parseText(text, { format: f });
    if (f !== 'pir') assert.deepEqual(r.sequences.map(s => s.residues.toUpperCase()), seqs.map(s => s.residues), f);
    else assert.deepEqual(r.sequences.map(s => s.residues), seqs.map(s => s.residues.replace(/-/g, '')), f);
    assert.deepEqual(r.sequences.map(s => s.name), seqs.map(s => s.name), f);
    if (f !== 'phylip-seq') assert.equal(det, f === 'phylip' ? 'phylip' : f, `detect ${f}`);
  }
});

test('GenBank with features', () => {
  const gb = `LOCUS       TEST1                     30 bp    DNA     circular SYN 01-JAN-2020
DEFINITION  test plasmid.
ACCESSION   TEST1
FEATURES             Location/Qualifiers
     source          1..30
                     /organism="synthetic"
     CDS             complement(join(3..8,12..20))
                     /gene="abc"
                     /product="a very long product name that wraps
                     onto the next line"
ORIGIN
        1 aaaccctttg ggaaacccgg gtttaaaccc
//
`;
  const r = parseText(gb);
  const s = r.sequences[0]!;
  assert.equal(s.name, 'TEST1');
  assert.equal(s.residues.length, 30);
  assert.equal(s.meta?.topology, 'circular');
  assert.equal(s.features.length, 2);
  const cds = s.features[1]!;
  assert.equal(cds.location.strand, -1);
  assert.equal(formatLocation(cds.location), 'complement(join(3..8,12..20))');
  assert.equal(cds.qualifiers.find(q => q.key === 'product')!.value, 'a very long product name that wraps onto the next line');
  assert.equal(extractFeature(s, cds).length, 15);
  const again = parseText(writeSequences([s], 'genbank')).sequences[0]!;
  assert.equal(again.residues.toUpperCase(), s.residues.toUpperCase());
  assert.equal(formatLocation(again.features[1]!.location), 'complement(join(3..8,12..20))');
  assert.equal(formatLocation(parseLocation('<1..>200')), '<1..>200');
});

test('GCG checksum', () => {
  // value computed by the GCG algorithm definition
  assert.equal(gcgChecksum('ACGT'), (1 * 65 + 2 * 67 + 3 * 71 + 4 * 84) % 10000);
});

test('restriction sites', () => {
  const eco = ENZYMES.find(e => e.name === 'EcoRI')!;
  assert.equal(eco.cut5, 1); assert.equal(eco.cut3, 5); assert.equal(eco.overhang, 4);
  const pst = ENZYMES.find(e => e.name === 'PstI')!;
  assert.equal(pst.overhang, -4);
  const r = findSites('AAGAATTCAAAAGAATTCAA', [eco]);
  assert.deepEqual(r.byEnzyme.EcoRI!.map(c => c.position), [3, 13]);
  const fr = digest(r, ['EcoRI']);
  assert.deepEqual(fr.map(f => f.length).sort((a, b) => a - b), [3, 7, 10]);
  const bsa = parseEnzymeSite('BsaI', 'GGTCTC(1/5)');
  assert.deepEqual(findSites('GGTCTCAAAAAAAA', [bsa]).byEnzyme.BsaI!.map(c => c.position), [7]);
  assert.deepEqual(findSites('AAAAAAAAGAGACC', [bsa]).byEnzyme.BsaI!.map(c => c.position), [3]);
  // circular: site spanning the origin
  const rc = findSites('ATTCAAAAAAGA', [eco], { circular: true });
  assert.deepEqual(rc.byEnzyme.EcoRI!.map(c => c.position), [11]);
});

test('neighbor joining (Wikipedia example)', () => {
  const d = [[0, 5, 9, 9, 8], [5, 0, 10, 10, 9], [9, 10, 0, 8, 7], [9, 10, 8, 0, 3], [8, 9, 7, 3, 0]];
  const t = neighborJoining(d, ['a', 'b', 'c', 'd', 'e']);
  const len = new Map<string, number>();
  const rec = (n: typeof t) => { if (!n.children.length) len.set(n.name!, n.length!); n.children.forEach(rec); };
  rec(t);
  close(len.get('a')!, 2); close(len.get('b')!, 3); close(len.get('c')!, 4); close(len.get('d')!, 2); close(len.get('e')!, 1);
  const nw = toNewick(t);
  const back = parseNewick(nw);
  assert.deepEqual(leafNames(back).sort(), ['a', 'b', 'c', 'd', 'e']);
  const rooted = midpointRoot(t);
  assert.equal(rooted.children.length, 2);
  const u = upgma(d, ['a', 'b', 'c', 'd', 'e']);
  assert.equal(leafNames(u).length, 5);
});

test('distances', () => {
  close(pairDistance('AAAAAAAAAA', 'AAAAAAAAAG', true, 'p'), 0.1);
  close(pairDistance('AAAAAAAAAA', 'AAAAAAAAAG', true, 'jc69'), -0.75 * Math.log(1 - (4 / 3) * 0.1));
  // K2P: one transition (A->G) of 10
  close(pairDistance('AAAAAAAAAA', 'AAAAAAAAAG', true, 'k2p'), -0.5 * Math.log(1 - 0.2) - 0.25 * Math.log(1));
  const m = distanceMatrix(['ACGT', 'ACGA', 'TCGA'], 'DNA', 'p');
  close(m[0]![1]!, 0.25); close(m[0]![2]!, 0.5);
  const bs = bootstrapTrees(['ACGTACGTAA', 'ACGTACGTAT', 'TCGAACGAAA', 'TCGAACGAAT'], ['w', 'x', 'y', 'z'], 'DNA', { replicates: 20, model: 'p', method: 'nj', seed: 1 });
  assert.equal(leafNames(bs.tree).length, 4);
  assert.equal(leafNames(majorityConsensus([bs.tree, bs.tree])).length, 4);
});

test('multiple alignment', () => {
  const r = alignMultiple([
    { name: 'a', residues: 'MKTAYIAKQRQISFVKSHFSRQ' },
    { name: 'b', residues: 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQ' },
    { name: 'c', residues: 'MKTAIAKQRQISFVKSHFSRQ' },
  ], 'PROTEIN');
  const L = r.aligned[0]!.length;
  assert.ok(r.aligned.every(x => x.length === L));
  assert.deepEqual(r.aligned.map(x => x.replace(/-/g, '')), ['MKTAYIAKQRQISFVKSHFSRQ', 'MKTAYIAKQRQISFVKSHFSRQLEERLGLIEVQ', 'MKTAIAKQRQISFVKSHFSRQ']);
  // identical prefix stays aligned
  assert.equal(r.aligned[0]!.slice(0, 4), 'MKTA');
  const dna = alignMultiple([{ name: 'x', residues: 'ACGTACGTTTGACCA' }, { name: 'y', residues: 'ACGTACGTGACCA' }, { name: 'z', residues: 'ACGTACGTTTGACCA' }], 'DNA');
  assert.equal(dna.aligned[0], dna.aligned[2]);
  assert.equal(dna.aligned[1]!.replace(/-/g, ''), 'ACGTACGTGACCA');
});

test('alignment ops and columns', () => {
  assert.equal(insertGaps('ACGT', 2, 2), 'AC--GT');
  assert.equal(slide('AC--GT', 0, 2, 2), '--ACGT');
  assert.equal(slide('ACG-T', 0, 2, 1), null);
  assert.deepEqual(removeGapOnlyColumns(['A-C', 'A-G']).rows, ['AC', 'AG']);
  assert.equal(consensus(['ACGT', 'ACGA', 'ACCA'], 'DNA', { threshold: 0.6, ignoreGaps: false, iupac: false }), 'ACGA');
  assert.equal(consensus(['A', 'G'], 'DNA', { threshold: 0.6, ignoreGaps: false, iupac: true }), 'R');
  const im = identityMatrix(['ACGT', 'ACGA'], ['a', 'b'], 'DNA');
  close(im.values[0]![1]!, 0.75);
  const e = entropyPlot(['AA', 'AC'], 'DNA');
  close(e.series[0]!.points[1]![1], 1);
});

test('ORFs and codon usage', () => {
  const seq = 'CCATGAAACCCGGGTTTTAACC';
  const orfs = findOrfs(seq, { minAA: 3, strands: 'forward' });
  assert.equal(orfs[0]!.protein, 'MKPGF');
  assert.equal(orfs[0]!.start, 2);
  assert.equal(orfs[0]!.end, 20);
  const rev = findOrfs('GGTTAAAACCCGGGTTTCATGG', { minAA: 3, strands: 'reverse' });
  assert.equal(rev[0]!.protein, 'MKPGF');
  const u = codonUsage('ATGATGTAA');
  assert.equal(u.total, 3); assert.equal(u.stops, 1);
});

test('protein properties', () => {
  close(proteinMW('GGG'), 3 * 57.0519 + 18.01524, 1e-4);
  const pi = isoelectricPoint('DDDDEEEE');
  assert.ok(pi < 4, `acidic pI ${pi}`);
  assert.ok(isoelectricPoint('KKKKRRRR') > 10);
});

test('oligo properties', () => {
  const p = oligoProperties('AGCGGATAACAATTTCACACAGGA');
  assert.equal(p.length, 24);
  close(p.gc, (100 * 10) / 24, 1e-9);
  assert.ok(p.tmNN > 50 && p.tmNN < 70, `Tm ${p.tmNN}`);
  assert.ok(p.mw > 7000 && p.mw < 7600, `MW ${p.mw}`);
});

test('RNA folding', () => {
  const hp = 'GGGGAAAACCCC';
  const n = foldRna(hp, { method: 'nussinov' });
  assert.equal(n.pairs.length, 4);
  const z = foldRna('GGGCGCAAGCCCUUUUUGGGCGCAAGCCC', { method: 'energy' });
  assert.ok((z.energy ?? 0) < 0, `energy ${z.energy}`);
  assert.equal(parseDotBracket(z.dotBracket).length, z.pairs.length);
});

test('motifs and dot plot', () => {
  const hits = searchMotif('AAGAATTCTT', 'GAATTC', { type: 'DNA', bothStrands: true });
  assert.equal(hits.length, 1);
  assert.equal(searchMotif('ACGTACGT', 'ACGA', { type: 'DNA', mismatches: 1 }).length, 2);
  assert.equal(prositeToRegex('C-x(2,4)-[LIV]-{P}'), 'C.{2,4}[LIV][^P]');
  assert.equal(searchMotif('MCAACLKV', 'C-x(2)-C', { type: 'PROTEIN', mode: 'prosite' })[0]!.start, 1);
  const dp = dotPlot('ACGTACGT', 'ACGTACGT', { window: 4, stringency: 4, type: 'DNA' });
  assert.ok(dp.count >= 5);
});

test('BLAST XML parse', () => {
  const xml = `<BlastOutput><BlastOutput_program>blastn</BlastOutput_program><BlastOutput_db>nt</BlastOutput_db><BlastOutput_query-def>q1</BlastOutput_query-def><BlastOutput_query-len>10</BlastOutput_query-len><BlastOutput_iterations><Iteration><Iteration_hits><Hit><Hit_id>gi|1</Hit_id><Hit_def>Some &amp; thing</Hit_def><Hit_accession>AB1</Hit_accession><Hit_len>100</Hit_len><Hit_hsps><Hsp><Hsp_bit-score>20.1</Hsp_bit-score><Hsp_score>10</Hsp_score><Hsp_evalue>0.5</Hsp_evalue><Hsp_query-from>1</Hsp_query-from><Hsp_query-to>10</Hsp_query-to><Hsp_hit-from>5</Hsp_hit-from><Hsp_hit-to>14</Hsp_hit-to><Hsp_identity>10</Hsp_identity><Hsp_positive>10</Hsp_positive><Hsp_gaps>0</Hsp_gaps><Hsp_align-len>10</Hsp_align-len><Hsp_qseq>ACGTACGTAC</Hsp_qseq><Hsp_hseq>ACGTACGTAC</Hsp_hseq><Hsp_midline>||||||||||</Hsp_midline></Hsp></Hit_hsps></Hit></Iteration_hits></Iteration></BlastOutput_iterations></BlastOutput>`;
  const r = parseBlastXml(xml);
  assert.equal(r.hits.length, 1);
  assert.equal(r.hits[0]!.title, 'Some & thing');
  assert.equal(r.hits[0]!.hsps[0]!.sStart, 5);
});
