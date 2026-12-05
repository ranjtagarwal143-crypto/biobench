# SeqBench Feature Specification (功能规格)

A clean-room desktop app for sequence alignment and analysis, built with Electron and TypeScript and targeting Windows first. The goal is functional parity with the reference alignment editor (v7.2). Every feature is described in our own words. Where the reference program called an external tool, this spec names a built-in replacement or marks the feature "link out".

**Priority:** P0 = core daily workflow, needed for the first release. P1 = important secondary analyses. P2 = rare or legacy.
**Gap convention:** `-` is a locked gap. `~` and `.` are unlocked gaps; `.` is read as a gap and written as `~`. All three count as gaps in every calculation.
**Threading:** any analysis that can take more than about 200 ms runs in a worker_thread or Web Worker with a progress bar and a Cancel button. Results open in a new text, plot or alignment window.

---

## 0. Application shell & document model

- **APP-01 Multi-document workspace [P0].** One main window holds child windows for alignments, text, traces, plasmid maps, trees and plots. The menu bar changes with the active window type: with no document open it shows File / Accessory / RNA / WWW / Options / Window / Help, and Edit / Sequence / Alignment / View are added when an alignment is active. The toolbar has New and Open. Window state is remembered. Double-clicking a child window's title rolls it up to its caption and back. *Impl:* one BrowserWindow with an in-app docking/tab layout manager. A document-type registry rebuilds the application menu whenever focus changes. There is no hard limit on open documents.
- **APP-02 Alignment window layout [P0].** Layout: a control bar of up to 3 rows; a resizable titles pane; the residue grid with a ruler above it; a row-spacing spinner (default 0.85); a label with the sequence count. *Impl:* a virtualized canvas grid that draws only visible tiles, with glyph atlas caching, so it stays responsive with more than 100k sequences or columns.
- **APP-03 Sequence record & row types [P0].** Each record holds a title, residues, a type, GenBank text fields, graphical features, a group, a lock flag and markers. Row types are DNA, RNA, nucleic acid, protein, unknown, comment, mask and RNA-structure mask. Comment and mask rows are drawn in italics and are excluded from shading, statistics, translation and alignment. Unknown rows are coloured and shaded as protein. Rows of unequal length are treated as padded with gaps. The document also holds the sequence mask, numbering mask, column anchors, flags and linked trees. *Impl:* residues are stored as chunked Uint8Arrays per row. The type is auto-detected on load and can be overridden.
- **APP-04 Locked/unlocked gap model [P0].** Uses the gap convention above. Sliding (GRID-04) can absorb or open unlocked gaps but never moves past a locked gap. *Impl:* canonical byte codes, with a per-gap lock bit derived from the character.
- **APP-05 Persistent settings [P0].** Stores view defaults, shortcuts, preferences, recent files and the last folder and file filter. *Impl:* JSON in userData, or next to the executable in portable mode. Settings can be exported and imported.
- **APP-06 Single instance & file associations [P1].** Opening an associated file in Explorer sends it to the running instance. *Impl:* `requestSingleInstanceLock`, the `second-instance` event and NSIS file associations.
- **APP-07 Built-in text editor [P0].** Used for New Text, Open As Text, all analysis reports and the editable print preview. Supports save, print, a word-wrap toggle and a monospace font. *Impl:* CodeMirror 6 in plain-text mode, with RTF writing for formatted exports.
- **APP-08 Window & Help menus [P1].** Window menu: Cascade, Tile, Arrange icons, Minimize all, and a list of open windows. Help menu: contents, index, search and About. *Impl:* the layout manager provides the arrangements. Help is bundled HTML with full-text search (lunr) and context links from dialogs.

## 1. File menu

- **FILE-01 New Alignment (Ctrl+N) [P0].** Creates an empty, untitled alignment.
- **FILE-02 Open with content-based format detection [P0].** Multi-select is allowed, and the last folder and filter are remembered. The file type is detected from content: project, FASTA, GenBank/GenPept, EMBL, NBRF/PIR, PHYLIP, Clustal, GCG/MSF, NEXUS, ABI/SCF, Newick and plasmid files. The result opens in the matching window (alignment, trace+sequence, tree or plasmid). If the format is not recognised, SeqBench offers to open the file as text. *Impl:* an ordered chain of sniffers and parsers that replaces the external ReadSeq fallback.
- **FILE-03 Clipboard & file import [P0].** New from Clipboard creates a document from clipboard text, using the same format detection. Import from Clipboard appends the parsed sequences to the current document. Import > files appends one or more files. Import > tab-delimited table reads title<TAB>sequence rows, e.g. from Excel (P1).
- **FILE-04 Save / Save As / Close / Exit / Revert / Recent / Copy path [P0].** Save As offers a format list (FILE-06 to FILE-09). Revert to Saved (Ctrl+R) asks for confirmation if that preference is on, and warns that unsaved linked trees will be lost. Also: recent-files list, Copy file name to clipboard, and a Save button on the document toolbar.
- **FILE-05 Native project format [P0].** `.sbproj` (zipped JSON) is the only format that keeps everything: features, groups, locks, masks, anchors, flags, gap-lock state, linked trees and per-document view settings. The format is versioned. A legacy `.bio` importer is P2 and is built only if a public format description exists; otherwise users import through GenBank or FASTA.
- **FILE-06 FASTA read/write [P0].** Reads any line endings. Options: characters per line and UNIX (LF) or CRLF line endings. Lengths are never appended to titles.
- **FILE-07 GenBank/GenPept read/write [P0].** Records are recognised by LOCUS, DEFINITION and ORIGIN. These blocks are kept as text: LOCUS, DEFINITION, ACCESSION, VERSION, PID/NID, DBSOURCE, KEYWORDS, SOURCE/ORGANISM, REFERENCE (AUTHORS, TITLE, JOURNAL, MEDLINE/PUBMED, REMARK), COMMENT and FEATURES. A private display-title field is kept separate from LOCUS. Empty LOCUS or DEFINITION is filled from the title and length when saving. Options: residues per block and line endings.
- **FILE-08 NBRF/PIR, PHYLIP, Clustal, GCG/MSF [P0].** NBRF/PIR read/write: `>P1;` or `>DL;` header, a description line, blocks of ten residues, ending with `*`. PHYLIP 3.2 sequential and PHYLIP 4 interleaved read/write, with 10-character names and padding to equal length. Clustal `.aln` read, including the optional numbers, plus write (an addition). GCG and MSF read (P1).
- **FILE-09 Extra format converters [P1].** Built-in writers replace ReadSeq for EMBL, MSF, NEXUS/PAUP, IG/Stanford, single-sequence GCG, raw, PIR/CODATA, Fitch and DNAStrider. ASN.1 is skipped (P2).
- **FILE-10 Text, tab and split exports [P0].** Raw text alignment: residues per line in steps of ten, and title width. Tab-delimited: title<TAB>sequence. Split into one FASTA file per sequence (P1).
- **FILE-11 Feature-driven exports [P1].** GenBank with a FEATURES table generated from the graphical annotations. Translated alignment from CDS features. Spliced alignment from exon features. A table of true (ungapped) positions for the selected sequences. Features as a tab-delimited matrix, or as a 7-column table (title, start, end, true start, true end, name, description).
- **FILE-12 Retrieve from NCBI [P1].** Fetches GenBank or GenPept records by a list of accessions or IDs into a new or the current document, with all fields. *Impl:* NCBI E-utilities `efetch` (`rettype=gb`) over HTTPS, with an optional API key, rate limiting and proxy support. **Go to GenBank** opens the nuccore/protein page for the selected accession in the browser.
- **FILE-13 Merge / append alignments [P1].**
  - Merge using a reference sequence shared by both alignments: gaps are inserted so the shared row registers.
  - Merge from Clipboard.
  - Align-and-merge each incoming sequence against the top sequence using pairwise alignment.
  - Append alignment end-to-end (concatenation): rows matched by title or by order, with missing rows filled with gaps.
  - Iterative align-and-merge to the nearest neighbour by taxonomy or title (P2). Replace identical sequences from a template alignment (P2).
- **FILE-14 Printing [P0].** Print Alignment as Text (Ctrl+P) opens an editable preview where you set residues per row, characters per title, an optional title, font and size, margins and orientation. Print Window prints the active window. Print Setup sets the printer and page. *Impl:* a hidden BrowserWindow with `webContents.print` and `printToPDF`.
- **FILE-15 Shaded RTF export [P1].** Writes the alignment as RTF with highlight and colour codes that follow the current Graphic View shading.
- **FILE-16 Batch trace tools [P2].** Batch conversion of ABI files to SCF v3. Batch export of raw trace data as CSV.
- **FILE-17 Legacy niche exports [P2].** RNA CT structure file from the structure mask (implemented). XML, PrimerPremier, phylogeny strings, ePCR and Spotfire tables are replaced by one generic CSV/TSV export. RNAMotif descriptor tools are link out. The FTICR mass-spectrum viewer is out of scope.

## 2. Graphic View (publication figure)

- **GV-01 Shaded figure composer [P0].** A paged preview of the selected sequences, or all of them, with a Redraw button.
  - Shading: identity/similarity shading with its own threshold %, choice of scoring matrix, shading in user colours or in colour-table colours, outlines around identical and similar blocks, or the conservation-dot mode.
  - Colours: page, canvas, titles, ruler, and normal/similar/identical background and font colours.
  - Layout: residues per line (20-2000, in steps of 10), title width (5-30 characters), titles left and/or right, position numbers left and/or right, start numbering at N, blocks of ten or continuous, ruler shown or hidden.
  - Text: bold/italic/underline for titles, residues and ruler; font and size; page title.
  - Translation: 1- or 3-letter translations under nucleotide rows.
  - Page: margins, page width and height (up to 100 in), AutoFit to printer, page indicator.

  *Impl:* a page model rendered to SVG. The shading rules are shared with VIEW-03.
- **GV-02 Figure output [P0].** Copy the page to the clipboard as PNG or SVG (in place of EMF), print, export PDF, PNG or SVG, and export RTF.

## 3. Edit menu

- **EDIT-01 Multi-level undo/redo [P0].** Ctrl+Z and Ctrl+Y. The number of levels is configurable, default 30. *Impl:* a command pattern with inverse operations; very large operations store compressed snapshots instead.
- **EDIT-02 Residue-block clipboard [P0].**
  - Cut, Copy, Paste and Delete work on a rectangular block of residues.
  - Cut and Paste only edit residues in Edit mode, and Paste then inserts only the first clipboard line.
  - In Slide or Grab mode, Paste behaves like Paste Sequence(s).
  - Copy with no residue selection copies the selected rows as whole records.
- **EDIT-03 Paste Over / Paste titles [P1].** Paste Over (Shift+Ctrl+V) overwrites a block of residues across several rows. Paste Over Titles replaces the selected titles line by line. Paste Onto Titles appends text to them.
- **EDIT-04 Copy reverse complement [P0].** Copies the selected nucleotide block reverse-complemented.
- **EDIT-05 Whole-sequence clipboard [P0].** Cut, Copy, Paste and Delete Sequence(s) act on title-selected rows. The internal clipboard keeps all metadata; FASTA text also goes to the system clipboard. Paste appends at the end.
- **EDIT-06 Copy variants [P1].** Copy as FASTA; copy vertically (tab-separated, for spreadsheets); copy titles; copy titles up to the first `(`.
- **EDIT-07 Selection commands [P0].** Select all and unselect all sequences; unselect all residues; invert the title or residue selection; Select to End and Select to Beginning (Ctrl+E / Ctrl+B); turn the selected titles into a residue selection.
- **EDIT-08 Find / Find Next / Replace [P0].** Ctrl+F, F3 and Ctrl+H search the residues of the title-selected rows. Options: match case. Find starts from the top; Find Next continues from the last match.
- **EDIT-09 Title search & batch edit [P1].** Find in Titles (highlights every match) and Find in Next Title (up or down). Find/Replace in titles with indexed wildcards; *Impl:* regex with capture groups. Trim chosen leading or trailing characters from the selected titles.
- **EDIT-10 Motif / pattern search [P0].** Pattern syntax: `*` matches any single residue, `[ABC]` matches any listed residue, `{ABC}` excludes the listed residues. Four modes:
  - Nucleic acid: IUPAC codes match one way (a query R matches A, G or R, but a query A does not match R); T equals U; case-insensitive; gaps ignored.
  - Amino acid: B = D/N, Z = E/Q, X = any; gaps ignored.
  - Exact text, ignoring gaps.
  - Exact text including gaps, where any gap character matches any other.

  All matches are highlighted. *Impl:* compile the pattern to a matcher that runs over a gap-free projection of each row, with a map back to alignment columns.
- **EDIT-11 Query sequence data [P1].** Selects records whose TITLE, LOCUS, DEFINITION, ACCESSION, VERSION/GI, PID, DBSOURCE, KEYWORDS, REFERENCE, FEATURES, COMMENT or taxonomy field matches a query.
- **EDIT-12 Select titles from a list [P1].** Paste a list; select titles that begin with, contain, or exactly equal any entry.
- **EDIT-13 Duplicates [P1].** Select non-unique titles (optionally comparing only up to `(` or `|`). Select non-unique sequences (optionally ignoring case). Optionally join the duplicates' titles (separated by pipe, tab or newline) and delete the duplicates. Add numeric suffixes to repeated titles.
- **EDIT-14 Column helpers [P2].** Find first non-gap in the selected column(s) (Ctrl+1). Find regions matching a given base composition.

## 4. Alignment grid interaction

- **GRID-01 Titles pane [P0].**
  - Click selects; Shift-click selects a range; Ctrl-click toggles; dragging a box selects several.
  - Dragging selected titles reorders the rows.
  - Clicking an already-selected title renames it in place: Enter commits, arrow keys move to the next title.
  - Double-click opens the single-sequence editor. Right-click opens a context menu.
  - Ctrl+right-click sets the conservation reference row.
- **GRID-02 Residue & column selection [P0].** Drag selects a rectangle; Shift extends the selection; Ctrl adds separate blocks; dragging on the ruler selects whole columns. Right-clicking a selection gives local commands such as Annotate Selection. A tooltip shows the true (ungapped) position and can be turned off. Hovering over a feature shows its name and description.
- **GRID-03 Edit modes [P0].** Select/Slide (the default), Edit (a caret with an Insert/Overwrite combo; typing, Backspace and Delete), and Grab & Drag (a single residue moves live, with auto-scroll). Chosen from the control-bar combo or Sequence > Edit Mode. The default mode is saved.
- **GRID-04 Slide semantics [P0].** Dragging a block absorbs unlocked gaps ahead of it and opens unlocked gaps behind it. The alternative default, "move downstream as a locked block", pushes everything downstream instead; Shift temporarily reverses whichever default is set. Movement stops at locked gaps, anchors and locked rows. In an alignment-locked group, all members move together. *Impl:* a pure function `slide(doc, block, delta, mode) -> patch`, unit-tested against hand-made cases.
- **GRID-05 Mouse gap tools & global gap lock [P0].** Four right-click toggles: insert a gap in the clicked row; delete a gap there; insert a gap in all other rows; delete the gap at that column from all other rows. With all four off, right-click opens the context menu. A Swap-mouse-buttons toggle exchanges left and right. A toolbar padlock locks or unlocks every gap in the document.
- **GRID-06 Column anchors & flags [P1].** The anchor tool toggles anchors on columns; sliding cannot cross an anchor; an Ignore-anchors toggle disables them temporarily. Flag markers on columns help you find positions again. Both are saved in the project.
- **GRID-07 Navigation [P0].** Arrow keys; PgUp/PgDn and Ctrl+arrow scroll a full screen; mouse wheel, with Shift+wheel scrolling horizontally and a middle-click toggling the wheel's axis; auto-scroll while dragging; a scroll-speed slider.
- **GRID-08 Control-bar readouts & font [P0].** Shows the selection (or "null"), the position under the pointer (row, title, true position) and the active masks. Ruler start offset ("Start ruler at"). Font name and size, bold. Save and Print buttons.

## 5. View menu

- **VIEW-01 Normal / Inverse colouring [P0].** Normal colours the letters from the colour table; only Normal mode can be monochrome. Inverse fills each residue's background with its table colour and draws the letter in a contrasting colour.
- **VIEW-02 Strength of alignment [P1].** Grey shading by column information content: maximum (ln 5 for nucleotides, ln 21 for protein) minus the column's Shannon entropy, counting only valid residues. The inverse variant shades the background instead of the letters.
- **VIEW-03 Identity/similarity shading [P0].** A residue's background takes its table colour when its share of the column (identical, or identical plus similar for proteins) is at least the threshold. A threshold combo in 10% steps appears when the mode is on. Nucleotides use identity only; proteins use the active matrix, where similar means a positive score. Comment rows and invalid characters are ignored, and gaps are never shaded.
- **VIEW-04 Feature display modes [P1].** Draw feature shapes under the residues, or show the shapes only, with a scale slider from 1:1 to 1:32768 in powers of two.
- **VIEW-05 RNA base-pair colouring [P2].** Colours paired positions from the structure mask by class: Watson-Crick, G-U wobble, mismatch, pairs involving unknowns or gaps, and single-stranded. The class colours and pairing characters (default `()`) can be set.
- **VIEW-06 General appearance [P0].** Font, bold, colour or monochrome, grid background, titles background, monochrome residue and title colours, and a colour toggle on the toolbar.
- **VIEW-07 Dynamic conservation (dot) view [P0].** Residues identical to the reference row are drawn as a chosen character (default `.`). The reference is the top row by default and is changed with Ctrl+right-click on a title. Only valid residues are compared; the data are not changed.
- **VIEW-08 Split window [P1].** Vertical split: shared vertical scroll, independent horizontal scroll, draggable splitter. Horizontal split: a second pane below with independent scrolling. Choosing the command again removes the split.
- **VIEW-09 Hide / show columns [P1].** Hides the selected columns from the display without deleting them, and shows them again.
- **VIEW-10 Save view options as default [P0].** Saves the current document's view settings (font, colours, mode, toggles) as the defaults for new and opened documents.
- **VIEW-11 Customize shortcuts [P1].** A list of alignment-window menu items; select one, press a key combination to assign it, or clear it. *Impl:* stored as Electron accelerators.
- **VIEW-12 UI toggles [P1].** Hide or show the control bar; the pointer position tooltip; click-to-rename titles; show or hide the Translation Toggle Control panel (ALN-03) and the MI Examiner panel (RNA-02).

## 6. Sequence menu

- **SEQ-01 Single-sequence editor [P0].** Opened by New Sequence, Edit Sequence, Edit all selected (steps through the selection as "n of N") and Open at cursor position.
  - Fields: name, type, length and true length, position and true position, font size.
  - Controls: Lock sequence checkbox, Insert/Overwrite, a coloured residue area with a ruler, a Color checkbox.
  - Buttons: Apply, Apply & Close, Cancel.
- **SEQ-02 GenBank field panel [P1].** An expandable pane of editable GenBank fields, each with a zoom-to-large-editor button.
- **SEQ-03 Spoken read-back [P2].** Reads the sequence aloud character by character with highlighting; Esc stops. *Impl:* Web Speech API (speechSynthesis).
- **SEQ-04 Position tools [P1].** Select positions (ranges applied to the selected rows). Convert between alignment columns and true positions. Extract subsequences from coordinate lists given as gapped or true positions.
- **SEQ-05 Rename titles from fields [P1].** Replace titles with LOCUS, DEFINITION, ACCESSION or PID/NID, or with field combinations.
- **SEQ-06 Sort sequences [P1].** By title, LOCUS, DEFINITION, ACCESSION, PID, REFERENCE or COMMENT; by residue frequency in the selected column or columns (most frequent first, valid residues only); by a selected range; by linked-tree order; or reverse the current order.
- **SEQ-07 Sequence groups [P1].** Named groups with a description and a colour that tints the members' titles. A group's alignment can be locked so members slide together. A dialog manages groups and members (<< >>, Delete). Submenu: Group selected, Add selected to group, Remove selected from groups.
- **SEQ-08 Gap commands [P0].** Lock or unlock the selected gaps, or all gaps in the selected rows (Shift+Ctrl+Space). Degap removes unlocked gaps only (Ctrl+Space). Insert N gaps at the selection or at a given position.
- **SEQ-09 Masks [P1].** Set as sequence mask: gap characters exclude a column. Set as numbering mask: output is numbered by that row's true positions. Create a new mask (all `*`), Toggle the mask over a selection, Clear masks. Create or set an RNA structure mask (bracket notation).
- **SEQ-10 Manipulations [P0].** lowercase or UPPERCASE; reverse (without complementing); remove digits and whitespace. Per-row colour toggle (P2).
- **SEQ-11 Complement / Reverse complement [P0].** Complements A, C, G, T and U, case-preserving, and also complements all IUPAC codes (R/Y, K/M, B/V, D/H; S, W and N are unchanged). This full IUPAC handling goes beyond the reference program. Applying either command to a protein row does nothing.
- **SEQ-12 DNA→RNA / RNA→DNA [P0].** Converts T↔U and sets the row type.
- **SEQ-13 Nucleotide composition [P0].** Counts and mol% for each base, with IUPAC ambiguity codes listed as they occur. Also gives length, G+C%, A+T%, and molecular weight for single and double strands, computed as the sum of nucleotide monophosphates minus water per linkage plus end corrections (DNA: dA 312.2, dG 328.2, dC 288.2, dT 287.2; RNA: A 328.2, G 344.2, C 304.2, U 305.2). Output is a bar chart in colour-table colours plus a text report.
- **SEQ-14 Formatted translation & codon usage [P0].** Translates frames 1, 2 and 3 (frames -1, -2 and -3 are added) or the selected region. The report shows numbered codon lines with the amino acids underneath. Options: 1- or 3-letter codes; whole sequence or the selection only. An optional 64-codon usage table is laid out as a 4x4 grid; each codon shows its count, its fraction from the active codon-usage table, and its amino acid.
- **SEQ-15 ORF tools [P0].** Find Next ORF (also under Edit) searches forward from the last selection using the preference start codons, stop codons and minimum length, and highlights the ORF. Sorted six-frame translation writes ORFs as FASTA protein, headed `title: start to end: Frame ±n len aa`, sorted by position. Options: minimum length, maximum length, start codon ATG / Any (stop to stop) / custom, process several sequences, and save directly to a file. Unsorted streaming six-frame translation suits whole genomes (P1).
- **SEQ-16 Restriction map [P0].**
  - Enzyme selection: include or exclude 4-base, 5-base, degenerate and long (6+ base) sites; all isoschizomers or one prototype per site; supplier filter; individual enzymes; a View enzyme table button.
  - Topology: linear or circular, with sites spanning the origin handled.
  - Report sections:

    | Section | Default |
    |---|---|
    | Both-strand map with cut marks | on |
    | Alphabetical enzyme list (site, number of cuts, positions) | on |
    | Numeric list of cut positions | off |
    | Single cutters | off |
    | Enzymes cutting 5 or fewer times | on |
    | Frequency summary | off |
    | Non-cutters | on |

  - Translation: an optional 3-frame translation of the top strand and/or of the complement.
  - Cut positions are numbered at the actual cleavage point.
  - Fragment list with average and monoisotopic mass for each strand (P1). Add the sites as features (P1).

  *Impl:* each site is compiled from IUPAC codes into a matcher; both strands are scanned (palindromes once); for circular DNA the sequence is wrapped by (site length - 1). Runs in a worker with progress.
- **SEQ-17 Primer / oligo Tm [P0].** Tm for an oligo or a selected block.
  - Methods: Wallace (2+4), %GC salt-adjusted, and nearest-neighbour (SantaLucia 1998 unified parameters).
  - Corrections: Na+, Mg2+ and dNTP corrections (Owczarzy 2008) and oligo concentration.
  - Mismatch Tm against the corresponding region of other aligned sequences, using published single-mismatch parameters.
  - Also reports oligo MW, extinction coefficient, GC% and self-complementarity, with a hairpin/dimer check as P1.
  - Map primers or primer pairs onto the alignment within a mismatch threshold (P1).
- **SEQ-18 Nucleic-acid exact mass [P1].** Average and monoisotopic mass for DNA or RNA, with 5' and 3' end-chemistry options. Also a table of masses and base counts for the selected columns of the selected sequences (P2).
- **SEQ-19 Protein composition, MW & pI [P0].** Counts and mol% for each amino acid; length; MW as the sum of residue masses plus water, both average and monoisotopic (X = 110 Da, B = mean of D and N, Z = mean of E and Q, a terminal `*` is ignored). Additions beyond the reference program: isoelectric point (bisection on the net-charge equation, with a choice of pK set such as EMBOSS or Bjellqvist), net charge at pH 7, and extinction coefficient and A280 (Pace method, with cystines or reduced). Output is a bar chart plus a text report.
- **SEQ-20 Hydrophobicity profiles [P1].** Mean hydrophobicity (sliding window, value plotted at the window centre), hydrophobic moment (100° per residue) and mean hydrophobic moment. Scales: Kyte-Doolittle, Eisenberg, Cornette, Hopp-Woods, Parker and others, plus user scale files. Options: window size; degapped or as aligned; overlay several proteins. Output is a line plot with legend, print and copy.
- **SEQ-21 Helical wheel & moment matrix [P2].** Helical-wheel projection of a selection. A matrix of hydrophobic moment by angle (0-180°) along the sequence, shown in the matrix plotter.
- **SEQ-22 Permanent translate / reverse translate [P0].** Translate replaces the row with its protein using the active genetic code. Reverse-translate turns protein into DNA using each amino acid's most preferred codon from the codon-usage table, so information is lost. Translate in selected frame treats the first selected column as frame +1. Gaps are preserved, not treated as unknown residues.
- **SEQ-23 Toggle translation (reversible) [P0].** Toggle selected rows (Ctrl+G); toggle in the selected frame; toggle only CDS features to get a hybrid DNA/protein view (P1). The original codons are kept. One protein gap equals three locked nucleotide gaps. Rows that were protein to begin with are unaffected.
- **SEQ-24 Pairwise alignment [P0].**
  - Global optimal alignment with affine gaps (Gotoh three-matrix dynamic programming, end gaps penalised).
  - End-free overlap alignment, where end gaps cost nothing; with an identity matrix it finds exact overlaps.
  - Calculate identity and similarity for the current pair without realigning.

  Results are written into the document, and a summary of identity, similarity, score and length is shown. *Impl:* linear-space Hirschberg/Myers-Miller for long sequences.
- **SEQ-25 Similarity matrix selection [P0].** BLOSUM62 (default), PAM40, PAM80, PAM120, PAM250, IDENTITY (mismatch -10000), DAYHOFF, MATCH (+1/-1), GONNET, and user matrices in NCBI format. A View matrix command shows the file. One active setting is shared by shading and pairwise alignment, and is reachable from both the Sequence and Alignment menus.
- **SEQ-26 Dot plot [P1].** A window slides along each diagonal and a point is plotted at the window centre. Modes: shaded (fraction of matches in the window) or black and white above a mismatch limit. For proteins, similar residues can count as matches. The matrix can be saved as text. Output goes to the matrix plotter (RNA-05). *Impl:* a typed array with downsampling, so the reference program's limit of about 2000 residues does not apply.
- **SEQ-27 Feature annotation [P1].**
  - Editor: a feature list; name; description; start and end as true or alignment positions (the other is computed); colour; shape (rectangle, oval, diamond, arrow; reversed coordinates give the direction); type (undefined or one of the GenBank feature keys).
  - Editor buttons: Add, Modify (several features at once, changing only shared fields), Delete, Up/Down for drawing order.
  - Annotate Selection and Update Annotation, from the grid context menu.
  - Auto-annotate from GenBank FEATURES with chosen keys, handling complement() and join(), with one colour or a colour per type.
  - Copy the top row's features to the other selected rows as a template.
  - Count, sort and clear features; add a source feature from the title (P2).

  Features follow their true positions when the alignment changes.
- **SEQ-28 Taxonomy & online record updates [P2].** Extract taxonomy from titles using tab-delimited lineage tables (three mapping modes). Update GenBank fields for rows whose titles hold a gi or accession. Fetch PubMed references through E-utilities.

## 7. Alignment menu

- **ALN-01 Multiple sequence alignment (replaces ClustalW) [P0].** Progressive alignment.
  - Distances: k-mer (quick) or pairwise alignment (full).
  - Guide tree: NJ (default) or UPGMA.
  - Profile-profile alignment with Gotoh affine gaps.
  - Matrices: protein BLOSUM, PAM or Gonnet series, chosen by divergence; nucleotide IUB or ClustalW identity.
  - Options: gap open and extend; Clustal-style position-specific gap penalties (P1); iterative refinement (P1); align the selection or everything.
  - The output keeps the input order and restores titles, GenBank fields, features and groups. If run on a translation-toggled view, the gaps are mapped back to codons (ALN-02).
  - The guide tree is attached to the document. An optional NJ tree with N bootstraps (default 1000) uses PHY-02.

  Runs in a worker with a log, progress and Cancel. External MAFFT, MUSCLE or Clustal Omega can be used through ACC-01 (P2).
- **ALN-02 Codon-preserving nucleotide alignment [P0].** Toggle to protein view, align by hand or with ALN-01, and the protein gaps are written back as whole codons. Toggling back gives a codon-aware DNA alignment.
- **ALN-03 Toggle translation for all rows (Ctrl+T) & gap modes [P0].** Translates in frame 1. Gap handling is set on the Translation Toggle Control panel:
  - Force contiguous codons: gaps are moved and padded so they sit between codons as triplets.
  - Ignore gaps that split codons: such gaps stay in the DNA but are skipped in translation.
  - Neither: gaps are translated literally, giving X or a frameshift.

  The first two are mutually exclusive. Saving always writes the nucleotides.
- **ALN-04 Column cleanup [P0].** Minimize (remove columns that are all gaps). Strip every column that contains any gap. Flush (pad shorter rows with trailing gaps). Minimize to mask (keep only columns the mask includes) (P1).
- **ALN-05 Sequence identity matrix [P1].** For each pair of rows (the selection, or all): identical positions divided by the length of the longer sequence after removing columns where both have a gap. A residue against a gap is a mismatch. Only valid residues count, and `*` counts as a gap. Output is an upper-triangle text table (diagonal 1.000), savable as TSV or CSV.
- **ALN-06 Consensus [P0].** Majority rule over the selection. The most frequent character is used if its frequency is at least the threshold (default 60%); otherwise the non-consensus character is written. Gaps either compete like residues or only count toward percentages. IUPAC ambiguity output is optional. The consensus is appended as a row titled "Consensus". **IUPAC consensus of selected columns** (nucleotides, no threshold) writes one ambiguity code per column that covers every base seen.
- **ALN-07 Entropy H(x) plot [P1].** Per-column Shannon entropy, H = -Σ f ln f, in nats, over valid residues in the selected rows. Honours the sequence mask and numbers positions by the numbering mask. Output is an area chart plus a text list.
- **ALN-08 Positional summaries [P1].** Per-column counts of A, G, C, T/U and gaps (with the mask and numbering header). The amino-acid equivalent, as counts and as frequencies. A frequency table for any characters, with `~ - .` pooled as gaps.
- **ALN-09 Find conserved regions [P1].** Finds candidate primer sites or motifs. Parameters: no gaps / at most N gaps per segment (default 2) / at most N contiguous gaps (default 1); minimum length in residues present in every row (default 15); maximum average entropy (0.2); maximum entropy per column (0.2) with N exceptions (default 2). Output: a text report (start-end, consensus, length, average entropy and per-position entropy) and/or one FASTA sub-alignment per region.
- **ALN-10 Static dot-identity copy [P1].** A new document in which residues identical to the top row are replaced by `.`, for figures.
- **ALN-11 Legacy alignment utilities [P2].** Information scan (sliding-window information content). Overview bitmap with one pixel per residue. Align structure masks (when every other row is a mask). Align `|` or space delimiters across rows. Column-range mass and base-count table. Spotfire exports are replaced by CSV.

## 8. Phylogeny (built-in; replaces PHYLIP and the external tree viewer)

- **PHY-01 Distance matrix [P1].** Nucleotide: p-distance, Jukes-Cantor, Kimura 2-parameter, Tamura-Nei, and LogDet (P2). Protein: p-distance, Poisson and Kimura protein. Gaps handled by pairwise or complete deletion. Output is a PHYLIP square matrix or CSV.
- **PHY-02 Tree building & bootstrap [P1].** NJ and UPGMA, with Fitch-Margoliash least squares and Kitsch as P2. Bootstrap resampling of N replicates and a majority-rule consensus with support values. Output is Newick attached to the alignment and opened in the viewer.
- **PHY-03 Parsimony / maximum likelihood [P2].** Link out: export a PHYLIP infile and run a user-installed PHYLIP, IQ-TREE or RAxML through ACC-01, then import the tree.
- **PHY-04 Tree viewer [P1].** Opens Newick/PHYLIP; for files with several trees, a picker is shown.
  - Layouts: rectangular phylogram and cladogram; radial (P2).
  - Interaction: flip a node by clicking it; edit labels; show or hide branch lengths and support values; reroot at the midpoint or an outgroup.
  - Multifurcations are kept, with an option to resolve them into binary nodes with zero-length branches.
  - Output: print, save Newick, export SVG or PNG, copy.
- **PHY-05 Trees linked to an alignment [P1].** Import, view and remove linked trees (no limit). Associate an open tree with an alignment. Trees are saved in the project. Rows can be sorted by tree order (SEQ-06).

## 9. Accessory Application menu

- **ACC-01 External tool wrapper [P2].** Registers any command-line program as a menu item with a generated dialog.
  - Basics: program path (a `<SeqBench>` macro for relative paths), description.
  - Auto-feed: the selection or all rows, as FASTA, GenBank, PHYLIP, PIR, MSF, GCG or EMBL; optional degap; optional fixed file name; one file per sequence; title truncation to 10 characters and spaces to `_`; renaming of duplicates with a report.
  - Command line: input and output prefixes and their position; arbitrary temporary names; default arguments.
  - Redirection: stdin and stdout, and a keystroke file for menu-driven programs.
  - Dialog controls: up to 50 checkboxes and 50 inputs mapped to switches, a free-text parameter box and a documentation button.
  - Output: the main output and up to 10 extra outputs, each opened as an alignment, as text, or in an external program.
  - Advanced: chaining accessories, hidden accessories, running without the dialog.

  *Impl:* `child_process.spawn` with no shell, a JSON configuration and a temp folder.
- **ACC-02 Identity-to-reference plot (IdPlot replacement) [P2].** Built-in: a copy in which residues identical to the first row, or to a row named "consensus", become `.`, optionally ignoring gaps in the reference.
- **ACC-03 Contig assembly (CAP replacement) [P2].** Built-in greedy overlap-layout-consensus using end-free pairwise alignment of both orientations. Parameters: minimum overlap (bases) and minimum % identity. Output is an aligned contig with its consensus.
- **ACC-04 Local BLAST [P2].** Link out. If NCBI BLAST+ is installed and its path is set, it wraps makeblastdb (nucleotide or protein database from FASTA) and blastn/blastp/blastx/tblastn/tblastx. Options: database, matrix and batch of queries. The text report opens in the editor. Otherwise the feature is disabled and the user is pointed to WWW-01.

## 10. RNA menu

- **RNA-01 Mutual information [P1].** For all column pairs: M = H(x) + H(y) - H(x,y), in natural log, over A, C, G, U and gap (ambiguity codes ignored). Also R1 = M/H(x) and R2 = M/H(y). Honours masks.
  - Table options: TSV or CSV; full table or above the diagonal only; R1 and R2 tables; diagonal set to H(x) or 0.
  - Ranked lists: Pbest (within P% of the best, P from 0 to 50) and Nbest (top N), each per position or overall, sorted by M, R1 or R2.
  - Output: open the table in the matrix plotter or an external program; alignment or mask numbering; LF or CRLF line endings.
- **RNA-02 MI Examiner panel [P2].** Enter X and Y as single positions, lists or ranges; ranges are paired antiparallel, as in a helix. Shows H(x), H(y), H(xy), M, R1 and R2 and a base-pair frequency table including gaps. A Text-> button sends the summary to the editor.
- **RNA-03 Covariation [P2].** Each column is recoded as a pattern of first-occurrence indices; pairs of non-invariant columns with identical patterns are reported. Output: a list (as bases or positions) and/or a table (5 = covary, 1 = both invariant, 0 = otherwise).
- **RNA-04 Potential pairings [P2].** Column pairs that can base-pair in all rows, or all but N, under a chosen set of allowed pairs. Default A-U, G-C, G-U and gap-gap; optional C-U, C-A, G-A, A-A, G-G, C-C, U-U and base-gap. Invariant pairs can be filtered out. Output: a list and/or a table of counts or frequencies.
- **RNA-05 Matrix plotter [P1].** Plots any TSV/CSV numeric matrix with position headers, after reporting its size and offering a sub-range. Zoom 25-800%, forced point size, low and high thresholds (values above the high threshold get a highlight colour), click or hover readout of x, y and value (Data Examiner), copy or save PNG. Plot > Line Graph of Rows shows one row or column as an area graph, linked to the 2-D plot, with arrow-key stepping, print and copy. Used by SEQ-26, SEQ-21 and RNA-01. *Impl:* WebGL heatmap with tiling, so large matrices draw quickly.
- **RNA-06 RNA secondary-structure prediction [P2].** The reference program has none. Optional built-in Nussinov or simplified nearest-neighbour MFE folding (stacking energies only). The result is written as dot-bracket into a structure mask row. Otherwise link out to an RNAfold web server.

## 11. Chromatogram (trace) viewer

- **TRC-01 Open ABI/SCF traces [P1].** Reads ABIF (.ab1/.abi: 310, 373, 377, 3700, 3730) and SCF v2/v3. Opens a trace window plus an alignment document holding the editable base calls; the original calls are kept. *Impl:* a typed-array parser of the ABIF directory (DATA9-12, PBAS, PLOC, PCON, FWO_).
- **TRC-02 Trace display [P1].** Four-colour curves, base calls and a ruler. Zoom menu, separate horizontal scale, a vertical peak-height bar, a crosshair position readout, mouse selection and Ctrl+F search.
- **TRC-03 Base-call editing [P1].** Switch between the editable and original sequences. Overtype a highlighted base. Revert the edited calls to the original.
- **TRC-04 Reverse-complement view [P1].** Flips both the curves and the calls; printing and copying work in this view.
- **TRC-05 Copy / export / info [P1].** Copy the selected bases. Export the sequence as raw text or FASTA. File > Info shows header fields (sample, run, instrument).
- **TRC-06 Print trace [P1].** A multi-page printout with a header. Print scaling presets or a custom %. Copy the view as PNG or SVG.
- **TRC-07 Raw data & quality [P2].** View and export the raw versus analysed channel data. A per-base quality bar from PCON is shown when present (an addition).

## 12. Plasmid map

- **PLS-01 Create plasmid from sequence [P1].** Circular or linear map. Starts with 10 position marks and the title centred, with a restriction scan of common commercial enzymes run in the background.
- **PLS-02 Vector menu [P1].** Restriction Sites: Show/Don't-show lists offering enzymes that cut 5 or fewer times, with U marking unique cutters; labels are linked to their sites. Positional Marks: individual marks or divide into N. Add Feature: name, start, end and shape (arrow, wide arrow, box, wide box), with the direction taken from start and end and origin crossing handled. Properties: polylinker detail band, feature manager, fonts for title, features, enzymes and positions.
- **PLS-03 Drawing tools [P2].** Lines, arrows, shapes and text. Select, move and scale. Object properties. Bring forward or send back; group or ungroup. Dragging the whole vector carries its labels.
- **PLS-04 Plasmid file / print / export [P1].** Save and open `.sbplasmid` (JSON). Print with margins. Export PNG or SVG at a chosen size. Copy to the clipboard.
- **PLS-05 Re-index maps after an enzyme-table update [P2].** Recomputes the site positions in saved maps after enzyme data changes.

## 13. World Wide Web menu

- **WWW-01 NCBI web BLAST [P1].** Sends the selected degapped sequences to NCBI. Programs: blastn, blastp, blastx, tblastn and tblastx; databases such as nt, nr and refseq. Options: low-complexity filter, gapped alignment, matrix and alignment display format; PSI-BLAST and PHI-BLAST are supported through program parameters. Results open as text in the editor or as HTML in the browser. Queries are batched in a queue. *Impl:* the BLAST URL API (Put, then poll Get with the RID), respecting NCBI rate limits (polling no more than once a minute per RID, and serialized requests). The endpoint can be edited. An "Open in browser" mode builds a prefilled query URL instead.
- **WWW-02 Other auto-fed services [P2].** PROSITE scan through the ScanProsite URL API. The defunct nnPredict and WebCutter services are replaced by links to current equivalents (a secondary-structure predictor, NEBcutter). Primer3, Entrez/PubMed and tool-catalogue links. *Impl:* the sequence is prefilled in the URL where the service supports it; otherwise it is copied to the clipboard and the page is opened with `shell.openExternal`.
- **WWW-03 Bookmarks [P2].** Up to 500 name/URL pairs, opened in the system browser. Ships with a default set and can be edited in a small table or as text.

## 14. Options menu

- **OPT-01 Preferences dialog [P0].** Tabs: General, ORFs, Pairwise, Consensus, Mutual Information, Covariation, Potential Pairings, Mass, Network/Folders. Save as defaults, or keep for this session only.
- **OPT-02 General & valid residues [P0].** Include lists that decide which characters count as residues in shading, identity, entropy and consensus. Nucleotide default `AGUCT-~.`; protein default `ACDEFGHIKLMNPQRSTVWY-~.`; `>>` and `<<` move characters between lists. "Count non-included residues as positions". Also: confirm Revert, undo levels, FASTA line length, GenBank block size, LF line endings, pairing characters, and choosing the genetic code from a title rule.
- **OPT-03 ORF & translation output [P0].** Start codons (`ATG;TTG`), stop codons (remove one to allow read-through), minimum ORF length, 1- or 3-letter codes, whole sequence or selection, codon-usage table on or off.
- **OPT-04 Pairwise alignment parameters [P0].** Protein gap open 8 and extend 2. Nucleotide gap open 3, extend 1, match 2, mismatch 1.
- **OPT-05 Consensus parameters [P0].** Threshold (default 60%), non-consensus character (default blank), gaps as residues, IUPAC codes.
- **OPT-06 Folders & network [P1].** Temp folder, BLAST+ path and database folder, NCBI base URL and API key, and a proxy (system proxy or manual host and port). *Impl:* `session.setProxy`.
- **OPT-07 Colour table editor [P0].** Separate nucleotide and amino-acid tables. Double-click a swatch to change it. +/- adds or removes characters. Save, import and export the table, and restore the default. Presets: default, BLOSUM, PAM250, Kyte-Doolittle hydrophobicity, codon degeneracy, plus Clustal, Zappo and Taylor (additions). Also opens from a toolbar button. *Impl:* our own JSON or text format, with an importer for BGR-hex tables.
- **OPT-08 Genetic code & codon-usage table [P0].** The NCBI genetic codes (tables 1-33) are used for translation. A codon-usage table (GCG CodonFrequency format, default E. coli) drives reverse translation and the codon report. A View table command shows it. Changes apply immediately, without a restart.
- **OPT-09 Restriction enzyme database & browser [P0].** A bundled REBASE-derived table (recognition site, top and bottom cut positions, overhang, isoschizomers, suppliers) that can be updated from a REBASE gcgenz or emboss file. View enzymes by supplier: recognition site with cut marks, isoschizomers, other suppliers, and the date of the supplier data.
