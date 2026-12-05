/**
 * Circular (or linear) plasmid map layout: feature arcs on non-overlapping tracks, cut-site labels and ticks.
 */
import type { Feature } from '../types.ts';
import type { CutSite } from '../analysis/restriction.ts';
import { featureLabel } from '../io/features.ts';

export interface PlasmidInput { name: string; length: number; features: Feature[]; sites: CutSite[]; circular: boolean }
export interface PlasmidLayout {
  arcs: Array<{ start: number; end: number; strand: number; label: string; track: number; color: string; kind: string }>;
  labels: Array<{ angle: number; text: string; track: number; position: number }>;
  ticks: number[];
  length: number;
  name: string;
  circular: boolean;
}

const COLORS: Record<string, string> = {
  CDS: '#3b82f6', gene: '#10b981', promoter: '#f59e0b', terminator: '#ef4444', rep_origin: '#8b5cf6',
  misc_feature: '#64748b', primer_bind: '#ec4899', protein_bind: '#14b8a6', RBS: '#f97316', regulatory: '#f59e0b',
  mRNA: '#06b6d4', rRNA: '#a855f7', tRNA: '#d946ef', exon: '#22c55e', intron: '#94a3b8', polyA_signal: '#e11d48',
};

export function featureColor(key: string): string {
  return COLORS[key] ?? '#64748b';
}

function niceStep(len: number): number {
  const raw = len / 10;
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * p) return m * p;
  return 10 * p;
}

export function layoutPlasmid(input: PlasmidInput): PlasmidLayout {
  const L = Math.max(1, input.length);
  const feats = input.features.filter(f => f.key !== 'source').slice().sort((a, b) => a.location.start - b.location.start || (b.location.end - b.location.start) - (a.location.end - a.location.start));
  const trackEnds: number[] = [];
  const arcs: PlasmidLayout['arcs'] = [];
  for (const f of feats) {
    const s = f.location.start, e = f.location.end;
    let t = trackEnds.findIndex(end => end <= s);
    if (t < 0) { t = trackEnds.length; trackEnds.push(0); }
    trackEnds[t] = e + Math.ceil(L * 0.01);
    arcs.push({ start: s, end: e, strand: f.location.strand, label: featureLabel(f), track: t, color: featureColor(f.key), kind: f.key });
  }
  // cut-site labels: spread labels whose angles collide
  const sorted = input.sites.slice().sort((a, b) => a.position - b.position);
  const labels: PlasmidLayout['labels'] = [];
  const minGap = 360 / 60;
  let lastAngle = -Infinity, track = 0;
  for (const s of sorted) {
    const angle = (360 * s.position) / L;
    if (angle - lastAngle < minGap) track++; else track = 0;
    lastAngle = angle;
    labels.push({ angle, text: `${s.enzyme} (${s.position + 1})`, track, position: s.position });
  }
  const step = niceStep(L);
  const ticks: number[] = [];
  for (let x = 0; x < L; x += step) ticks.push(x);
  return { arcs, labels, ticks, length: L, name: input.name, circular: input.circular };
}
