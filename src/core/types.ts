/**
 * Shared domain types for the BioBench core library.
 *
 * Conventions (every module must follow them):
 *  - Coordinates are 0-based, half-open [start, end). Convert to 1-based only for display / file formats.
 *  - Residue strings are stored as the user typed/imported them (case preserved). Gaps are always '-'
 *    ('.' and '~' are normalised to '-' on import).
 *  - Core modules are pure: no DOM, no Node/Electron APIs, no network (except src/core/web/*, which
 *    receives a `fetch` implementation as a parameter). They must run under `node --test`.
 *  - Long-running functions are synchronous and accept an optional `onProgress(fraction, message)`
 *    callback; the renderer runs them inside a Web Worker.
 */

export type SeqType = 'DNA' | 'RNA' | 'PROTEIN' | 'UNKNOWN';

export interface Qualifier {
  key: string;
  value: string;
}

export interface FeatureLocation {
  /** 0-based inclusive start (ungapped coordinates of the sequence) */
  start: number;
  /** 0-based exclusive end */
  end: number;
  /** 1 = forward, -1 = reverse (complement), 0 = not applicable */
  strand: 1 | -1 | 0;
  /** for join()/order() locations: the individual segments, in biological order */
  parts?: Array<{ start: number; end: number }>;
  partialStart?: boolean;
  partialEnd?: boolean;
}

export interface Feature {
  key: string; // e.g. "CDS", "gene", "misc_feature"
  location: FeatureLocation;
  qualifiers: Qualifier[];
}

export interface Sequence {
  /** unique within the running application (use newId()) */
  id: string;
  /** short title: FASTA id, LOCUS name, accession... (no whitespace) */
  name: string;
  /** free text: rest of the FASTA header, GenBank DEFINITION... */
  description: string;
  /** residues, possibly with '-' gaps when part of an alignment */
  residues: string;
  type: SeqType;
  /** annotation, ungapped coordinates */
  features: Feature[];
  /** locked sequences are skipped by editing operations (alignment editor lock) */
  locked?: boolean;
  /** extra metadata: organism, accession, version, molType, date, keywords, source... */
  meta?: Record<string, string>;
}

/** Text / binary sequence file formats understood by src/core/io */
export type FormatId =
  | 'fasta'
  | 'genbank'
  | 'embl'
  | 'pir'
  | 'phylip'
  | 'phylip-seq'
  | 'clustal'
  | 'msf'
  | 'mega'
  | 'nexus'
  | 'stockholm'
  | 'gcg'
  | 'raw'
  | 'abi'
  | 'scf';

export interface ParseResult {
  format: FormatId;
  sequences: Sequence[];
  /** non-fatal problems, shown to the user after import */
  warnings: string[];
  /** true when the file was an alignment format (or all sequences have equal length with gaps) */
  isAlignment: boolean;
}

/** Substitution matrix (protein or nucleotide) */
export interface ScoringMatrix {
  name: string; // "BLOSUM62", "PAM250", "IUB", ...
  kind: 'protein' | 'dna';
  /** symbols in matrix order, upper case, e.g. "ARNDCQEGHILKMFPSTWYVBZX*" */
  alphabet: string;
  /** row-major alphabet.length x alphabet.length */
  scores: Int16Array;
  /** score for any symbol not present in the alphabet */
  defaultScore: number;
}

/** Rooted or unrooted phylogenetic tree node (unrooted trees: root has >= 3 children) */
export interface TreeNode {
  name?: string;
  /** branch length to parent */
  length?: number;
  /** bootstrap / support value (0-100 or 0-1 as produced) */
  support?: number;
  children: TreeNode[];
}

export type ProgressFn = (fraction: number, message?: string) => void;

/* ---------- result / report payloads shown by the renderer ---------- */

export interface TextReport {
  kind: 'text';
  title: string;
  text: string; // monospaced plain text
}

export interface TableReport {
  kind: 'table';
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  note?: string;
}

export interface ChartSeries {
  name: string;
  /** [x, y] points, x ascending */
  points: Array<[number, number]>;
}

export interface ChartReport {
  kind: 'chart';
  chart: 'line' | 'bar' | 'area';
  title: string;
  xLabel: string;
  yLabel: string;
  series: ChartSeries[];
  /** optional horizontal reference lines */
  refLines?: Array<{ y: number; label: string }>;
  note?: string;
}

export interface MatrixReport {
  kind: 'matrix';
  title: string;
  labels: string[];
  /** square matrix values (e.g. identity 0..1, distances) */
  values: number[][];
  /** how to format cells */
  format: 'percent' | 'fixed3' | 'integer';
  note?: string;
}

export type Report = TextReport | TableReport | ChartReport | MatrixReport;
