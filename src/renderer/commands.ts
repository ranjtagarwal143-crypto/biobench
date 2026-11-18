/**
 * Command registry and keyboard accelerators.
 */
import type { AppContext, CommandDef, CommandRegistry } from './contracts.ts';

export class Commands implements CommandRegistry {
  private map = new Map<string, CommandDef>();
  ctx: AppContext | null = null;
  onError: (e: unknown, def: CommandDef) => void = e => console.error(e);

  register(defs: CommandDef | CommandDef[]): void {
    for (const d of Array.isArray(defs) ? defs : [defs]) this.map.set(d.id, d);
  }
  get(id: string): CommandDef | undefined { return this.map.get(id); }
  all(): CommandDef[] { return [...this.map.values()]; }

  async run(id: string): Promise<void> {
    const d = this.map.get(id);
    if (!d || !this.ctx) return;
    if (d.enabled && !d.enabled(this.ctx)) return;
    try { await d.run(this.ctx); } catch (e) { this.onError(e, d); }
  }

  /** "Ctrl+Shift+S" style accelerator of a keyboard event. */
  static accelOf(e: KeyboardEvent): string {
    const parts: string[] = [];
    if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');
    let k = e.key;
    if (k.length === 1) k = k.toUpperCase();
    if (k === ' ') k = 'Space';
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return '';
    parts.push(k);
    return parts.join('+');
  }

  findByAccel(accel: string): CommandDef | undefined {
    for (const d of this.map.values()) if (d.accel && d.accel.toLowerCase() === accel.toLowerCase()) return d;
    return undefined;
  }
}
