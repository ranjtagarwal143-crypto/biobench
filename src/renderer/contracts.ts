/**
 * Renderer-side contracts shared by the shell, the alignment editor, the result views and the
 * command/action layer. Types only — implementations live in the modules listed in docs/ARCHITECTURE.md.
 */
import type { FormatId, ProgressFn, Report, Sequence } from '../core/types.ts';

/* ===================== Host (desktop via preload, or plain browser) ===================== */

export interface OpenedFile {
  name: string; // base name, e.g. "CFTR.fasta"
  path?: string; // absolute path (desktop only)
  size: number;
  /** set for text files */
  text?: string;
  /** set for binary files (ABI/SCF traces, anything containing NUL bytes) */
  bytes?: Uint8Array;
}

export interface FileFilter {
  name: string;
  extensions: string[]; // without dot; ["*"] = all
}

export interface HttpRequest {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface Host {
  kind: 'desktop' | 'web';
  openFiles(opts?: { multiple?: boolean; filters?: FileFilter[]; title?: string }): Promise<OpenedFile[]>;
  readFile(path: string): Promise<OpenedFile>;
  /** Save data. With opts.path and no dialog=true it writes directly. Returns saved path/name or null if cancelled. */
  saveFile(opts: { defaultName: string; filters?: FileFilter[]; data: string | Uint8Array; path?: string; dialog?: boolean }): Promise<string | null>;
  openExternal(url: string): Promise<void>;
  /** HTTP without CORS limits on desktop (performed by the main process) */
  http(req: HttpRequest): Promise<HttpResponse>;
  setTitle(title: string): void;
  /** tells the main process whether there are unsaved documents (close confirmation) */
  setDirty(dirty: boolean): void;
  print(): void;
  printToPDF(defaultName: string): Promise<string | null>;
  toggleDevTools(): void;
  getSettings(): Promise<Record<string, unknown>>;
  setSettings(settings: Record<string, unknown>): Promise<void>;
  recentFiles(): Promise<string[]>;
  addRecent(path: string): Promise<void>;
  /** files given on the command line / double-clicked in Explorer (also while running) */
  onOpenFiles(cb: (files: OpenedFile[]) => void): void;
  /** run an external program (e.g. local BLAST+); desktop only */
  runProcess?(cmd: string, args: string[], opts?: { input?: string; cwd?: string; timeoutMs?: number }): Promise<{ code: number; stdout: string; stderr: string }>;
  appInfo(): Promise<{ version: string; platform: string; electron?: string }>;
}

/* ===================== Documents & store ===================== */

export type ColorSchemeId = 'nucleotide' | 'clustal' | 'zappo' | 'taylor' | 'hydrophobicity' | 'mono';
export type ShadeMode = 'none' | 'identity' | 'similarity' | 'consensus-diff';

export interface EditorSettings {
  fontSize: number; // px, 9..24
  colorScheme: ColorSchemeId;
  /** draw residues as coloured blocks (BioEdit "background colour") vs coloured letters */
  colorBackground: boolean;
  shade: ShadeMode;
  /** fraction 0..1 of sequences that must agree for identity/similarity shading */
  shadeThreshold: number;
  showConsensus: boolean;
  showRuler: boolean;
  /** draw residues identical to the reference row as '.' */
  dotIdentical: boolean;
  /** reference row (sequence id) for dotIdentical / consensus-diff; null = consensus */
  referenceSeqId: string | null;
  /** sequence id whose ungapped positions number the ruler (BioEdit numbering mask); null = columns */
  numberingSeqId: string | null;
  nameWidth: number; // px
  /** show three-frame translation rows under nucleotide sequences? null = off */
  translationFrame: 0 | 1 | 2 | null;
}

export interface AlignmentDoc {
  id: string;
  title: string;
  filePath?: string;
  format?: FormatId;
  sequences: Sequence[];
  dirty: boolean;
  settings: EditorSettings;
}

export interface EditorSelection {
  /** whole sequences selected via the title column (indices into doc.sequences, sorted) */
  rows: number[];
  /** rectangular residue block, rows r0..r1 inclusive, columns c0..c1-1 (half-open); null = none */
  block: { r0: number; r1: number; c0: number; c1: number } | null;
  /** caret position (insertion point before column `col` of row `row`) */
  cursor: { row: number; col: number };
}

export interface AppPrefs {
  theme: 'system' | 'light' | 'dark';
  geneticCode: number;
  defaultEditor: EditorSettings;
  /** language of the UI; only 'zh-CN' strings are required, 'en' optional */
  locale: 'zh-CN' | 'en';
  [key: string]: unknown;
}

export type StoreEvent = 'docs' | 'active' | 'doc' | 'selection' | 'settings' | 'prefs';

export interface Store {
  readonly docs: readonly AlignmentDoc[];
  activeDocId: string | null;
  prefs: AppPrefs;
  /** dirty: true for derived results that exist only in memory (asks to save on close) */
  newDoc(init: { title: string; sequences: Sequence[]; filePath?: string; format?: FormatId; dirty?: boolean }): AlignmentDoc;
  getDoc(id: string): AlignmentDoc | undefined;
  activeDoc(): AlignmentDoc | null;
  setActive(id: string | null): void;
  removeDoc(id: string): void;
  /** replace the sequences of a document as one undoable step */
  applyEdit(docId: string, label: string, sequences: Sequence[], selection?: EditorSelection): void;
  undo(docId: string): boolean;
  redo(docId: string): boolean;
  canUndo(docId: string): string | null; // label of the step or null
  canRedo(docId: string): string | null;
  markSaved(docId: string, filePath?: string, format?: FormatId): void;
  rename(docId: string, title: string): void;
  updateSettings(docId: string, patch: Partial<EditorSettings>): void;
  getSelection(docId: string): EditorSelection;
  setSelection(docId: string, sel: EditorSelection): void;
  setPrefs(patch: Partial<AppPrefs>): void;
  on(event: StoreEvent, cb: (docId?: string) => void): () => void;
}

/* ===================== Workspace (tabs/panes) ===================== */

export interface ExportPayload {
  defaultName: string; // without extension
  svg?: string;
  text?: string;
  csv?: string;
  png?: () => Promise<Uint8Array>;
}

export interface ViewHandle {
  dispose?(): void;
  /** called after the container changed size */
  onResize?(): void;
  onActivate?(): void;
  focus?(): void;
  exportData?(): ExportPayload;
}

export interface PaneSpec {
  title: string;
  /** 'alignment' | 'report' | 'chart' | 'tree' | 'dotplot' | 'trace' | 'plasmid' | 'restriction' | 'rna' | 'blast' | 'info' | ... */
  kind: string;
  /** the alignment document this pane belongs to (alignment panes) or was computed from */
  docId?: string;
  closable?: boolean;
  render(container: HTMLElement): ViewHandle;
}

export interface Workspace {
  openPane(spec: PaneSpec): string; // returns pane id
  closePane(id: string): void;
  activatePane(id: string): void;
  activePaneId(): string | null;
  paneOfDoc(docId: string): string | null;
  setPaneTitle(id: string, title: string): void;
  /** the view handle of the active pane (for export / print) */
  activeView(): ViewHandle | null;
  onChange(cb: () => void): () => void;
}

/* ===================== Alignment editor ===================== */

export type EditMode = 'select' | 'edit' | 'slide';

export interface AlignmentEditorApi extends ViewHandle {
  readonly docId: string;
  mode: EditMode;
  /** true = insert (shift residues right), false = overwrite */
  insert: boolean;
  setMode(mode: EditMode): void;
  setInsert(insert: boolean): void;
  refresh(): void;
  scrollTo(row: number, col: number): void;
  /** visible column range, for status bar */
  visibleRange(): { c0: number; c1: number; r0: number; r1: number };
  /** register listeners: 'cursor' fires on caret/selection move */
  on(event: 'cursor' | 'mode', cb: () => void): () => void;
}

/* ===================== Commands & menus ===================== */

export interface CommandDef {
  id: string; // "file.open", "align.clustal", ...
  label: string; // Chinese UI label
  accel?: string; // "Ctrl+O", "Ctrl+Shift+S", "F3"
  enabled?(ctx: AppContext): boolean;
  checked?(ctx: AppContext): boolean;
  run(ctx: AppContext): void | Promise<void>;
}

export interface MenuItemSpec {
  command?: string;
  label?: string; // submenu label
  submenu?: MenuItemSpec[];
  separator?: true;
}

export interface MenuSpec {
  label: string;
  items: MenuItemSpec[];
}

export interface CommandRegistry {
  register(defs: CommandDef | CommandDef[]): void;
  get(id: string): CommandDef | undefined;
  run(id: string): Promise<void>;
  all(): CommandDef[];
}

/* ===================== UI kit ===================== */

export interface FieldOption {
  value: string | number;
  label: string;
}

export interface FieldDef {
  key: string;
  label: string;
  type: 'number' | 'text' | 'textarea' | 'select' | 'checkbox' | 'radio' | 'sequences';
  /** select/radio choices; for 'sequences' the picker lists the active document's sequences */
  options?: FieldOption[];
  value?: unknown;
  min?: number;
  max?: number;
  step?: number;
  rows?: number;
  help?: string;
  /** hide unless another field has a given value */
  showIf?: { key: string; equals: unknown };
}

export interface ProgressHandle {
  update(fraction: number, message?: string): void;
  close(): void;
  readonly signal: AbortSignal;
}

export interface UiKit {
  form(title: string, fields: FieldDef[], opts?: { okLabel?: string; description?: string; width?: number }): Promise<Record<string, any> | null>;
  confirm(title: string, message: string, opts?: { okLabel?: string; cancelLabel?: string; danger?: boolean }): Promise<boolean>;
  /** three-way choice for "save changes?" style questions */
  choose(title: string, message: string, choices: string[]): Promise<number>; // index, -1 = cancel
  alert(title: string, message: string): Promise<void>;
  prompt(title: string, label: string, value?: string): Promise<string | null>;
  toast(message: string, kind?: 'info' | 'ok' | 'error'): void;
  progress(title: string, opts?: { cancellable?: boolean }): ProgressHandle;
  /** opens a pane rendering a generic report (text/table/chart/matrix) */
  showReport(report: Report, opts?: { docId?: string }): string;
}

/* ===================== Worker RPC ===================== */

export interface WorkerClient {
  /** call a function registered in src/renderer/worker.ts by name */
  call<T = unknown>(fn: string, args: unknown[], opts?: { onProgress?: ProgressFn; signal?: AbortSignal }): Promise<T>;
}

/* ===================== Application context ===================== */

export interface AppContext {
  host: Host;
  store: Store;
  workspace: Workspace;
  commands: CommandRegistry;
  ui: UiKit;
  worker: WorkerClient;
  /** the editor of the active alignment pane, if any */
  activeEditor(): AlignmentEditorApi | null;
  /** open parsed sequences as a new alignment document pane */
  openDocument(init: { title: string; sequences: Sequence[]; filePath?: string; format?: FormatId; dirty?: boolean }): string;
}
