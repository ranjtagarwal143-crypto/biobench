/**
 * Document store with per-document undo/redo, selection and editor settings.
 */
import type { FormatId, Sequence } from '../core/types.ts';
import { newId } from '../core/seq/alphabet.ts';
import type { AlignmentDoc, AppPrefs, EditorSelection, EditorSettings, Store, StoreEvent } from './contracts.ts';

export const DEFAULT_EDITOR: EditorSettings = {
  fontSize: 14, colorScheme: 'nucleotide', colorBackground: true, shade: 'none', shadeThreshold: 0.6,
  showConsensus: true, showRuler: true, dotIdentical: false, referenceSeqId: null, numberingSeqId: null,
  nameWidth: 180, translationFrame: null,
};

export const DEFAULT_PREFS: AppPrefs = {
  theme: 'system', geneticCode: 1, defaultEditor: DEFAULT_EDITOR, locale: 'zh-CN',
  undoLevels: 50, orfMinAA: 100, orfStart: 'atg', consensusThreshold: 0.6, blastPath: '',
};

interface Snapshot { label: string; sequences: Sequence[]; selection: EditorSelection }
interface DocState { undo: Snapshot[]; redo: Snapshot[]; selection: EditorSelection }

const emptySel = (): EditorSelection => ({ rows: [], block: null, cursor: { row: 0, col: 0 } });

export class DocStore implements Store {
  private _docs: AlignmentDoc[] = [];
  private state = new Map<string, DocState>();
  private listeners = new Map<StoreEvent, Set<(id?: string) => void>>();
  activeDocId: string | null = null;
  prefs: AppPrefs;

  constructor(prefs?: Partial<AppPrefs>) {
    this.prefs = { ...DEFAULT_PREFS, ...(prefs ?? {}), defaultEditor: { ...DEFAULT_EDITOR, ...((prefs?.defaultEditor as Partial<EditorSettings>) ?? {}) } };
  }

  get docs(): readonly AlignmentDoc[] { return this._docs; }

  private emit(ev: StoreEvent, id?: string): void {
    this.listeners.get(ev)?.forEach(cb => { try { cb(id); } catch (e) { console.error(e); } });
  }

  on(event: StoreEvent, cb: (docId?: string) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(cb);
    return () => this.listeners.get(event)?.delete(cb);
  }

  newDoc(init: { title: string; sequences: Sequence[]; filePath?: string; format?: FormatId; dirty?: boolean }): AlignmentDoc {
    const protein = init.sequences.length > 0 && init.sequences.filter(s => s.type === 'PROTEIN').length > init.sequences.length / 2;
    const settings: EditorSettings = { ...this.prefs.defaultEditor };
    if (protein && settings.colorScheme === 'nucleotide') settings.colorScheme = 'clustal';
    if (!protein && settings.colorScheme !== 'mono') settings.colorScheme = 'nucleotide';
    const doc: AlignmentDoc = { id: newId('d'), title: init.title, filePath: init.filePath, format: init.format, sequences: init.sequences, dirty: init.dirty ?? false, settings };
    this._docs.push(doc);
    this.state.set(doc.id, { undo: [], redo: [], selection: emptySel() });
    this.emit('docs', doc.id);
    return doc;
  }

  getDoc(id: string): AlignmentDoc | undefined { return this._docs.find(d => d.id === id); }
  activeDoc(): AlignmentDoc | null { return this.activeDocId ? this.getDoc(this.activeDocId) ?? null : null; }

  setActive(id: string | null): void {
    if (this.activeDocId === id) return;
    this.activeDocId = id;
    this.emit('active', id ?? undefined);
  }

  removeDoc(id: string): void {
    this._docs = this._docs.filter(d => d.id !== id);
    this.state.delete(id);
    if (this.activeDocId === id) this.setActive(null);
    this.emit('docs', id);
  }

  applyEdit(docId: string, label: string, sequences: Sequence[], selection?: EditorSelection): void {
    const doc = this.getDoc(docId);
    const st = this.state.get(docId);
    if (!doc || !st) return;
    st.undo.push({ label, sequences: doc.sequences, selection: st.selection });
    const max = Number(this.prefs.undoLevels ?? 50);
    while (st.undo.length > max) st.undo.shift();
    st.redo = [];
    doc.sequences = sequences;
    doc.dirty = true;
    if (selection) st.selection = selection;
    this.emit('doc', docId);
    if (selection) this.emit('selection', docId);
  }

  undo(docId: string): boolean {
    const doc = this.getDoc(docId), st = this.state.get(docId);
    if (!doc || !st || !st.undo.length) return false;
    const s = st.undo.pop()!;
    st.redo.push({ label: s.label, sequences: doc.sequences, selection: st.selection });
    doc.sequences = s.sequences; st.selection = s.selection; doc.dirty = true;
    this.emit('doc', docId); this.emit('selection', docId);
    return true;
  }

  redo(docId: string): boolean {
    const doc = this.getDoc(docId), st = this.state.get(docId);
    if (!doc || !st || !st.redo.length) return false;
    const s = st.redo.pop()!;
    st.undo.push({ label: s.label, sequences: doc.sequences, selection: st.selection });
    doc.sequences = s.sequences; st.selection = s.selection; doc.dirty = true;
    this.emit('doc', docId); this.emit('selection', docId);
    return true;
  }

  canUndo(docId: string): string | null { const st = this.state.get(docId); return st?.undo.length ? st.undo[st.undo.length - 1]!.label : null; }
  canRedo(docId: string): string | null { const st = this.state.get(docId); return st?.redo.length ? st.redo[st.redo.length - 1]!.label : null; }

  markSaved(docId: string, filePath?: string, format?: FormatId): void {
    const doc = this.getDoc(docId);
    if (!doc) return;
    doc.dirty = false;
    if (filePath) { doc.filePath = filePath; doc.title = filePath.replace(/^.*[\\/]/, ''); }
    if (format) doc.format = format;
    this.emit('doc', docId); this.emit('docs', docId);
  }

  rename(docId: string, title: string): void {
    const doc = this.getDoc(docId);
    if (!doc) return;
    doc.title = title;
    this.emit('docs', docId);
  }

  updateSettings(docId: string, patch: Partial<EditorSettings>): void {
    const doc = this.getDoc(docId);
    if (!doc) return;
    doc.settings = { ...doc.settings, ...patch };
    this.emit('settings', docId);
  }

  getSelection(docId: string): EditorSelection { return this.state.get(docId)?.selection ?? emptySel(); }

  setSelection(docId: string, sel: EditorSelection): void {
    const st = this.state.get(docId);
    if (!st) return;
    st.selection = sel;
    this.emit('selection', docId);
  }

  setPrefs(patch: Partial<AppPrefs>): void {
    this.prefs = { ...this.prefs, ...patch };
    this.emit('prefs');
  }

  anyDirty(): boolean { return this._docs.some(d => d.dirty); }
}
