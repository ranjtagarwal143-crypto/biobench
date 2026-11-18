/**
 * Substitution (scoring) matrices used by pairwise / multiple alignment, dot plots and similarity shading.
 *
 * Data provenance (every table below is embedded verbatim, nothing is re-derived by hand):
 *  - BLOSUM30/45/50/62/80/90, PAM30/70/120/250, NUC.4.4: NCBI BLAST matrix files,
 *    https://ftp.ncbi.nlm.nih.gov/blast/matrices/<NAME>. When the module was written each file was also
 *    compared entry by entry with the copy shipped in Biopython
 *    (https://github.com/biopython/biopython/tree/master/Bio/Align/substitution_matrices/data) — identical
 *    for every matrix Biopython carries (all except BLOSUM30 and PAM120).
 *  - GONNET250, IUB, CLUSTALW_DNA: the integer arrays hard-coded in ClustalW 2.1
 *    (src/substitutionMatrix/matrices.h; residue orders from SubMatrix.cpp), see the comments at each table.
 *  - IDENTITY_DNA and makeDnaMatrix(): generated here (rules documented at makeDnaMatrix).
 *
 * All scores are integers (ScoringMatrix.scores is an Int16Array). Matrices whose published values are
 * fractional are stored multiplied by 10; MATRIX_INFO[name].scale records the factor (GONNET250: 10).
 *
 * Unknown symbols: score() is case-insensitive. A symbol missing from a matrix alphabet scores
 * `defaultScore`, except that nucleotide matrices without 'U' score U as T and nucleotide matrices
 * without 'X' score X as N. MATRIX_INFO[name].unknown explains each built-in default.
 */
import type { ScoringMatrix } from '../types.ts';

export type MatrixKind = 'protein' | 'dna';

export interface MatrixInfo {
  name: string;
  kind: MatrixKind;
  /** human-readable title for menus / reports */
  title: string;
  /** the published values were multiplied by this factor to give the stored integers (1 = as published) */
  scale: number;
  /** origin of the numbers */
  source: string;
  /** how symbols outside the alphabet are scored */
  unknown: string;
  /**
   * Suggested affine gap penalties in this matrix's units (a gap of length k costs open + (k-1)*extend):
   * the EMBOSS needle/water defaults 10 / 0.5, rescaled for matrices whose identities score far from ~5.
   */
  gapOpen: number;
  gapExtend: number;
}

/* ---------------- embedded reference data (generated from the files cited above) ---------------- */

/** BLOSUM30: https://ftp.ncbi.nlm.nih.gov/blast/matrices/BLOSUM30 (score table verbatim)
 *   Matrix made by matblas from blosum30.iij
 *   * column uses minimum score
 *   BLOSUM Clustered Scoring Matrix in 1/5 Bit Units
 *   Blocks Database = /data/blocks_5.0/blocks.dat
 *   Cluster Percentage: >= 30
 *   Entropy =   0.1424, Expected =  -0.1074
 */
const T_BLOSUM30 = `
   A  R  N  D  C  Q  E  G  H  I  L  K  M  F  P  S  T  W  Y  V  B  Z  X  *
A  4 -1  0  0 -3  1  0  0 -2  0 -1  0  1 -2 -1  1  1 -5 -4  1  0  0  0 -7
R -1  8 -2 -1 -2  3 -1 -2 -1 -3 -2  1  0 -1 -1 -1 -3  0  0 -1 -2  0 -1 -7
N  0 -2  8  1 -1 -1 -1  0 -1  0 -2  0  0 -1 -3  0  1 -7 -4 -2  4 -1  0 -7
D  0 -1  1  9 -3 -1  1 -1 -2 -4 -1  0 -3 -5 -1  0 -1 -4 -1 -2  5  0 -1 -7
C -3 -2 -1 -3 17 -2  1 -4 -5 -2  0 -3 -2 -3 -3 -2 -2 -2 -6 -2 -2  0 -2 -7
Q  1  3 -1 -1 -2  8  2 -2  0 -2 -2  0 -1 -3  0 -1  0 -1 -1 -3 -1  4  0 -7
E  0 -1 -1  1  1  2  6 -2  0 -3 -1  2 -1 -4  1  0 -2 -1 -2 -3  0  5 -1 -7
G  0 -2  0 -1 -4 -2 -2  8 -3 -1 -2 -1 -2 -3 -1  0 -2  1 -3 -3  0 -2 -1 -7
H -2 -1 -1 -2 -5  0  0 -3 14 -2 -1 -2  2 -3  1 -1 -2 -5  0 -3 -2  0 -1 -7
I  0 -3  0 -4 -2 -2 -3 -1 -2  6  2 -2  1  0 -3 -1  0 -3 -1  4 -2 -3  0 -7
L -1 -2 -2 -1  0 -2 -1 -2 -1  2  4 -2  2  2 -3 -2  0 -2  3  1 -1 -1  0 -7
K  0  1  0  0 -3  0  2 -1 -2 -2 -2  4  2 -1  1  0 -1 -2 -1 -2  0  1  0 -7
M  1  0  0 -3 -2 -1 -1 -2  2  1  2  2  6 -2 -4 -2  0 -3 -1  0 -2 -1  0 -7
F -2 -1 -1 -5 -3 -3 -4 -3 -3  0  2 -1 -2 10 -4 -1 -2  1  3  1 -3 -4 -1 -7
P -1 -1 -3 -1 -3  0  1 -1  1 -3 -3  1 -4 -4 11 -1  0 -3 -2 -4 -2  0 -1 -7
S  1 -1  0  0 -2 -1  0  0 -1 -1 -2  0 -2 -1 -1  4  2 -3 -2 -1  0 -1  0 -7
T  1 -3  1 -1 -2  0 -2 -2 -2  0  0 -1  0 -2  0  2  5 -5 -1  1  0 -1  0 -7
W -5  0 -7 -4 -2 -1 -1  1 -5 -3 -2 -2 -3  1 -3 -3 -5 20  5 -3 -5 -1 -2 -7
Y -4  0 -4 -1 -6 -1 -2 -3  0 -1  3 -1 -1  3 -2 -2 -1  5  9  1 -3 -2 -1 -7
V  1 -1 -2 -2 -2 -3 -3 -3 -3  4  1 -2  0  1 -4 -1  1 -3  1  5 -2 -3  0 -7
B  0 -2  4  5 -2 -1  0  0 -2 -2 -1  0 -2 -3 -2  0  0 -5 -3 -2  5  0 -1 -7
Z  0  0 -1  0  0  4  5 -2  0 -3 -1  1 -1 -4  0 -1 -1 -1 -2 -3  0  4  0 -7
X  0 -1  0 -1 -2  0 -1 -1 -1  0  0  0  0 -1 -1  0  0 -2 -1  0 -1  0 -1 -7
* -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7 -7  1
`;

/** BLOSUM45: https://ftp.ncbi.nlm.nih.gov/blast/matrices/BLOSUM45 (score table verbatim)
 *   Matrix made by matblas from blosum45.iij
 *   * column uses minimum score
 *   BLOSUM Clustered Scoring Matrix in 1/3 Bit Units
 *   Blocks Database = /data/blocks_5.0/blocks.dat
 *   Cluster Percentage: >= 45
 *   Entropy =   0.3795, Expected =  -0.2789
 */
const T_BLOSUM45 = `
   A  R  N  D  C  Q  E  G  H  I  L  K  M  F  P  S  T  W  Y  V  B  Z  X  *
A  5 -2 -1 -2 -1 -1 -1  0 -2 -1 -1 -1 -1 -2 -1  1  0 -2 -2  0 -1 -1  0 -5
R -2  7  0 -1 -3  1  0 -2  0 -3 -2  3 -1 -2 -2 -1 -1 -2 -1 -2 -1  0 -1 -5
N -1  0  6  2 -2  0  0  0  1 -2 -3  0 -2 -2 -2  1  0 -4 -2 -3  4  0 -1 -5
D -2 -1  2  7 -3  0  2 -1  0 -4 -3  0 -3 -4 -1  0 -1 -4 -2 -3  5  1 -1 -5
C -1 -3 -2 -3 12 -3 -3 -3 -3 -3 -2 -3 -2 -2 -4 -1 -1 -5 -3 -1 -2 -3 -2 -5
Q -1  1  0  0 -3  6  2 -2  1 -2 -2  1  0 -4 -1  0 -1 -2 -1 -3  0  4 -1 -5
E -1  0  0  2 -3  2  6 -2  0 -3 -2  1 -2 -3  0  0 -1 -3 -2 -3  1  4 -1 -5
G  0 -2  0 -1 -3 -2 -2  7 -2 -4 -3 -2 -2 -3 -2  0 -2 -2 -3 -3 -1 -2 -1 -5
H -2  0  1  0 -3  1  0 -2 10 -3 -2 -1  0 -2 -2 -1 -2 -3  2 -3  0  0 -1 -5
I -1 -3 -2 -4 -3 -2 -3 -4 -3  5  2 -3  2  0 -2 -2 -1 -2  0  3 -3 -3 -1 -5
L -1 -2 -3 -3 -2 -2 -2 -3 -2  2  5 -3  2  1 -3 -3 -1 -2  0  1 -3 -2 -1 -5
K -1  3  0  0 -3  1  1 -2 -1 -3 -3  5 -1 -3 -1 -1 -1 -2 -1 -2  0  1 -1 -5
M -1 -1 -2 -3 -2  0 -2 -2  0  2  2 -1  6  0 -2 -2 -1 -2  0  1 -2 -1 -1 -5
F -2 -2 -2 -4 -2 -4 -3 -3 -2  0  1 -3  0  8 -3 -2 -1  1  3  0 -3 -3 -1 -5
P -1 -2 -2 -1 -4 -1  0 -2 -2 -2 -3 -1 -2 -3  9 -1 -1 -3 -3 -3 -2 -1 -1 -5
S  1 -1  1  0 -1  0  0  0 -1 -2 -3 -1 -2 -2 -1  4  2 -4 -2 -1  0  0  0 -5
T  0 -1  0 -1 -1 -1 -1 -2 -2 -1 -1 -1 -1 -1 -1  2  5 -3 -1  0  0 -1  0 -5
W -2 -2 -4 -4 -5 -2 -3 -2 -3 -2 -2 -2 -2  1 -3 -4 -3 15  3 -3 -4 -2 -2 -5
Y -2 -1 -2 -2 -3 -1 -2 -3  2  0  0 -1  0  3 -3 -2 -1  3  8 -1 -2 -2 -1 -5
V  0 -2 -3 -3 -1 -3 -3 -3 -3  3  1 -2  1  0 -3 -1  0 -3 -1  5 -3 -3 -1 -5
B -1 -1  4  5 -2  0  1 -1  0 -3 -3  0 -2 -3 -2  0  0 -4 -2 -3  4  2 -1 -5
Z -1  0  0  1 -3  4  4 -2  0 -3 -2  1 -1 -3 -1  0 -1 -2 -2 -3  2  4 -1 -5
X  0 -1 -1 -1 -2 -1 -1 -1 -1 -1 -1 -1 -1 -1 -1  0  0 -2 -1 -1 -1 -1 -1 -5
* -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5  1
`;

/** BLOSUM50: https://ftp.ncbi.nlm.nih.gov/blast/matrices/BLOSUM50 (score table verbatim)
 *   Matrix made by matblas from blosum50.iij
 *   * column uses minimum score
 *   BLOSUM Clustered Scoring Matrix in 1/3 Bit Units
 *   Blocks Database = /data/blocks_5.0/blocks.dat
 *   Cluster Percentage: >= 50
 *   Entropy =   0.4808, Expected =  -0.3573
 */
const T_BLOSUM50 = `
   A  R  N  D  C  Q  E  G  H  I  L  K  M  F  P  S  T  W  Y  V  B  Z  X  *
A  5 -2 -1 -2 -1 -1 -1  0 -2 -1 -2 -1 -1 -3 -1  1  0 -3 -2  0 -2 -1 -1 -5
R -2  7 -1 -2 -4  1  0 -3  0 -4 -3  3 -2 -3 -3 -1 -1 -3 -1 -3 -1  0 -1 -5
N -1 -1  7  2 -2  0  0  0  1 -3 -4  0 -2 -4 -2  1  0 -4 -2 -3  4  0 -1 -5
D -2 -2  2  8 -4  0  2 -1 -1 -4 -4 -1 -4 -5 -1  0 -1 -5 -3 -4  5  1 -1 -5
C -1 -4 -2 -4 13 -3 -3 -3 -3 -2 -2 -3 -2 -2 -4 -1 -1 -5 -3 -1 -3 -3 -2 -5
Q -1  1  0  0 -3  7  2 -2  1 -3 -2  2  0 -4 -1  0 -1 -1 -1 -3  0  4 -1 -5
E -1  0  0  2 -3  2  6 -3  0 -4 -3  1 -2 -3 -1 -1 -1 -3 -2 -3  1  5 -1 -5
G  0 -3  0 -1 -3 -2 -3  8 -2 -4 -4 -2 -3 -4 -2  0 -2 -3 -3 -4 -1 -2 -2 -5
H -2  0  1 -1 -3  1  0 -2 10 -4 -3  0 -1 -1 -2 -1 -2 -3  2 -4  0  0 -1 -5
I -1 -4 -3 -4 -2 -3 -4 -4 -4  5  2 -3  2  0 -3 -3 -1 -3 -1  4 -4 -3 -1 -5
L -2 -3 -4 -4 -2 -2 -3 -4 -3  2  5 -3  3  1 -4 -3 -1 -2 -1  1 -4 -3 -1 -5
K -1  3  0 -1 -3  2  1 -2  0 -3 -3  6 -2 -4 -1  0 -1 -3 -2 -3  0  1 -1 -5
M -1 -2 -2 -4 -2  0 -2 -3 -1  2  3 -2  7  0 -3 -2 -1 -1  0  1 -3 -1 -1 -5
F -3 -3 -4 -5 -2 -4 -3 -4 -1  0  1 -4  0  8 -4 -3 -2  1  4 -1 -4 -4 -2 -5
P -1 -3 -2 -1 -4 -1 -1 -2 -2 -3 -4 -1 -3 -4 10 -1 -1 -4 -3 -3 -2 -1 -2 -5
S  1 -1  1  0 -1  0 -1  0 -1 -3 -3  0 -2 -3 -1  5  2 -4 -2 -2  0  0 -1 -5
T  0 -1  0 -1 -1 -1 -1 -2 -2 -1 -1 -1 -1 -2 -1  2  5 -3 -2  0  0 -1  0 -5
W -3 -3 -4 -5 -5 -1 -3 -3 -3 -3 -2 -3 -1  1 -4 -4 -3 15  2 -3 -5 -2 -3 -5
Y -2 -1 -2 -3 -3 -1 -2 -3  2 -1 -1 -2  0  4 -3 -2 -2  2  8 -1 -3 -2 -1 -5
V  0 -3 -3 -4 -1 -3 -3 -4 -4  4  1 -3  1 -1 -3 -2  0 -3 -1  5 -4 -3 -1 -5
B -2 -1  4  5 -3  0  1 -1  0 -4 -4  0 -3 -4 -2  0  0 -5 -3 -4  5  2 -1 -5
Z -1  0  0  1 -3  4  5 -2  0 -3 -3  1 -1 -4 -1  0 -1 -2 -2 -3  2  5 -1 -5
X -1 -1 -1 -1 -2 -1 -1 -2 -1 -1 -1 -1 -1 -2 -2 -1  0 -3 -1 -1 -1 -1 -1 -5
* -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5 -5  1
`;

/** BLOSUM62: https://ftp.ncbi.nlm.nih.gov/blast/matrices/BLOSUM62 (score table verbatim)
 *   Matrix made by matblas from blosum62.iij
 *   * column uses minimum score
 *   BLOSUM Clustered Scoring Matrix in 1/2 Bit Units
 *   Blocks Database = /data/blocks_5.0/blocks.dat
 *   Cluster Percentage: >= 62
 *   Entropy =   0.6979, Expected =  -0.5209
 */
const T_BLOSUM62 = `
   A  R  N  D  C  Q  E  G  H  I  L  K  M  F  P  S  T  W  Y  V  B  Z  X  *
A  4 -1 -2 -2  0 -1 -1  0 -2 -1 -1 -1 -1 -2 -1  1  0 -3 -2  0 -2 -1  0 -4
R -1  5  0 -2 -3  1  0 -2  0 -3 -2  2 -1 -3 -2 -1 -1 -3 -2 -3 -1  0 -1 -4
N -2  0  6  1 -3  0  0  0  1 -3 -3  0 -2 -3 -2  1  0 -4 -2 -3  3  0 -1 -4
D -2 -2  1  6 -3  0  2 -1 -1 -3 -4 -1 -3 -3 -1  0 -1 -4 -3 -3  4  1 -1 -4
C  0 -3 -3 -3  9 -3 -4 -3 -3 -1 -1 -3 -1 -2 -3 -1 -1 -2 -2 -1 -3 -3 -2 -4
Q -1  1  0  0 -3  5  2 -2  0 -3 -2  1  0 -3 -1  0 -1 -2 -1 -2  0  3 -1 -4
E -1  0  0  2 -4  2  5 -2  0 -3 -3  1 -2 -3 -1  0 -1 -3 -2 -2  1  4 -1 -4
G  0 -2  0 -1 -3 -2 -2  6 -2 -4 -4 -2 -3 -3 -2  0 -2 -2 -3 -3 -1 -2 -1 -4
H -2  0  1 -1 -3  0  0 -2  8 -3 -3 -1 -2 -1 -2 -1 -2 -2  2 -3  0  0 -1 -4
I -1 -3 -3 -3 -1 -3 -3 -4 -3  4  2 -3  1  0 -3 -2 -1 -3 -1  3 -3 -3 -1 -4
L -1 -2 -3 -4 -1 -2 -3 -4 -3  2  4 -2  2  0 -3 -2 -1 -2 -1  1 -4 -3 -1 -4
K -1  2  0 -1 -3  1  1 -2 -1 -3 -2  5 -1 -3 -1  0 -1 -3 -2 -2  0  1 -1 -4
M -1 -1 -2 -3 -1  0 -2 -3 -2  1  2 -1  5  0 -2 -1 -1 -1 -1  1 -3 -1 -1 -4
F -2 -3 -3 -3 -2 -3 -3 -3 -1  0  0 -3  0  6 -4 -2 -2  1  3 -1 -3 -3 -1 -4
P -1 -2 -2 -1 -3 -1 -1 -2 -2 -3 -3 -1 -2 -4  7 -1 -1 -4 -3 -2 -2 -1 -2 -4
S  1 -1  1  0 -1  0  0  0 -1 -2 -2  0 -1 -2 -1  4  1 -3 -2 -2  0  0  0 -4
T  0 -1  0 -1 -1 -1 -1 -2 -2 -1 -1 -1 -1 -2 -1  1  5 -2 -2  0 -1 -1  0 -4
W -3 -3 -4 -4 -2 -2 -3 -2 -2 -3 -2 -3 -1  1 -4 -3 -2 11  2 -3 -4 -3 -2 -4
Y -2 -2 -2 -3 -2 -1 -2 -3  2 -1 -1 -2 -1  3 -3 -2 -2  2  7 -1 -3 -2 -1 -4
V  0 -3 -3 -3 -1 -2 -2 -3 -3  3  1 -2  1 -1 -2 -2  0 -3 -1  4 -3 -2 -1 -4
B -2 -1  3  4 -3  0  1 -1  0 -3 -4  0 -3 -3 -2  0 -1 -4 -3 -3  4  1 -1 -4
Z -1  0  0  1 -3  3  4 -2  0 -3 -3  1 -1 -3 -1  0 -1 -3 -2 -2  1  4 -1 -4
X  0 -1 -1 -1 -2 -1 -1 -1 -1 -1 -1 -1 -1 -1 -2  0  0 -2 -1 -1 -1 -1 -1 -4
* -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4 -4  1
`;

/** BLOSUM80: https://ftp.ncbi.nlm.nih.gov/blast/matrices/BLOSUM80 (score table verbatim)
 *   Matrix made by matblas from blosum80_3.iij
 *   * column uses minimum score
 *   BLOSUM Clustered Scoring Matrix in 1/3 Bit Units
 *   Blocks Database = /data/blocks_5.0/blocks.dat
 *   Cluster Percentage: >= 80
 *   Entropy =   0.9868, Expected =  -0.7442
 */
const T_BLOSUM80 = `
   A  R  N  D  C  Q  E  G  H  I  L  K  M  F  P  S  T  W  Y  V  B  Z  X  *
A  7 -3 -3 -3 -1 -2 -2  0 -3 -3 -3 -1 -2 -4 -1  2  0 -5 -4 -1 -3 -2 -1 -8
R -3  9 -1 -3 -6  1 -1 -4  0 -5 -4  3 -3 -5 -3 -2 -2 -5 -4 -4 -2  0 -2 -8
N -3 -1  9  2 -5  0 -1 -1  1 -6 -6  0 -4 -6 -4  1  0 -7 -4 -5  5 -1 -2 -8
D -3 -3  2 10 -7 -1  2 -3 -2 -7 -7 -2 -6 -6 -3 -1 -2 -8 -6 -6  6  1 -3 -8
C -1 -6 -5 -7 13 -5 -7 -6 -7 -2 -3 -6 -3 -4 -6 -2 -2 -5 -5 -2 -6 -7 -4 -8
Q -2  1  0 -1 -5  9  3 -4  1 -5 -4  2 -1 -5 -3 -1 -1 -4 -3 -4 -1  5 -2 -8
E -2 -1 -1  2 -7  3  8 -4  0 -6 -6  1 -4 -6 -2 -1 -2 -6 -5 -4  1  6 -2 -8
G  0 -4 -1 -3 -6 -4 -4  9 -4 -7 -7 -3 -5 -6 -5 -1 -3 -6 -6 -6 -2 -4 -3 -8
H -3  0  1 -2 -7  1  0 -4 12 -6 -5 -1 -4 -2 -4 -2 -3 -4  3 -5 -1  0 -2 -8
I -3 -5 -6 -7 -2 -5 -6 -7 -6  7  2 -5  2 -1 -5 -4 -2 -5 -3  4 -6 -6 -2 -8
L -3 -4 -6 -7 -3 -4 -6 -7 -5  2  6 -4  3  0 -5 -4 -3 -4 -2  1 -7 -5 -2 -8
K -1  3  0 -2 -6  2  1 -3 -1 -5 -4  8 -3 -5 -2 -1 -1 -6 -4 -4 -1  1 -2 -8
M -2 -3 -4 -6 -3 -1 -4 -5 -4  2  3 -3  9  0 -4 -3 -1 -3 -3  1 -5 -3 -2 -8
F -4 -5 -6 -6 -4 -5 -6 -6 -2 -1  0 -5  0 10 -6 -4 -4  0  4 -2 -6 -6 -3 -8
P -1 -3 -4 -3 -6 -3 -2 -5 -4 -5 -5 -2 -4 -6 12 -2 -3 -7 -6 -4 -4 -2 -3 -8
S  2 -2  1 -1 -2 -1 -1 -1 -2 -4 -4 -1 -3 -4 -2  7  2 -6 -3 -3  0 -1 -1 -8
T  0 -2  0 -2 -2 -1 -2 -3 -3 -2 -3 -1 -1 -4 -3  2  8 -5 -3  0 -1 -2 -1 -8
W -5 -5 -7 -8 -5 -4 -6 -6 -4 -5 -4 -6 -3  0 -7 -6 -5 16  3 -5 -8 -5 -5 -8
Y -4 -4 -4 -6 -5 -3 -5 -6  3 -3 -2 -4 -3  4 -6 -3 -3  3 11 -3 -5 -4 -3 -8
V -1 -4 -5 -6 -2 -4 -4 -6 -5  4  1 -4  1 -2 -4 -3  0 -5 -3  7 -6 -4 -2 -8
B -3 -2  5  6 -6 -1  1 -2 -1 -6 -7 -1 -5 -6 -4  0 -1 -8 -5 -6  6  0 -3 -8
Z -2  0 -1  1 -7  5  6 -4  0 -6 -5  1 -3 -6 -2 -1 -2 -5 -4 -4  0  6 -1 -8
X -1 -2 -2 -3 -4 -2 -2 -3 -2 -2 -2 -2 -2 -3 -3 -1 -1 -5 -3 -2 -3 -1 -2 -8
* -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8  1
`;

/** BLOSUM90: https://ftp.ncbi.nlm.nih.gov/blast/matrices/BLOSUM90 (score table verbatim)
 *   Matrix made by matblas from blosum90.iij
 *   * column uses minimum score
 *   BLOSUM Clustered Scoring Matrix in 1/2 Bit Units
 *   Blocks Database = /data/blocks_5.0/blocks.dat
 *   Cluster Percentage: >= 90
 *   Entropy =   1.1806, Expected =  -0.8887
 */
const T_BLOSUM90 = `
   A  R  N  D  C  Q  E  G  H  I  L  K  M  F  P  S  T  W  Y  V  B  Z  X  *
A  5 -2 -2 -3 -1 -1 -1  0 -2 -2 -2 -1 -2 -3 -1  1  0 -4 -3 -1 -2 -1 -1 -6
R -2  6 -1 -3 -5  1 -1 -3  0 -4 -3  2 -2 -4 -3 -1 -2 -4 -3 -3 -2  0 -2 -6
N -2 -1  7  1 -4  0 -1 -1  0 -4 -4  0 -3 -4 -3  0  0 -5 -3 -4  4 -1 -2 -6
D -3 -3  1  7 -5 -1  1 -2 -2 -5 -5 -1 -4 -5 -3 -1 -2 -6 -4 -5  4  0 -2 -6
C -1 -5 -4 -5  9 -4 -6 -4 -5 -2 -2 -4 -2 -3 -4 -2 -2 -4 -4 -2 -4 -5 -3 -6
Q -1  1  0 -1 -4  7  2 -3  1 -4 -3  1  0 -4 -2 -1 -1 -3 -3 -3 -1  4 -1 -6
E -1 -1 -1  1 -6  2  6 -3 -1 -4 -4  0 -3 -5 -2 -1 -1 -5 -4 -3  0  4 -2 -6
G  0 -3 -1 -2 -4 -3 -3  6 -3 -5 -5 -2 -4 -5 -3 -1 -3 -4 -5 -5 -2 -3 -2 -6
H -2  0  0 -2 -5  1 -1 -3  8 -4 -4 -1 -3 -2 -3 -2 -2 -3  1 -4 -1  0 -2 -6
I -2 -4 -4 -5 -2 -4 -4 -5 -4  5  1 -4  1 -1 -4 -3 -1 -4 -2  3 -5 -4 -2 -6
L -2 -3 -4 -5 -2 -3 -4 -5 -4  1  5 -3  2  0 -4 -3 -2 -3 -2  0 -5 -4 -2 -6
K -1  2  0 -1 -4  1  0 -2 -1 -4 -3  6 -2 -4 -2 -1 -1 -5 -3 -3 -1  1 -1 -6
M -2 -2 -3 -4 -2  0 -3 -4 -3  1  2 -2  7 -1 -3 -2 -1 -2 -2  0 -4 -2 -1 -6
F -3 -4 -4 -5 -3 -4 -5 -5 -2 -1  0 -4 -1  7 -4 -3 -3  0  3 -2 -4 -4 -2 -6
P -1 -3 -3 -3 -4 -2 -2 -3 -3 -4 -4 -2 -3 -4  8 -2 -2 -5 -4 -3 -3 -2 -2 -6
S  1 -1  0 -1 -2 -1 -1 -1 -2 -3 -3 -1 -2 -3 -2  5  1 -4 -3 -2  0 -1 -1 -6
T  0 -2  0 -2 -2 -1 -1 -3 -2 -1 -2 -1 -1 -3 -2  1  6 -4 -2 -1 -1 -1 -1 -6
W -4 -4 -5 -6 -4 -3 -5 -4 -3 -4 -3 -5 -2  0 -5 -4 -4 11  2 -3 -6 -4 -3 -6
Y -3 -3 -3 -4 -4 -3 -4 -5  1 -2 -2 -3 -2  3 -4 -3 -2  2  8 -3 -4 -3 -2 -6
V -1 -3 -4 -5 -2 -3 -3 -5 -4  3  0 -3  0 -2 -3 -2 -1 -3 -3  5 -4 -3 -2 -6
B -2 -2  4  4 -4 -1  0 -2 -1 -5 -5 -1 -4 -4 -3  0 -1 -6 -4 -4  4  0 -2 -6
Z -1  0 -1  0 -5  4  4 -3  0 -4 -4  1 -2 -4 -2 -1 -1 -4 -3 -3  0  4 -1 -6
X -1 -2 -2 -2 -3 -1 -2 -2 -2 -2 -2 -1 -1 -2 -2 -1 -1 -3 -2 -2 -2 -1 -2 -6
* -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6 -6  1
`;

/** PAM30: https://ftp.ncbi.nlm.nih.gov/blast/matrices/PAM30 (score table verbatim)
 *   PAM 30 substitution matrix, scale = ln(2)/2 = 0.346574
 *   Expected score = -5.06, Entropy = 2.57 bits
 *   Lowest score = -17, Highest score = 13
 */
const T_PAM30 = `
    A   R   N   D   C   Q   E   G   H   I   L   K   M   F   P   S   T   W   Y   V   B   Z   X   *
A   6  -7  -4  -3  -6  -4  -2  -2  -7  -5  -6  -7  -5  -8  -2   0  -1 -13  -8  -2  -3  -3  -3 -17
R  -7   8  -6 -10  -8  -2  -9  -9  -2  -5  -8   0  -4  -9  -4  -3  -6  -2 -10  -8  -7  -4  -6 -17
N  -4  -6   8   2 -11  -3  -2  -3   0  -5  -7  -1  -9  -9  -6   0  -2  -8  -4  -8   6  -3  -3 -17
D  -3 -10   2   8 -14  -2   2  -3  -4  -7 -12  -4 -11 -15  -8  -4  -5 -15 -11  -8   6   1  -5 -17
C  -6  -8 -11 -14  10 -14 -14  -9  -7  -6 -15 -14 -13 -13  -8  -3  -8 -15  -4  -6 -12 -14  -9 -17
Q  -4  -2  -3  -2 -14   8   1  -7   1  -8  -5  -3  -4 -13  -3  -5  -5 -13 -12  -7  -3   6  -5 -17
E  -2  -9  -2   2 -14   1   8  -4  -5  -5  -9  -4  -7 -14  -5  -4  -6 -17  -8  -6   1   6  -5 -17
G  -2  -9  -3  -3  -9  -7  -4   6  -9 -11 -10  -7  -8  -9  -6  -2  -6 -15 -14  -5  -3  -5  -5 -17
H  -7  -2   0  -4  -7   1  -5  -9   9  -9  -6  -6 -10  -6  -4  -6  -7  -7  -3  -6  -1  -1  -5 -17
I  -5  -5  -5  -7  -6  -8  -5 -11  -9   8  -1  -6  -1  -2  -8  -7  -2 -14  -6   2  -6  -6  -5 -17
L  -6  -8  -7 -12 -15  -5  -9 -10  -6  -1   7  -8   1  -3  -7  -8  -7  -6  -7  -2  -9  -7  -6 -17
K  -7   0  -1  -4 -14  -3  -4  -7  -6  -6  -8   7  -2 -14  -6  -4  -3 -12  -9  -9  -2  -4  -5 -17
M  -5  -4  -9 -11 -13  -4  -7  -8 -10  -1   1  -2  11  -4  -8  -5  -4 -13 -11  -1 -10  -5  -5 -17
F  -8  -9  -9 -15 -13 -13 -14  -9  -6  -2  -3 -14  -4   9 -10  -6  -9  -4   2  -8 -10 -13  -8 -17
P  -2  -4  -6  -8  -8  -3  -5  -6  -4  -8  -7  -6  -8 -10   8  -2  -4 -14 -13  -6  -7  -4  -5 -17
S   0  -3   0  -4  -3  -5  -4  -2  -6  -7  -8  -4  -5  -6  -2   6   0  -5  -7  -6  -1  -5  -3 -17
T  -1  -6  -2  -5  -8  -5  -6  -6  -7  -2  -7  -3  -4  -9  -4   0   7 -13  -6  -3  -3  -6  -4 -17
W -13  -2  -8 -15 -15 -13 -17 -15  -7 -14  -6 -12 -13  -4 -14  -5 -13  13  -5 -15 -10 -14 -11 -17
Y  -8 -10  -4 -11  -4 -12  -8 -14  -3  -6  -7  -9 -11   2 -13  -7  -6  -5  10  -7  -6  -9  -7 -17
V  -2  -8  -8  -8  -6  -7  -6  -5  -6   2  -2  -9  -1  -8  -6  -6  -3 -15  -7   7  -8  -6  -5 -17
B  -3  -7   6   6 -12  -3   1  -3  -1  -6  -9  -2 -10 -10  -7  -1  -3 -10  -6  -8   6   0  -5 -17
Z  -3  -4  -3   1 -14   6   6  -5  -1  -6  -7  -4  -5 -13  -4  -5  -6 -14  -9  -6   0   6  -5 -17
X  -3  -6  -3  -5  -9  -5  -5  -5  -5  -5  -6  -5  -5  -8  -5  -3  -4 -11  -7  -5  -5  -5  -5 -17
* -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17 -17   1
`;

/** PAM70: https://ftp.ncbi.nlm.nih.gov/blast/matrices/PAM70 (score table verbatim)
 *   PAM 70 substitution matrix, scale = ln(2)/2 = 0.346574
 *   Expected score = -2.77, Entropy = 1.60 bits
 *   Lowest score = -11, Highest score = 13
 */
const T_PAM70 = `
    A   R   N   D   C   Q   E   G   H   I   L   K   M   F   P   S   T   W   Y   V   B   Z   X   *
A   5  -4  -2  -1  -4  -2  -1   0  -4  -2  -4  -4  -3  -6   0   1   1  -9  -5  -1  -1  -1  -2 -11
R  -4   8  -3  -6  -5   0  -5  -6   0  -3  -6   2  -2  -7  -2  -1  -4   0  -7  -5  -4  -2  -3 -11
N  -2  -3   6   3  -7  -1   0  -1   1  -3  -5   0  -5  -6  -3   1   0  -6  -3  -5   5  -1  -2 -11
D  -1  -6   3   6  -9   0   3  -1  -1  -5  -8  -2  -7 -10  -4  -1  -2 -10  -7  -5   5   2  -3 -11
C  -4  -5  -7  -9   9  -9  -9  -6  -5  -4 -10  -9  -9  -8  -5  -1  -5 -11  -2  -4  -8  -9  -6 -11
Q  -2   0  -1   0  -9   7   2  -4   2  -5  -3  -1  -2  -9  -1  -3  -3  -8  -8  -4  -1   5  -2 -11
E  -1  -5   0   3  -9   2   6  -2  -2  -4  -6  -2  -4  -9  -3  -2  -3 -11  -6  -4   2   5  -3 -11
G   0  -6  -1  -1  -6  -4  -2   6  -6  -6  -7  -5  -6  -7  -3   0  -3 -10  -9  -3  -1  -3  -3 -11
H  -4   0   1  -1  -5   2  -2  -6   8  -6  -4  -3  -6  -4  -2  -3  -4  -5  -1  -4   0   1  -3 -11
I  -2  -3  -3  -5  -4  -5  -4  -6  -6   7   1  -4   1   0  -5  -4  -1  -9  -4   3  -4  -4  -3 -11
L  -4  -6  -5  -8 -10  -3  -6  -7  -4   1   6  -5   2  -1  -5  -6  -4  -4  -4   0  -6  -4  -4 -11
K  -4   2   0  -2  -9  -1  -2  -5  -3  -4  -5   6   0  -9  -4  -2  -1  -7  -7  -6  -1  -2  -3 -11
M  -3  -2  -5  -7  -9  -2  -4  -6  -6   1   2   0  10  -2  -5  -3  -2  -8  -7   0  -6  -3  -3 -11
F  -6  -7  -6 -10  -8  -9  -9  -7  -4   0  -1  -9  -2   8  -7  -4  -6  -2   4  -5  -7  -9  -5 -11
P   0  -2  -3  -4  -5  -1  -3  -3  -2  -5  -5  -4  -5  -7   7   0  -2  -9  -9  -3  -4  -2  -3 -11
S   1  -1   1  -1  -1  -3  -2   0  -3  -4  -6  -2  -3  -4   0   5   2  -3  -5  -3   0  -2  -1 -11
T   1  -4   0  -2  -5  -3  -3  -3  -4  -1  -4  -1  -2  -6  -2   2   6  -8  -4  -1  -1  -3  -2 -11
W  -9   0  -6 -10 -11  -8 -11 -10  -5  -9  -4  -7  -8  -2  -9  -3  -8  13  -3 -10  -7 -10  -7 -11
Y  -5  -7  -3  -7  -2  -8  -6  -9  -1  -4  -4  -7  -7   4  -9  -5  -4  -3   9  -5  -4  -7  -5 -11
V  -1  -5  -5  -5  -4  -4  -4  -3  -4   3   0  -6   0  -5  -3  -3  -1 -10  -5   6  -5  -4  -2 -11
B  -1  -4   5   5  -8  -1   2  -1   0  -4  -6  -1  -6  -7  -4   0  -1  -7  -4  -5   5   1  -2 -11
Z  -1  -2  -1   2  -9   5   5  -3   1  -4  -4  -2  -3  -9  -2  -2  -3 -10  -7  -4   1   5  -3 -11
X  -2  -3  -2  -3  -6  -2  -3  -3  -3  -3  -4  -3  -3  -5  -3  -1  -2  -7  -5  -2  -2  -3  -3 -11
* -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11 -11   1
`;

/** PAM120: https://ftp.ncbi.nlm.nih.gov/blast/matrices/PAM120 (score table verbatim)
 *   PAM 120 substitution matrix, scale = ln(2)/2 = 0.346574
 *   Expected score = -1.64, Entropy = 0.979 bits
 *   Lowest score = -8, Highest score = 12
 */
const T_PAM120 = `
   A  R  N  D  C  Q  E  G  H  I  L  K  M  F  P  S  T  W  Y  V  B  Z  X  *
A  3 -3 -1  0 -3 -1  0  1 -3 -1 -3 -2 -2 -4  1  1  1 -7 -4  0  0 -1 -1 -8
R -3  6 -1 -3 -4  1 -3 -4  1 -2 -4  2 -1 -5 -1 -1 -2  1 -5 -3 -2 -1 -2 -8
N -1 -1  4  2 -5  0  1  0  2 -2 -4  1 -3 -4 -2  1  0 -4 -2 -3  3  0 -1 -8
D  0 -3  2  5 -7  1  3  0  0 -3 -5 -1 -4 -7 -3  0 -1 -8 -5 -3  4  3 -2 -8
C -3 -4 -5 -7  9 -7 -7 -4 -4 -3 -7 -7 -6 -6 -4  0 -3 -8 -1 -3 -6 -7 -4 -8
Q -1  1  0  1 -7  6  2 -3  3 -3 -2  0 -1 -6  0 -2 -2 -6 -5 -3  0  4 -1 -8
E  0 -3  1  3 -7  2  5 -1 -1 -3 -4 -1 -3 -7 -2 -1 -2 -8 -5 -3  3  4 -1 -8
G  1 -4  0  0 -4 -3 -1  5 -4 -4 -5 -3 -4 -5 -2  1 -1 -8 -6 -2  0 -2 -2 -8
H -3  1  2  0 -4  3 -1 -4  7 -4 -3 -2 -4 -3 -1 -2 -3 -3 -1 -3  1  1 -2 -8
I -1 -2 -2 -3 -3 -3 -3 -4 -4  6  1 -3  1  0 -3 -2  0 -6 -2  3 -3 -3 -1 -8
L -3 -4 -4 -5 -7 -2 -4 -5 -3  1  5 -4  3  0 -3 -4 -3 -3 -2  1 -4 -3 -2 -8
K -2  2  1 -1 -7  0 -1 -3 -2 -3 -4  5  0 -7 -2 -1 -1 -5 -5 -4  0 -1 -2 -8
M -2 -1 -3 -4 -6 -1 -3 -4 -4  1  3  0  8 -1 -3 -2 -1 -6 -4  1 -4 -2 -2 -8
F -4 -5 -4 -7 -6 -6 -7 -5 -3  0  0 -7 -1  8 -5 -3 -4 -1  4 -3 -5 -6 -3 -8
P  1 -1 -2 -3 -4  0 -2 -2 -1 -3 -3 -2 -3 -5  6  1 -1 -7 -6 -2 -2 -1 -2 -8
S  1 -1  1  0  0 -2 -1  1 -2 -2 -4 -1 -2 -3  1  3  2 -2 -3 -2  0 -1 -1 -8
T  1 -2  0 -1 -3 -2 -2 -1 -3  0 -3 -1 -1 -4 -1  2  4 -6 -3  0  0 -2 -1 -8
W -7  1 -4 -8 -8 -6 -8 -8 -3 -6 -3 -5 -6 -1 -7 -2 -6 12 -2 -8 -6 -7 -5 -8
Y -4 -5 -2 -5 -1 -5 -5 -6 -1 -2 -2 -5 -4  4 -6 -3 -3 -2  8 -3 -3 -5 -3 -8
V  0 -3 -3 -3 -3 -3 -3 -2 -3  3  1 -4  1 -3 -2 -2  0 -8 -3  5 -3 -3 -1 -8
B  0 -2  3  4 -6  0  3  0  1 -3 -4  0 -4 -5 -2  0  0 -6 -3 -3  4  2 -1 -8
Z -1 -1  0  3 -7  4  4 -2  1 -3 -3 -1 -2 -6 -1 -1 -2 -7 -5 -3  2  4 -1 -8
X -1 -2 -1 -2 -4 -1 -1 -2 -2 -1 -2 -2 -2 -3 -2 -1 -1 -5 -3 -1 -1 -1 -2 -8
* -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8  1
`;

/** PAM250: https://ftp.ncbi.nlm.nih.gov/blast/matrices/PAM250 (score table verbatim)
 *   PAM 250 substitution matrix, scale = ln(2)/3 = 0.231049
 *   Expected score = -0.844, Entropy = 0.354 bits
 *   Lowest score = -8, Highest score = 17
 */
const T_PAM250 = `
   A  R  N  D  C  Q  E  G  H  I  L  K  M  F  P  S  T  W  Y  V  B  Z  X  *
A  2 -2  0  0 -2  0  0  1 -1 -1 -2 -1 -1 -3  1  1  1 -6 -3  0  0  0  0 -8
R -2  6  0 -1 -4  1 -1 -3  2 -2 -3  3  0 -4  0  0 -1  2 -4 -2 -1  0 -1 -8
N  0  0  2  2 -4  1  1  0  2 -2 -3  1 -2 -3  0  1  0 -4 -2 -2  2  1  0 -8
D  0 -1  2  4 -5  2  3  1  1 -2 -4  0 -3 -6 -1  0  0 -7 -4 -2  3  3 -1 -8
C -2 -4 -4 -5 12 -5 -5 -3 -3 -2 -6 -5 -5 -4 -3  0 -2 -8  0 -2 -4 -5 -3 -8
Q  0  1  1  2 -5  4  2 -1  3 -2 -2  1 -1 -5  0 -1 -1 -5 -4 -2  1  3 -1 -8
E  0 -1  1  3 -5  2  4  0  1 -2 -3  0 -2 -5 -1  0  0 -7 -4 -2  3  3 -1 -8
G  1 -3  0  1 -3 -1  0  5 -2 -3 -4 -2 -3 -5  0  1  0 -7 -5 -1  0  0 -1 -8
H -1  2  2  1 -3  3  1 -2  6 -2 -2  0 -2 -2  0 -1 -1 -3  0 -2  1  2 -1 -8
I -1 -2 -2 -2 -2 -2 -2 -3 -2  5  2 -2  2  1 -2 -1  0 -5 -1  4 -2 -2 -1 -8
L -2 -3 -3 -4 -6 -2 -3 -4 -2  2  6 -3  4  2 -3 -3 -2 -2 -1  2 -3 -3 -1 -8
K -1  3  1  0 -5  1  0 -2  0 -2 -3  5  0 -5 -1  0  0 -3 -4 -2  1  0 -1 -8
M -1  0 -2 -3 -5 -1 -2 -3 -2  2  4  0  6  0 -2 -2 -1 -4 -2  2 -2 -2 -1 -8
F -3 -4 -3 -6 -4 -5 -5 -5 -2  1  2 -5  0  9 -5 -3 -3  0  7 -1 -4 -5 -2 -8
P  1  0  0 -1 -3  0 -1  0  0 -2 -3 -1 -2 -5  6  1  0 -6 -5 -1 -1  0 -1 -8
S  1  0  1  0  0 -1  0  1 -1 -1 -3  0 -2 -3  1  2  1 -2 -3 -1  0  0  0 -8
T  1 -1  0  0 -2 -1  0  0 -1  0 -2  0 -1 -3  0  1  3 -5 -3  0  0 -1  0 -8
W -6  2 -4 -7 -8 -5 -7 -7 -3 -5 -2 -3 -4  0 -6 -2 -5 17  0 -6 -5 -6 -4 -8
Y -3 -4 -2 -4  0 -4 -4 -5  0 -1 -1 -4 -2  7 -5 -3 -3  0 10 -2 -3 -4 -2 -8
V  0 -2 -2 -2 -2 -2 -2 -1 -2  4  2 -2  2 -1 -1 -1  0 -6 -2  4 -2 -2 -1 -8
B  0 -1  2  3 -4  1  3  0  1 -2 -3  1 -2 -4 -1  0  0 -5 -3 -2  3  2 -1 -8
Z  0  0  1  3 -5  3  3  0  2 -2 -3  0 -2 -5  0  0 -1 -6 -4 -2  2  3 -1 -8
X  0 -1  0 -1 -3 -1 -1 -1 -1 -1 -1 -1 -1 -2 -1  0  0 -4 -2 -1 -1 -1 -1 -8
* -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8 -8  1
`;

/** NUC.4.4: https://ftp.ncbi.nlm.nih.gov/blast/matrices/NUC.4.4 (score table verbatim)
 *   This matrix was created by Todd Lowe   12/10/92
 *   Uses ambiguous nucleotide codes, probabilities rounded to
 *   nearest integer
 *   Lowest score = -4, Highest score = 5
 */
const T_NUC44 = `
    A   T   G   C   S   W   R   Y   K   M   B   V   H   D   N
A   5  -4  -4  -4  -4   1   1  -4  -4   1  -4  -1  -1  -1  -2
T  -4   5  -4  -4  -4   1  -4   1   1  -4  -1  -4  -1  -1  -2
G  -4  -4   5  -4   1  -4   1  -4   1  -4  -1  -1  -4  -1  -2
C  -4  -4  -4   5   1  -4  -4   1  -4   1  -1  -1  -1  -4  -2
S  -4  -4   1   1  -1  -4  -2  -2  -2  -2  -1  -1  -3  -3  -1
W   1   1  -4  -4  -4  -1  -2  -2  -2  -2  -3  -3  -1  -1  -1
R   1  -4   1  -4  -2  -2  -1  -4  -2  -2  -3  -1  -3  -1  -1
Y  -4   1  -4   1  -2  -2  -4  -1  -2  -2  -1  -3  -1  -3  -1
K  -4   1   1  -4  -2  -2  -2  -2  -1  -4  -1  -3  -3  -1  -1
M   1  -4  -4   1  -2  -2  -2  -2  -4  -1  -3  -1  -1  -3  -1
B  -4  -1  -1  -1  -1  -3  -3  -1  -1  -3  -1  -2  -2  -2  -1
V  -1  -4  -1  -1  -1  -3  -1  -3  -3  -1  -2  -1  -2  -2  -1
H  -1  -1  -4  -1  -3  -1  -3  -1  -3  -1  -2  -2  -1  -2  -1
D  -1  -1  -1  -4  -3  -1  -1  -3  -1  -3  -2  -2  -2  -1  -1
N  -2  -2  -2  -2  -1  -1  -1  -1  -1  -1  -1  -1  -1  -1  -1
`;

/** ClustalW 2.1 src/substitutionMatrix/matrices.h, array gon250mt (lower triangle, residue order
 *  "ABCDEFGHIKLMNPQRSTVWXYZ" from SubMatrix.cpp). Retrieved from the Debian source package clustalw 2.1+lgpl-7:
 *  https://sources.debian.org/data/main/c/clustalw/2.1+lgpl-7/src/substitutionMatrix/matrices.h
 *  These are the Gonnet et al. (1992) PAM250 log-odds values multiplied by 10 (verified: every one of the
 *  20x20 standard entries equals 10 x the value in Gonnet, Cohen & Benner, Science 256:1443, Fig. 2, as
 *  distributed in Biopython Bio/Align/substitution_matrices/data/GONNET1992). B, X and Z score 0. */
const LT_GON250MT = [
    24, // A
     0,   0, // B
     5,   0, 115, // C
    -3,   0, -32,  47, // D
     0,   0, -30,  27,  36, // E
   -23,   0,  -8, -45, -39,  70, // F
     5,   0, -20,   1,  -8, -52,  66, // G
    -8,   0, -13,   4,   4,  -1, -14,  60, // H
    -8,   0, -11, -38, -27,  10, -45, -22,  40, // I
    -4,   0, -28,   5,  12, -33, -11,   6, -21,  32, // K
   -12,   0, -15, -40, -28,  20, -44, -19,  28, -21,  40, // L
    -7,   0,  -9, -30, -20,  16, -35, -13,  25, -14,  28,  43, // M
    -3,   0, -18,  22,   9, -31,   4,  12, -28,   8, -30, -22,  38, // N
     3,   0, -31,  -7,  -5, -38, -16, -11, -26,  -6, -23, -24,  -9,  76, // P
    -2,   0, -24,   9,  17, -26, -10,  12, -19,  15, -16, -10,   7,  -2,  27, // Q
    -6,   0, -22,  -3,   4, -32, -10,   6, -24,  27, -22, -17,   3,  -9,  15,  47, // R
    11,   0,   1,   5,   2, -28,   4,  -2, -18,   1, -21, -14,   9,   4,   2,  -2,  22, // S
     6,   0,  -5,   0,  -1, -22, -11,  -3,  -6,   1, -13,  -6,   5,   1,   0,  -2,  15,  25, // T
     1,   0,   0, -29, -19,   1, -33, -20,  31, -17,  18,  16, -22, -18, -15, -20, -10,   0,  34, // V
   -36,   0, -10, -52, -43,  36, -40,  -8, -18, -35,  -7, -10, -36, -50, -27, -16, -33, -35, -26, 142, // W
     0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0, // X
   -22,   0,  -5, -28, -27,  51, -40,  22,  -7, -21,   0,  -2, -14, -31, -17, -18, -19, -19, -11,  41,   0,  78, // Y
     0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0, // Z
];

/** ClustalW 2.1 matrices.h array swgapdnamt — the matrix ClustalW selects for DNA matrix "IUB"
 *  (SubMatrix.cpp: pwDNAMatrixName == "iub" -> swgapdnamtVec). Order "ABCDGHKMNRSTUVWXY". */
const LT_SWGAPDNAMT = [
    10, // A
    -9,  10, // B
    -9,  10,  10, // C
    10,  10,  -9,  10, // D
    -9,  10,  -9,  10,  10, // G
    10,  10,  10,  10,  -9,  10, // H
    -9,  10,  -9,  10,  10,  10,  10, // K
    10,  10,  10,  10,  -9,  10,  -9,  10, // M
    10,  10,  10,  10,  10,  10,  10,  10,  10, // N
    10,  10,  -9,  10,  10,  10,  10,  10,  10,  10, // R
    -9,  10,  10,  10,  10,  10,  10,  10,  10,  10,  10, // S
    -9,  10,  -9,  10,  -9,  10,  10,  -9,  10,  -9,  -9,  10, // T
    -9,  10,  -9,  10,  -9,  10,  10,  -9,  10,  -9,  -9,  10,  10, // U
    10,  10,  10,  10,  10,  10,  10,  10,  10,  10,  10,  -9,  -9,  10, // V
    10,  10,  -9,  10,  -9,  10,  10,  10,  10,  10,  -9,  10,  10,  10,  10, // W
    10,  10,  10,  10,  10,  10,  10,  10,  10,  10,  10,  10,  10,  10,  10,  10, // X
    -9,  10,  10,  10,  -9,  10,  10,  10,  10,  -9,  10,  10,  10,  10,  10,  10,  10, // Y
];

/** ClustalW 2.1 matrices.h array clustalvdnamt — the matrix ClustalW selects for DNA matrix "CLUSTALW"
 *  (SubMatrix.cpp: "clustalw" -> clustalvdnamtVec). Order "ABCDGHKMNRSTUVWXY". */
const LT_CLUSTALVDNAMT = [
    10, // A
     0,   0, // B
     0,   0,  10, // C
     0,   0,   0,   0, // D
     0,   0,   0,   0,  10, // G
     0,   0,   0,   0,   0,   0, // H
     0,   0,   0,   0,   0,   0,   0, // K
     0,   0,   0,   0,   0,   0,   0,   0, // M
     0,   0,   0,   0,   0,   0,   0,   0,   0, // N
     0,   0,   0,   0,   0,   0,   0,   0,   0,   0, // R
     0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0, // S
     0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,  10, // T
     0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,  10, // U
     0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0, // V
     0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0, // W
     0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0, // X
     0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0,   0, // Y
];

/* ------------------------------------------------------------------------------------------------ */
/* construction helpers                                                                              */
/* ------------------------------------------------------------------------------------------------ */

const NT_SYMBOLS = 'ACGTURYSWKMBDHVNX';

function guessKind(alphabet: string): MatrixKind {
  for (const c of alphabet) if (!NT_SYMBOLS.includes(c) && c !== '*' && c !== '-') return 'protein';
  return /[ACG]/.test(alphabet) ? 'dna' : 'protein';
}

/**
 * Parse a matrix in NCBI / EMBOSS text format: optional '#' comment lines, a header line with the column
 * symbols, then one line per row starting with the row symbol. Rows may come in any order; the matrix is
 * stored in header order. Values are multiplied by `scale` (default 1) and must then be integers.
 * defaultScore defaults to the X/X entry when X exists, else N/N for nucleotide matrices, else the
 * smallest entry.
 */
export function parseMatrixText(
  text: string,
  opts: { name?: string; kind?: MatrixKind; scale?: number; defaultScore?: number } = {},
): ScoringMatrix {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l !== '' && !l.startsWith('#'));
  if (lines.length < 2) throw new Error('Scoring matrix: missing header or rows');
  const cols = lines[0]!.split(/\s+/).map(s => s.toUpperCase());
  for (const c of cols) if (c.length !== 1) throw new Error(`Scoring matrix: column label "${c}" is not a single symbol`);
  const alphabet = cols.join('');
  if (new Set(cols).size !== cols.length) throw new Error('Scoring matrix: duplicate column symbols');
  const n = cols.length;
  const scale = opts.scale ?? 1;
  const scores = new Int16Array(n * n);
  const seen = new Uint8Array(n);
  for (const line of lines.slice(1)) {
    const parts = line.split(/\s+/);
    const sym = parts[0]!.toUpperCase();
    const r = alphabet.indexOf(sym);
    if (sym.length !== 1 || r < 0) throw new Error(`Scoring matrix: row "${parts[0]}" is not among the column symbols`);
    if (parts.length - 1 !== n) throw new Error(`Scoring matrix: row ${sym} has ${parts.length - 1} values, expected ${n}`);
    for (let c = 0; c < n; c++) {
      const v = Number(parts[c + 1]) * scale;
      if (!Number.isFinite(v)) throw new Error(`Scoring matrix: bad value "${parts[c + 1]}" in row ${sym}`);
      const iv = Math.round(v);
      if (Math.abs(v - iv) > 1e-6) throw new Error(`Scoring matrix: fractional value ${parts[c + 1]} in row ${sym}; give a scale (e.g. 10)`);
      if (iv < -32768 || iv > 32767) throw new Error(`Scoring matrix: value ${iv} out of range`);
      scores[r * n + c] = iv;
    }
    seen[r] = 1;
  }
  for (let r = 0; r < n; r++) if (!seen[r]) throw new Error(`Scoring matrix: row ${alphabet[r]} missing`);
  const kind = opts.kind ?? guessKind(alphabet);
  let def = opts.defaultScore;
  if (def === undefined) {
    const x = alphabet.indexOf('X'), nn = alphabet.indexOf('N');
    if (x >= 0) def = scores[x * n + x]!;
    else if (kind === 'dna' && nn >= 0) def = scores[nn * n + nn]!;
    else def = scores.reduce((a, b) => Math.min(a, b), Infinity);
  }
  return { name: opts.name ?? 'CUSTOM', kind, alphabet, scores, defaultScore: def };
}

/** Write a matrix in NCBI text format (round-trips through parseMatrixText). */
export function matrixToText(m: ScoringMatrix): string {
  const n = m.alphabet.length;
  let w = 2;
  for (const v of m.scores) w = Math.max(w, String(v).length + 1);
  let out = `# ${m.name}\n `;
  for (const c of m.alphabet) out += c.padStart(w);
  out += '\n';
  for (let r = 0; r < n; r++) {
    out += m.alphabet[r]!;
    for (let c = 0; c < n; c++) out += String(m.scores[r * n + c]).padStart(w);
    out += '\n';
  }
  return out;
}

/** Build a full symmetric matrix from a ClustalW-style lower triangle (row i holds columns 0..i). */
function fromLowerTriangle(name: string, kind: MatrixKind, alphabet: string, lt: number[], defaultScore: number): ScoringMatrix {
  const n = alphabet.length;
  if (lt.length !== (n * (n + 1)) / 2) throw new Error(`${name}: triangle size ${lt.length} does not match alphabet`);
  const scores = new Int16Array(n * n);
  let k = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      scores[i * n + j] = lt[k]!;
      scores[j * n + i] = lt[k]!;
      k++;
    }
  }
  return { name, kind, alphabet, scores, defaultScore };
}

/** IUPAC base sets used by makeDnaMatrix (U = T, X = N). */
const DNA_SETS: Readonly<Record<string, string>> = {
  A: 'A', C: 'C', G: 'G', T: 'T', U: 'T',
  R: 'AG', Y: 'CT', S: 'CG', W: 'AT', K: 'GT', M: 'AC',
  B: 'CGT', D: 'AGT', H: 'ACT', V: 'ACG', N: 'ACGT', X: 'ACGT',
};

/**
 * Nucleotide matrix over "ACGTURYSWKMBDHVNX" from a match / mismatch pair (integers).
 *  - Unambiguous bases: match if equal (U = T), else mismatch.
 *  - ambiguity 'average' (default): a pair involving an IUPAC ambiguity code scores the expected score
 *    over all base pairs it can stand for (uniform weights), rounded half up. For (5, -4) every base vs
 *    code entry equals NCBI NUC.4.4 (e.g. A/R = 1, A/N = -2, A/V = -1).
 *  - ambiguity 'strict': match only for the same symbol (U = T, X = N), mismatch otherwise.
 * Symbols outside the alphabet score `mismatch`.
 */
export function makeDnaMatrix(match: number, mismatch: number, ambiguity: 'average' | 'strict' = 'average'): ScoringMatrix {
  if (!Number.isInteger(match) || !Number.isInteger(mismatch)) throw new Error('makeDnaMatrix: match and mismatch must be integers');
  if (Math.abs(match) > 32767 || Math.abs(mismatch) > 32767) throw new Error('makeDnaMatrix: score out of range');
  const alphabet = NT_SYMBOLS;
  const n = alphabet.length;
  const scores = new Int16Array(n * n);
  const canon = (c: string): string => (c === 'U' ? 'T' : c === 'X' ? 'N' : c);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const a = alphabet[i]!, b = alphabet[j]!;
      let v: number;
      if (ambiguity === 'strict') {
        v = canon(a) === canon(b) ? match : mismatch;
      } else {
        const sa = DNA_SETS[a]!, sb = DNA_SETS[b]!;
        let sum = 0;
        for (const x of sa) for (const y of sb) sum += x === y ? match : mismatch;
        v = Math.floor(sum / (sa.length * sb.length) + 0.5);
      }
      scores[i * n + j] = v;
    }
  }
  return {
    name: ambiguity === 'strict' ? `DNA_STRICT_${match}_${mismatch}` : `DNA_${match}_${mismatch}`,
    kind: 'dna',
    alphabet,
    scores,
    defaultScore: mismatch,
  };
}

/* ------------------------------------------------------------------------------------------------ */
/* built-in matrices                                                                                 */
/* ------------------------------------------------------------------------------------------------ */

const PROTEIN_NCBI: Array<[string, string, string]> = [
  ['BLOSUM30', T_BLOSUM30, 'BLOSUM30 (1/5-bit units)'],
  ['BLOSUM45', T_BLOSUM45, 'BLOSUM45 (1/3-bit units)'],
  ['BLOSUM50', T_BLOSUM50, 'BLOSUM50 (1/3-bit units)'],
  ['BLOSUM62', T_BLOSUM62, 'BLOSUM62 (1/2-bit units)'],
  ['BLOSUM80', T_BLOSUM80, 'BLOSUM80 (1/3-bit units)'],
  ['BLOSUM90', T_BLOSUM90, 'BLOSUM90 (1/2-bit units)'],
  ['PAM30', T_PAM30, 'PAM30 (scale ln2/2)'],
  ['PAM70', T_PAM70, 'PAM70 (scale ln2/2)'],
  ['PAM120', T_PAM120, 'PAM120 (scale ln2/2)'],
  ['PAM250', T_PAM250, 'PAM250 (scale ln2/3)'],
];

function buildAll(): { matrices: Record<string, ScoringMatrix>; info: Record<string, MatrixInfo> } {
  const matrices: Record<string, ScoringMatrix> = {};
  const info: Record<string, MatrixInfo> = {};
  const add = (m: ScoringMatrix, i: Omit<MatrixInfo, 'name' | 'kind'>): void => {
    matrices[m.name] = Object.freeze(m);
    info[m.name] = Object.freeze({ name: m.name, kind: m.kind, ...i });
  };
  for (const [name, text, title] of PROTEIN_NCBI) {
    // defaultScore = X/X (the NCBI tables score X against everything; unknown letters are treated like X/X)
    const m = parseMatrixText(text, { name, kind: 'protein' });
    add(m, {
      title,
      scale: 1,
      source: `NCBI https://ftp.ncbi.nlm.nih.gov/blast/matrices/${name}`,
      unknown: `symbols outside ${m.alphabet} score ${m.defaultScore} (the X/X entry)`,
      gapOpen: 10,
      gapExtend: 0.5,
    });
  }
  add(fromLowerTriangle('GONNET250', 'protein', 'ABCDEFGHIKLMNPQRSTVWXYZ', LT_GON250MT, 0), {
    title: 'Gonnet PAM250 (ClustalW integers = published values x10)',
    scale: 10,
    source: 'ClustalW 2.1 matrices.h gon250mt; values = 10 x Gonnet, Cohen & Benner (1992) Science 256:1443',
    unknown: "B, X, Z and any other symbol (including '*') score 0, as in ClustalW",
    gapOpen: 100,
    gapExtend: 5,
  });
  add(parseMatrixText(T_NUC44, { name: 'NUC44', kind: 'dna', defaultScore: -2 }), {
    title: 'NUC.4.4 / EDNAFULL (match 5, mismatch -4, IUPAC codes)',
    scale: 1,
    source: 'NCBI https://ftp.ncbi.nlm.nih.gov/blast/matrices/NUC.4.4',
    unknown: 'U scores as T, X as N; other symbols score -2 (the N vs base value)',
    gapOpen: 10,
    gapExtend: 0.5,
  });
  add(fromLowerTriangle('IUB', 'dna', 'ABCDGHKMNRSTUVWXY', LT_SWGAPDNAMT, 0), {
    title: 'IUB (ClustalW: 10 when the IUPAC sets overlap, -9 otherwise)',
    scale: 1,
    source: 'ClustalW 2.1 matrices.h swgapdnamt (DNA matrix "IUB")',
    unknown: 'symbols outside ABCDGHKMNRSTUVWXY score 0 (neutral)',
    gapOpen: 20,
    gapExtend: 1,
  });
  add(fromLowerTriangle('CLUSTALW_DNA', 'dna', 'ABCDGHKMNRSTUVWXY', LT_CLUSTALVDNAMT, 0), {
    title: 'ClustalW DNA (10 for identical A/C/G/T/U, 0 otherwise)',
    scale: 1,
    source: 'ClustalW 2.1 matrices.h clustalvdnamt (DNA matrix "CLUSTALW")',
    unknown: 'every non-identity scores 0, unknown symbols too',
    gapOpen: 20,
    gapExtend: 1,
  });
  const id = makeDnaMatrix(1, 0, 'strict');
  add({ ...id, name: 'IDENTITY_DNA', defaultScore: 0 }, {
    title: 'DNA identity (1 for the same symbol, U = T, X = N; 0 otherwise)',
    scale: 1,
    source: 'generated by makeDnaMatrix(1, 0, "strict")',
    unknown: 'unknown symbols score 0',
    gapOpen: 2,
    gapExtend: 0.1,
  });
  return { matrices, info };
}

const BUILT = buildAll();

/** Every built-in matrix by name. */
export const MATRICES: Record<string, ScoringMatrix> = Object.freeze(BUILT.matrices);
/** Provenance, scale and suggested gap penalties for each built-in matrix. */
export const MATRIX_INFO: Record<string, MatrixInfo> = Object.freeze(BUILT.info);

const PROTEIN_ORDER = ['BLOSUM62', 'BLOSUM30', 'BLOSUM45', 'BLOSUM50', 'BLOSUM80', 'BLOSUM90', 'PAM30', 'PAM70', 'PAM120', 'PAM250', 'GONNET250'];
const DNA_ORDER = ['IUB', 'CLUSTALW_DNA', 'IDENTITY_DNA', 'NUC44'];

/** Built-in matrix names of one kind, most commonly used first (BLOSUM62 / IUB). */
export function matrixNames(kind: MatrixKind): string[] {
  return (kind === 'protein' ? PROTEIN_ORDER : DNA_ORDER).slice();
}

const normKey = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const ALIASES: Record<string, string> = {
  GONNET: 'GONNET250',
  CLUSTALW: 'CLUSTALW_DNA',
  CLUSTALV: 'CLUSTALW_DNA',
  IDENTITY: 'IDENTITY_DNA',
  EDNAFULL: 'NUC44',
  DNAFULL: 'NUC44',
};

/**
 * Look up a built-in matrix by name, ignoring case and punctuation ("blosum62", "Blosum-62",
 * "identity_dna", "NUC.4.4", "EDNAFULL", "gonnet"). Throws an Error naming the available matrices.
 */
export function getMatrix(name: string): ScoringMatrix {
  const key = normKey(name);
  for (const n of Object.keys(MATRICES)) if (normKey(n) === key) return MATRICES[n]!;
  const alias = ALIASES[key];
  if (alias) return MATRICES[alias]!;
  throw new Error(`Unknown scoring matrix "${name}". Available: ${Object.keys(MATRICES).join(', ')}`);
}

/* ------------------------------------------------------------------------------------------------ */
/* fast lookup                                                                                       */
/* ------------------------------------------------------------------------------------------------ */

const lookupCache = new WeakMap<ScoringMatrix, Int16Array>();
const extCache = new WeakMap<ScoringMatrix, Int16Array>();

/**
 * 128-entry table: ASCII code -> row index in m.alphabet, or -1 when the symbol is unknown.
 * Lower-case letters map like upper case; nucleotide matrices alias U -> T and X -> N when missing.
 */
export function matrixLookup(m: ScoringMatrix): Int16Array {
  let t = lookupCache.get(m);
  if (t) return t;
  t = new Int16Array(128).fill(-1);
  for (let i = 0; i < m.alphabet.length; i++) {
    const c = m.alphabet.charCodeAt(i);
    if (c < 128) t[c] = i;
  }
  if (m.kind === 'dna') {
    if (t[85]! < 0 && t[84]! >= 0) t[85] = t[84]!; // U -> T
    if (t[88]! < 0 && t[78]! >= 0) t[88] = t[78]!; // X -> N
  }
  for (let c = 65; c <= 90; c++) if (t[c + 32]! < 0) t[c + 32] = t[c]!; // lower case
  lookupCache.set(m, t);
  return t;
}

/** Encode residues as row indices; symbols not in the alphabet become alphabet.length. */
export function encodeResidues(m: ScoringMatrix, s: string): Uint8Array {
  const t = matrixLookup(m);
  const unk = m.alphabet.length;
  if (unk > 255) throw new Error('encodeResidues: alphabet too large');
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const k = c < 128 ? t[c]! : -1;
    out[i] = k < 0 ? unk : k;
  }
  return out;
}

/**
 * (K+1) x (K+1) score table (K = alphabet length) whose last row/column hold defaultScore,
 * to be indexed with encodeResidues() output: table[x * (K + 1) + y].
 */
export function extendedScores(m: ScoringMatrix): Int16Array {
  let e = extCache.get(m);
  if (e) return e;
  const k = m.alphabet.length, k1 = k + 1;
  e = new Int16Array(k1 * k1).fill(m.defaultScore);
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) e[i * k1 + j] = m.scores[i * k + j]!;
  extCache.set(m, e);
  return e;
}

/** Score of two residues (first character of each string), case-insensitive. */
export function score(m: ScoringMatrix, a: string, b: string): number {
  const t = matrixLookup(m);
  const ca = a.charCodeAt(0), cb = b.charCodeAt(0);
  const ia = ca < 128 ? t[ca]! : -1;
  const ib = cb < 128 ? t[cb]! : -1;
  if (ia < 0 || ib < 0) return m.defaultScore;
  return m.scores[ia * m.alphabet.length + ib]!;
}
