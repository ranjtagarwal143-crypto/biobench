/**
 * Tree construction (NJ, UPGMA), Newick I/O, rooting, consensus and layout.
 */
import type { TreeNode } from '../types.ts';

/* ------------------------------- construction ------------------------------- */

/** Saitou & Nei (1987) neighbor joining. Returns an unrooted tree (root with 3 children when n >= 3). */
export function neighborJoining(d: number[][], names: string[]): TreeNode {
  const n = names.length;
  if (n === 0) return { children: [] };
  if (n === 1) return { children: [{ name: names[0], children: [], length: 0 }] };
  if (n === 2) {
    const h = (d[0]![1] ?? 0) / 2;
    return { children: [{ name: names[0], length: h, children: [] }, { name: names[1], length: h, children: [] }] };
  }
  const D: number[][] = d.map(r => r.slice());
  let nodes: TreeNode[] = names.map(nm => ({ name: nm, children: [] }));
  let active = [...Array(n).keys()];
  while (active.length > 3) {
    const m = active.length;
    const r = new Map<number, number>();
    for (const i of active) { let s = 0; for (const j of active) if (i !== j) s += D[i]![j]!; r.set(i, s); }
    let bi = -1, bj = -1, best = Infinity;
    for (let a = 0; a < m; a++) for (let b = a + 1; b < m; b++) {
      const i = active[a]!, j = active[b]!;
      const q = (m - 2) * D[i]![j]! - r.get(i)! - r.get(j)!;
      if (q < best - 1e-12) { best = q; bi = i; bj = j; }
    }
    const dij = D[bi]![bj]!;
    let li = dij / 2 + (r.get(bi)! - r.get(bj)!) / (2 * (m - 2));
    let lj = dij - li;
    li = Math.max(0, li); lj = Math.max(0, lj);
    nodes[bi]!.length = li; nodes[bj]!.length = lj;
    const u: TreeNode = { children: [nodes[bi]!, nodes[bj]!] };
    const k = D.length;
    D.push(new Array(k + 1).fill(0));
    for (let x = 0; x < k; x++) D[x]!.push(0);
    for (const x of active) {
      if (x === bi || x === bj) continue;
      const v = (D[bi]![x]! + D[bj]![x]! - dij) / 2;
      D[k]![x] = v; D[x]![k] = v;
    }
    nodes = [...nodes, u];
    active = active.filter(x => x !== bi && x !== bj);
    active.push(k);
  }
  const [a, b, c] = active as [number, number, number];
  const la = Math.max(0, (D[a]![b]! + D[a]![c]! - D[b]![c]!) / 2);
  const lb = Math.max(0, (D[a]![b]! + D[b]![c]! - D[a]![c]!) / 2);
  const lc = Math.max(0, (D[a]![c]! + D[b]![c]! - D[a]![b]!) / 2);
  nodes[a]!.length = la; nodes[b]!.length = lb; nodes[c]!.length = lc;
  return { children: [nodes[a]!, nodes[b]!, nodes[c]!] };
}

/** UPGMA (average linkage). Rooted ultrametric tree. */
export function upgma(d: number[][], names: string[]): TreeNode {
  const n = names.length;
  if (n === 0) return { children: [] };
  const D: number[][] = d.map(r => r.slice());
  const nodes: TreeNode[] = names.map(nm => ({ name: nm, children: [] }));
  const size: number[] = new Array(n).fill(1);
  const height: number[] = new Array(n).fill(0);
  let active = [...Array(n).keys()];
  if (n === 1) return { children: [{ ...nodes[0]!, length: 0 }] };
  while (active.length > 1) {
    let bi = -1, bj = -1, best = Infinity;
    for (let a = 0; a < active.length; a++) for (let b = a + 1; b < active.length; b++) {
      const v = D[active[a]!]![active[b]!]!;
      if (v < best - 1e-12) { best = v; bi = active[a]!; bj = active[b]!; }
    }
    const h = best / 2;
    nodes[bi]!.length = Math.max(0, h - height[bi]!);
    nodes[bj]!.length = Math.max(0, h - height[bj]!);
    const k = nodes.length;
    nodes.push({ children: [nodes[bi]!, nodes[bj]!] });
    size.push(size[bi]! + size[bj]!); height.push(h);
    D.push(new Array(k + 1).fill(0));
    for (let x = 0; x < k; x++) D[x]!.push(0);
    for (const x of active) {
      if (x === bi || x === bj) continue;
      const v = (D[bi]![x]! * size[bi]! + D[bj]![x]! * size[bj]!) / (size[bi]! + size[bj]!);
      D[k]![x] = v; D[x]![k] = v;
    }
    active = active.filter(x => x !== bi && x !== bj);
    active.push(k);
  }
  return nodes[active[0]!]!;
}

/* ------------------------------- traversal helpers ------------------------------- */

export function leaves(t: TreeNode): TreeNode[] {
  if (!t.children.length) return [t];
  return t.children.flatMap(leaves);
}

export function leafNames(t: TreeNode): string[] {
  return leaves(t).map(l => l.name ?? '');
}

export function cloneTree(t: TreeNode): TreeNode {
  return { ...t, children: t.children.map(cloneTree) };
}

export function countLeaves(t: TreeNode): number {
  return t.children.length ? t.children.reduce((s, c) => s + countLeaves(c), 0) : 1;
}

/* ------------------------------- Newick ------------------------------- */

export function parseNewick(s: string): TreeNode {
  const text = s.replace(/\[[^\]]*\]/g, '').trim();
  let i = 0;
  const ws = () => { while (i < text.length && /\s/.test(text[i]!)) i++; };
  const readLabel = (): string => {
    ws();
    if (text[i] === "'") {
      let v = ''; i++;
      while (i < text.length) {
        if (text[i] === "'" && text[i + 1] === "'") { v += "'"; i += 2; continue; }
        if (text[i] === "'") { i++; break; }
        v += text[i++];
      }
      return v;
    }
    let v = '';
    while (i < text.length && !/[(),:;\s]/.test(text[i]!)) v += text[i++];
    return v;
  };
  const node = (): TreeNode => {
    ws();
    const n: TreeNode = { children: [] };
    if (text[i] === '(') {
      i++;
      for (;;) {
        n.children.push(node());
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ')') { i++; break; }
        throw new Error(`Newick 语法错误（位置 ${i}）`);
      }
    }
    const label = readLabel();
    if (label) {
      if (n.children.length && /^[\d.eE+-]+$/.test(label)) n.support = parseFloat(label);
      else n.name = label;
    }
    ws();
    if (text[i] === ':') {
      i++; ws();
      const m = /^[-+]?[\d.]+(?:[eE][-+]?\d+)?/.exec(text.slice(i));
      if (!m) throw new Error(`Newick 分支长度错误（位置 ${i}）`);
      n.length = parseFloat(m[0]); i += m[0].length;
    }
    return n;
  };
  const t = node();
  ws();
  if (text[i] === ';') i++;
  return t;
}

function fmtNum(x: number): string {
  if (!Number.isFinite(x)) return '0';
  const s = x.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

function quoteName(n: string): string {
  return /[\s(),:;'[\]]/.test(n) ? `'${n.replace(/'/g, "''")}'` : n;
}

export function toNewick(t: TreeNode, opts: { lengths?: boolean; support?: boolean } = {}): string {
  const lengths = opts.lengths ?? true, support = opts.support ?? true;
  const rec = (n: TreeNode, root: boolean): string => {
    let s = '';
    if (n.children.length) s = '(' + n.children.map(c => rec(c, false)).join(',') + ')';
    if (n.name) s += quoteName(n.name);
    else if (support && n.support !== undefined && n.children.length && !root) s += fmtNum(Math.round(n.support * 100) / 100);
    if (lengths && n.length !== undefined && !root) s += ':' + fmtNum(n.length);
    return s;
  };
  return rec(t, true) + ';';
}

/* ------------------------------- rooting / ordering ------------------------------- */

interface UNode { id: number; name?: string; adj: Array<{ to: number; len: number; support?: number }> }

function toGraph(t: TreeNode): UNode[] {
  const g: UNode[] = [];
  const rec = (n: TreeNode, parent: number, len: number, support?: number): void => {
    const id = g.length;
    g.push({ id, name: n.children.length ? undefined : n.name, adj: [] });
    if (parent >= 0) { g[parent]!.adj.push({ to: id, len, support }); g[id]!.adj.push({ to: parent, len, support }); }
    for (const c of n.children) rec(c, id, c.length ?? 0, c.children.length ? c.support : undefined);
  };
  rec(t, -1, 0);
  return g;
}

function fromGraph(g: UNode[], root: number, parent = -1): TreeNode {
  const n: TreeNode = { children: [] };
  if (g[root]!.name !== undefined) n.name = g[root]!.name;
  for (const e of g[root]!.adj) {
    if (e.to === parent) continue;
    const c = fromGraph(g, e.to, root);
    c.length = e.len;
    if (e.support !== undefined && c.children.length) c.support = e.support;
    n.children.push(c);
  }
  // collapse degree-2 internal nodes (except the root)
  n.children = n.children.map(c => (c.children.length === 1 ? { ...c.children[0]!, length: (c.length ?? 0) + (c.children[0]!.length ?? 0) } : c));
  return n;
}

/** Root at the midpoint of the longest leaf-to-leaf path. */
export function midpointRoot(t: TreeNode): TreeNode {
  const g = toGraph(t);
  const leafIds = g.filter(n => n.adj.length <= 1).map(n => n.id);
  if (leafIds.length < 2) return cloneTree(t);
  const far = (src: number) => {
    const dist = new Map<number, number>([[src, 0]]);
    const prev = new Map<number, number>();
    const st = [src];
    while (st.length) {
      const u = st.pop()!;
      for (const e of g[u]!.adj) if (!dist.has(e.to)) { dist.set(e.to, dist.get(u)! + e.len); prev.set(e.to, u); st.push(e.to); }
    }
    let best = src, bd = -1;
    for (const id of leafIds) if (dist.get(id)! > bd) { bd = dist.get(id)!; best = id; }
    return { best, bd, prev, dist };
  };
  const a = far(leafIds[0]!).best;
  const { best: b, bd, prev, dist } = far(a);
  const half = bd / 2;
  // walk back from b toward a until passing the midpoint
  let v = b;
  while (prev.has(v) && dist.get(prev.get(v)!)! >= half) v = prev.get(v)!;
  const u = prev.get(v);
  if (u === undefined) return fromGraph(g, v);
  const e = g[u]!.adj.find(x => x.to === v)!;
  const du = dist.get(u)!;
  const x = half - du; // distance from u toward v
  // insert new root node on edge u-v
  const r = g.length;
  g.push({ id: r, adj: [] });
  g[u]!.adj = g[u]!.adj.filter(y => y.to !== v);
  g[v]!.adj = g[v]!.adj.filter(y => y.to !== u);
  g[u]!.adj.push({ to: r, len: x, support: e.support }); g[r]!.adj.push({ to: u, len: x, support: e.support });
  g[v]!.adj.push({ to: r, len: e.len - x, support: e.support }); g[r]!.adj.push({ to: v, len: e.len - x, support: e.support });
  return fromGraph(g, r);
}

/** Root on the branch leading to the named leaf (outgroup). */
export function rootWithOutgroup(t: TreeNode, outgroup: string): TreeNode {
  const g = toGraph(t);
  const leaf = g.find(n => n.name === outgroup);
  if (!leaf || !leaf.adj.length) return cloneTree(t);
  const e = leaf.adj[0]!;
  const u = e.to, v = leaf.id;
  const r = g.length;
  g.push({ id: r, adj: [] });
  g[u]!.adj = g[u]!.adj.filter(y => y.to !== v);
  g[v]!.adj = [];
  g[u]!.adj.push({ to: r, len: e.len / 2, support: e.support }); g[r]!.adj.push({ to: u, len: e.len / 2, support: e.support });
  g[v]!.adj.push({ to: r, len: e.len / 2 }); g[r]!.adj.push({ to: v, len: e.len / 2 });
  return fromGraph(g, r);
}

/** Sort children so larger clades come last (ascending ladder). */
export function ladderize(t: TreeNode, ascending = true): TreeNode {
  const rec = (n: TreeNode): TreeNode => {
    const ch = n.children.map(rec);
    ch.sort((a, b) => (countLeaves(a) - countLeaves(b)) * (ascending ? 1 : -1));
    return { ...n, children: ch };
  };
  return rec(t);
}

/* ------------------------------- splits & consensus ------------------------------- */

/** Bipartitions of a tree as canonical keys (sorted leaf indices of the side without taxon 0). */
export function treeSplits(t: TreeNode, index: Map<string, number>): Map<string, TreeNode> {
  const out = new Map<string, TreeNode>();
  const n = index.size;
  const rec = (node: TreeNode): number[] => {
    if (!node.children.length) return [index.get(node.name ?? '') ?? -1];
    const set = node.children.flatMap(rec);
    if (node !== t && set.length > 1 && set.length < n - 1) out.set(splitKey(set, n), node);
    return set;
  };
  rec(t);
  return out;
}

export function splitKey(set: number[], n: number): string {
  const s = new Set(set);
  const side = s.has(0) ? [...Array(n).keys()].filter(i => !s.has(i)) : [...s];
  return side.sort((a, b) => a - b).join(',');
}

/** Majority-rule consensus; support values are percentages of input trees. */
export function majorityConsensus(trees: TreeNode[], threshold = 0.5): TreeNode {
  if (!trees.length) return { children: [] };
  const names = leafNames(trees[0]!);
  const index = new Map(names.map((nm, i) => [nm, i]));
  const n = names.length;
  const freq = new Map<string, number>();
  for (const t of trees) for (const k of treeSplits(t, index).keys()) freq.set(k, (freq.get(k) ?? 0) + 1);
  const chosen = [...freq.entries()].filter(([, c]) => c / trees.length > threshold).map(([k, c]) => ({ set: k.split(',').map(Number), support: (100 * c) / trees.length }));
  chosen.sort((a, b) => b.set.length - a.set.length);
  // build: start with star tree, refine with each split (larger first)
  interface CNode { members: Set<number>; children: CNode[]; leaf?: number; support?: number }
  const root: CNode = { members: new Set([...Array(n).keys()]), children: [...Array(n).keys()].map(i => ({ members: new Set([i]), children: [], leaf: i })) };
  for (const sp of chosen) {
    const ms = new Set(sp.set);
    // find the deepest node containing all members
    let node = root;
    for (;;) {
      const next = node.children.find(c => c.leaf === undefined && sp.set.every(x => c.members.has(x)));
      if (!next) break;
      node = next;
    }
    const inside = node.children.filter(c => [...c.members].every(x => ms.has(x)));
    if (inside.length < 2) continue;
    const cn: CNode = { members: ms, children: inside, support: sp.support };
    node.children = node.children.filter(c => !inside.includes(c));
    node.children.push(cn);
  }
  const conv = (c: CNode): TreeNode => c.leaf !== undefined ? { name: names[c.leaf], children: [] } : { support: c.support, children: c.children.map(conv) };
  return conv(root);
}

/* ------------------------------- layout ------------------------------- */

export interface TreeLayout {
  nodes: Array<{ x: number; y: number; name?: string; support?: number; leaf: boolean; parent: number; length?: number; angle?: number; r?: number }>;
  width: number;
  height: number;
}

export function layoutTree(t: TreeNode, style: 'rectangular' | 'slanted' | 'radial' | 'circular', opts: { useLengths?: boolean } = {}): TreeLayout {
  const useLen = opts.useLengths ?? true;
  const nodes: TreeLayout['nodes'] = [];
  const nLeaves = countLeaves(t);
  let leafIdx = 0;
  // depth (x) and leaf order (y)
  const rec = (n: TreeNode, parent: number, x: number): number => {
    const id = nodes.length;
    const bl = parent < 0 ? 0 : useLen ? Math.max(0, n.length ?? 0) : 1;
    nodes.push({ x: x + bl, y: 0, name: n.name, support: n.support, leaf: !n.children.length, parent, length: n.length });
    if (!n.children.length) { nodes[id]!.y = leafIdx++; return id; }
    const kids = n.children.map(c => rec(c, id, x + bl));
    const ys = kids.map(k => nodes[k]!.y);
    nodes[id]!.y = style === 'slanted' ? (Math.min(...ys) + Math.max(...ys)) / 2 : (ys[0]! + ys[ys.length - 1]!) / 2;
    return id;
  };
  rec(t, -1, 0);
  if (!useLen) {
    // align leaves at the maximum depth (cladogram)
    const maxX = Math.max(...nodes.map(n => n.x));
    for (const n of nodes) if (n.leaf) n.x = maxX;
  }
  const width = Math.max(1e-9, ...nodes.map(n => n.x));
  if (style === 'rectangular' || style === 'slanted') return { nodes, width, height: Math.max(1, nLeaves - 1) };
  if (style === 'circular') {
    for (const n of nodes) {
      const a = (2 * Math.PI * n.y) / Math.max(1, nLeaves);
      n.angle = a; n.r = n.x;
      n.x = n.r * Math.cos(a); n.y = n.r * Math.sin(a);
    }
    return { nodes, width: 2 * width, height: 2 * width };
  }
  // radial: equal-angle algorithm
  const out: TreeLayout['nodes'] = [];
  const rad = (n: TreeNode, parent: number, px: number, py: number, a0: number, a1: number): void => {
    const id = out.length;
    const bl = parent < 0 ? 0 : useLen ? Math.max(0, n.length ?? 0) : 1;
    const mid = (a0 + a1) / 2;
    const x = px + bl * Math.cos(mid), y = py + bl * Math.sin(mid);
    out.push({ x, y, name: n.name, support: n.support, leaf: !n.children.length, parent, length: n.length, angle: mid });
    let a = a0;
    for (const c of n.children) {
      const w = ((a1 - a0) * countLeaves(c)) / countLeaves(n);
      rad(c, id, x, y, a, a + w);
      a += w;
    }
  };
  rad(t, -1, 0, 0, 0, 2 * Math.PI);
  const xs = out.map(n => n.x), ys = out.map(n => n.y);
  return { nodes: out, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}
