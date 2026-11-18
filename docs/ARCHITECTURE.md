# BioBench — architecture and module contracts

BioBench is a clean-room desktop application whose feature set targets parity with the classic
BioEdit 7.2 sequence alignment editor (see `docs/feature-spec.md`). No BioEdit code, icons, help text
or branding is used.

## Stack

- Electron 45 (main + sandboxed preload + renderer), TypeScript with **erasable syntax only**
  (no `enum`, `namespace`, parameter properties, decorators). Relative imports always carry the
  `.ts` extension and type-only imports use `import type` (`verbatimModuleSyntax`).
- No runtime npm dependencies. Everything (algorithms, charts, editor) is implemented here.
- `npm test` runs `node --test` on `test/**/*.test.ts` (Node runs TS directly).
- `npm run typecheck` runs `tsc --noEmit`. `npm run build` bundles with esbuild into `dist/`.
- UI language: Simplified Chinese labels; technical terms may stay in English (ORF, RSCU, BLAST...).

## Layers

```
src/core/        pure TypeScript library (no DOM / Node / Electron). Unit-tested.
  types.ts       shared domain types (Sequence, Feature, ParseResult, ScoringMatrix, TreeNode, Report...)
  seq/           alphabet.ts, genetic-code.ts            (done — foundation for everything)
  io/            file formats
  trace/         ABI / SCF chromatogram parsing
  align/         matrices, pairwise, multiple alignment, alignment operations and column analyses
  analysis/      composition, codon usage, ORF, motifs, dot plot, restriction, primer, protein, RNA
  phylo/         distances, NJ/UPGMA, bootstrap/consensus, Newick, tree layout
  plasmid/       circular map layout model
  web/           NCBI BLAST URL API, Entrez E-utilities, local BLAST+ command builders/parsers
src/main/        Electron main process (windows, IPC, dialogs, settings, recent files, net)
src/preload/     contextBridge API `window.biobenchHost`
src/renderer/    UI (contracts.ts defines every cross-module interface)
  app.ts         entry: builds AppContext, menus, restores prefs
  host.ts        Host implementation (desktop bridge or browser fallback)
  store.ts, commands.ts, worker.ts, worker-client.ts
  ui/            menubar, toolbar, statusbar, workspace (tabs), dialogs/forms, toasts, report view
  editor/        canvas alignment editor
  views/         chart, matrix, tree, dotplot, trace, plasmid, restriction, rna, blast, sequence info
  actions/       menu commands: dialogs -> worker/core -> views
```

## Rules for every module

1. Own only the files assigned to you. Never edit another module's files, `package.json`,
   `tsconfig.json`, `src/core/types.ts`, `src/core/seq/*` or `src/renderer/contracts.ts`.
   If you need a change there, describe it in your final report instead.
2. Coordinates are 0-based half-open internally; 1-based only in user-facing text.
3. Core functions are synchronous, deterministic, and accept `onProgress?: ProgressFn` when slow.
4. Each core module has tests in `test/core/<module>.test.ts` with known-answer checks
   (published values, hand-computed examples, round-trips). Run them with
   `node --test test/core/<module>.test.ts`.
5. Run `npx tsc --noEmit -p tsconfig.json` and fix every error in your files (ignore errors that are
   only in files you do not own — other modules are being written concurrently).
6. No network access at runtime except `src/core/web/*` (which receives a fetch-like function).
   Reference data (matrices, enzyme lists) is embedded as TypeScript constants.

## Core module contracts

Signatures below are the public API other modules rely on. Modules may export more.
`Seq` = `Sequence` from types.ts.

### io (src/core/io/*)
```ts
// src/core/io/formats.ts
export interface FormatInfo { id: FormatId; label: string; extensions: string[]; alignment: boolean; canWrite: boolean; binary: boolean }
export const FORMATS: FormatInfo[];
export function detectFormat(text: string, fileName?: string): FormatId;
export function parseText(text: string, opts?: { format?: FormatId; fileName?: string }): ParseResult; // throws Error with a readable message
export function parseBinary(bytes: Uint8Array, fileName?: string): ParseResult;                      // ABI/SCF -> base-called sequence, meta.trace = '1'
export interface WriteOptions { lineWidth?: number; interleaved?: boolean; title?: string }
export function writeSequences(seqs: Seq[], format: FormatId, opts?: WriteOptions): string;
export function fileFilters(): Array<{ name: string; extensions: string[] }>;                        // for open/save dialogs
// src/core/io/features.ts
export function parseLocation(text: string): FeatureLocation;
export function formatLocation(loc: FeatureLocation): string;
export function extractFeature(seq: Seq, f: Feature): string;                                       // spliced, strand-aware
```
Formats: FASTA, GenBank (with features), EMBL, NBRF/PIR, PHYLIP (interleaved + sequential, relaxed
names), Clustal ALN, GCG MSF, MEGA, NEXUS, Stockholm, GCG single-sequence, raw/plain.

### trace (src/core/trace/*)
```ts
export interface TraceData {
  format: 'abi' | 'scf'; name: string;
  bases: string;            // base calls
  peaks: number[];          // sample index of each base call
  quality: number[];        // phred per base (may be empty)
  channels: { A: Uint16Array; C: Uint16Array; G: Uint16Array; T: Uint16Array };
  sampleCount: number; meta: Record<string, string>;
}
export function parseAbi(bytes: Uint8Array): TraceData;
export function parseScf(bytes: Uint8Array): TraceData;
export function parseTrace(bytes: Uint8Array, fileName?: string): TraceData;
export function reverseComplementTrace(t: TraceData): TraceData;
export function qualityTrim(t: TraceData, opts?: { window?: number; minMeanQ?: number }): { start: number; end: number };
```

### align (src/core/align/*)
```ts
// matrices.ts
export const MATRICES: Record<string, ScoringMatrix>;  // BLOSUM30/45/50/62/80/90, PAM30/70/120/250, GONNET250, IUB, CLUSTALW_DNA, IDENTITY_DNA
export function getMatrix(name: string): ScoringMatrix;
export function matrixNames(kind: 'protein' | 'dna'): string[];
export function score(m: ScoringMatrix, a: string, b: string): number;
export function makeDnaMatrix(match: number, mismatch: number): ScoringMatrix;
// pairwise.ts
export interface PairwiseOptions { mode: 'global' | 'local' | 'semiglobal'; matrix: ScoringMatrix | string; gapOpen: number; gapExtend: number }
export interface PairwiseResult { alignedA: string; alignedB: string; score: number; startA: number; endA: number; startB: number; endB: number;
  length: number; identities: number; similarities: number; gaps: number; identity: number; similarity: number; matchLine: string }
export function alignPair(a: string, b: string, opts: PairwiseOptions): PairwiseResult;
export function pairwiseReport(nameA: string, nameB: string, r: PairwiseResult, opts: PairwiseOptions): string;
// msa.ts
export interface MsaOptions { matrix?: string; gapOpen?: number; gapExtend?: number; guideTree?: 'nj' | 'upgma'; distance?: 'ktuple' | 'full'; refineIterations?: number; onProgress?: ProgressFn }
export interface MsaResult { aligned: string[]; guideTree: TreeNode; order: number[] }   // aligned[i] belongs to input i
export function alignMultiple(seqs: Array<{ name: string; residues: string }>, type: SeqType, opts?: MsaOptions): MsaResult;
export function profileAlign(a: string[], b: string[], type: SeqType, opts?: MsaOptions): { a: string[]; b: string[] };
// ops.ts  (alignment editing, all pure)
export function padRows(rows: string[]): string[];
export function insertGaps(row: string, col: number, count: number): string;
export function deleteRange(row: string, c0: number, c1: number): string;
export function removeGapOnlyColumns(rows: string[]): { rows: string[]; removed: number };
export function slide(row: string, c0: number, c1: number, delta: number): string | null; // move block into adjacent gaps
export function degapRows(rows: string[]): string[];
// columns.ts (column statistics & alignment analyses)
export interface ConsensusOptions { threshold: number; ignoreGaps: boolean; iupac: boolean }
export function consensus(rows: string[], type: SeqType, opts: ConsensusOptions): string;
export const SIMILARITY_GROUPS: string[];                       // protein similarity groups
export function shadeClasses(rows: string[], type: SeqType, mode: 'identity' | 'similarity', threshold: number, ref?: string): Uint8Array; // 0 none, 1 similar, 2 identical
export function identityMatrix(rows: string[], names: string[], type: SeqType): MatrixReport;
export function entropyPlot(rows: string[], type: SeqType, opts?: { gapsAsState?: boolean; window?: number }): ChartReport;
export function mutualInformation(rows: string[], type: SeqType, opts?: { minEntropy?: number; top?: number }): { report: TableReport; matrix: Float32Array; length: number };
export function positionalSummary(rows: string[], type: SeqType, c0?: number, c1?: number): TableReport;
export function translateAlignment(rows: string[], code: number, frame?: number): string[];
export function backTranslateAlignment(protRows: string[], ntSeqs: string[], code: number): { rows: string[]; warnings: string[] };
export function conservedRegions(rows: string[], type: SeqType, opts: { minLength: number; minIdentity: number }): TableReport;
```

### analysis (src/core/analysis/*)
```ts
// composition.ts
export function nucleotideStats(residues: string, name: string): TextReport;   // counts, %, GC, MW ss/ds, Tm estimate, extinction
export function proteinStats(residues: string, name: string): TextReport;      // composition, MW, pI, charge, extinction, GRAVY, instability, aliphatic
// codon.ts
export interface CodonUsage { counts: Uint32Array; total: number; ambiguous: number; stops: number; gc3: number; enc: number | null; rscu: Float64Array; fraction: Float64Array }
export function codonUsage(residues: string, opts?: { code?: number; frame?: number; start?: number; end?: number }): CodonUsage;
export function codonUsageReport(u: CodonUsage, name: string, code?: number): TextReport;
// orf.ts
export interface Orf { frame: FrameId; strand: 1 | -1; start: number; end: number; aaLength: number; hasStop: boolean; protein: string }
export function findOrfs(residues: string, opts?: { minAA?: number; start?: 'atg' | 'alternative' | 'any'; strands?: 'both' | 'forward' | 'reverse'; code?: number; partial?: boolean }): Orf[];
// motif.ts
export interface MotifHit { start: number; end: number; strand: 1 | -1; matched: string; mismatches: number }
export function searchMotif(residues: string, pattern: string, opts: { type: SeqType; bothStrands?: boolean; mismatches?: number; mode?: 'iupac' | 'prosite' | 'regex' }): MotifHit[];
// dotplot.ts
export interface DotPlotResult { lenA: number; lenB: number; window: number; stringency: number; dots: Uint32Array /* pairs i,j */; count: number }
export function dotPlot(a: string, b: string, opts: { window: number; stringency: number; type: SeqType; matrix?: string; maxDots?: number }): DotPlotResult;
// restriction.ts (+ enzymes.ts data)
export interface Enzyme { name: string; site: string; cut5: number; cut3: number; overhang: number; suppliers: string; isoschizomers?: string }
export const ENZYMES: Enzyme[];
export interface CutSite { enzyme: string; position: number /* top-strand cut, 0-based, cut before this index */; strand: 1 | -1; siteStart: number }
export interface RestrictionResult { length: number; circular: boolean; sites: CutSite[]; byEnzyme: Record<string, CutSite[]> }
export function findSites(residues: string, enzymes: Enzyme[], opts?: { circular?: boolean }): RestrictionResult;
export function digest(r: RestrictionResult, enzymeNames: string[]): Array<{ start: number; end: number; length: number; left: string; right: string }>;
export function restrictionReport(r: RestrictionResult, residues: string, name: string, opts?: { minCuts?: number; maxCuts?: number; showSequence?: boolean }): TextReport;
// primer.ts
export interface OligoProps { length: number; gc: number; tmBasic: number; tmSalt: number; tmNN: number; mw: number; extinction260: number; nmolPerOD: number; ugPerOD: number; deltaG: number }
export function oligoProperties(oligo: string, cond?: { naMM?: number; mgMM?: number; dntpMM?: number; oligoNM?: number }): OligoProps;
export function selfComplementarity(oligo: string): { hairpins: Array<{ stem: number; loop: number; dg: number; text: string }>; dimers: Array<{ score: number; text: string }> };
export function primerDimer(a: string, b: string): Array<{ score: number; text: string }>;
// protein.ts
export const HYDROPATHY_SCALES: Record<string, { name: string; values: Record<string, number> }>;
export function hydropathyProfile(protein: string, scale: string, window: number): ChartReport;
export function proteinMW(protein: string, mono?: boolean): number;
export function isoelectricPoint(protein: string, pkSet?: 'emboss' | 'expasy' | 'solomon'): number;
// rna.ts
export interface RnaFold { dotBracket: string; pairs: Array<[number, number]>; energy: number | null; method: string }
export function foldRna(seq: string, opts?: { minLoop?: number; method?: 'nussinov' | 'energy' }): RnaFold;
export function parseDotBracket(s: string): Array<[number, number]>;
export function covariation(rows: string[], opts?: { minMI?: number }): TableReport;
```

### phylo (src/core/phylo/*)
```ts
export type DnaModel = 'p' | 'jc69' | 'k2p' | 'f81' | 'tamura' | 'tn93' | 'logdet';
export type ProteinModel = 'p' | 'poisson' | 'kimura';
export function distanceMatrix(rows: string[], type: SeqType, model: string, opts?: { gamma?: number; pairwiseDeletion?: boolean }): number[][];
export function neighborJoining(d: number[][], names: string[]): TreeNode;
export function upgma(d: number[][], names: string[]): TreeNode;
export function bootstrapTrees(rows: string[], names: string[], type: SeqType, opts: { replicates: number; model: string; method: 'nj' | 'upgma'; seed?: number; onProgress?: ProgressFn }): { tree: TreeNode; support: TreeNode };
export function majorityConsensus(trees: TreeNode[], threshold?: number): TreeNode;
export function parseNewick(s: string): TreeNode;
export function toNewick(t: TreeNode, opts?: { lengths?: boolean; support?: boolean }): string;
export function midpointRoot(t: TreeNode): TreeNode;
export function ladderize(t: TreeNode): TreeNode;
export interface TreeLayout { nodes: Array<{ x: number; y: number; name?: string; support?: number; leaf: boolean; parent: number }>; width: number; height: number }
export function layoutTree(t: TreeNode, style: 'rectangular' | 'slanted' | 'radial' | 'circular', opts?: { useLengths?: boolean }): TreeLayout;
```

### plasmid (src/core/plasmid/*)
```ts
export interface PlasmidInput { name: string; length: number; features: Feature[]; sites: CutSite[]; circular: boolean }
export interface PlasmidLayout { arcs: Array<{ start: number; end: number; strand: number; label: string; track: number; color: string; kind: string }>; labels: Array<{ angle: number; text: string; track: number }>; ticks: number[] }
export function layoutPlasmid(input: PlasmidInput): PlasmidLayout;
```

### web (src/core/web/*)
```ts
export type HttpFn = (req: { url: string; method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: string; timeoutMs?: number }) => Promise<{ status: number; headers: Record<string, string>; body: string }>;
export interface BlastHit { accession: string; title: string; length: number; hsps: Array<{ score: number; bits: number; evalue: number; identity: number; positives: number; gaps: number; alignLength: number; qStart: number; qEnd: number; sStart: number; sEnd: number; qSeq: string; sSeq: string; midline: string }> }
export interface BlastResult { program: string; database: string; query: string; queryLength: number; hits: BlastHit[]; rid?: string }
export function submitBlast(http: HttpFn, q: { program: 'blastn' | 'blastp' | 'blastx' | 'tblastn' | 'tblastx'; database: string; sequence: string; expect?: number; hitlist?: number; megablast?: boolean }): Promise<{ rid: string; rtoe: number }>;
export function pollBlast(http: HttpFn, rid: string, opts?: { intervalMs?: number; timeoutMs?: number; signal?: AbortSignal; onStatus?: (s: string) => void; sleep?: (ms: number) => Promise<void> }): Promise<BlastResult>;
export function parseBlastXml(xml: string): BlastResult;
export function parseBlastTabular(text: string): BlastResult;
export function entrezFetch(http: HttpFn, ids: string[], db: 'nuccore' | 'protein', format: 'fasta' | 'gb'): Promise<string>;
export function entrezSearch(http: HttpFn, db: 'nuccore' | 'protein', term: string, retmax?: number): Promise<string[]>;
export function localBlastArgs(...): string[];  // command-line builder for BLAST+ (blastn/blastp/makeblastdb)
```

## Renderer

See `src/renderer/contracts.ts`. The renderer must also work in a normal browser (Host kind 'web'):
open via `<input type=file>`, save via download, no runProcess. This is how UI tests run.
