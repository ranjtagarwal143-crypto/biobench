/**
 * NCBI web services (BLAST URL API, Entrez E-utilities) and local BLAST+ helpers.
 * Network access goes through an injected HttpFn so the code stays testable and runs in any host.
 */

export type HttpFn = (req: { url: string; method?: 'GET' | 'POST'; headers?: Record<string, string>; body?: string; timeoutMs?: number }) => Promise<{ status: number; headers: Record<string, string>; body: string }>;

export interface BlastHsp {
  score: number; bits: number; evalue: number; identity: number; positives: number; gaps: number; alignLength: number;
  qStart: number; qEnd: number; sStart: number; sEnd: number; qSeq: string; sSeq: string; midline: string;
}
export interface BlastHit { accession: string; title: string; length: number; hsps: BlastHsp[] }
export interface BlastResult { program: string; database: string; query: string; queryLength: number; hits: BlastHit[]; rid?: string }

export const BLAST_URL = 'https://blast.ncbi.nlm.nih.gov/Blast.cgi';
export const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const TOOL = 'BioBench';

export type BlastProgram = 'blastn' | 'blastp' | 'blastx' | 'tblastn' | 'tblastx';

export const BLAST_DATABASES: Record<'nucleotide' | 'protein', Array<{ id: string; label: string }>> = {
  nucleotide: [
    { id: 'core_nt', label: 'core_nt (核心核酸库)' }, { id: 'nt', label: 'nt (全部核酸)' }, { id: 'refseq_rna', label: 'RefSeq RNA' },
    { id: 'refseq_genomic', label: 'RefSeq 基因组' }, { id: '16S_ribosomal_RNA', label: '16S rRNA' }, { id: 'ITS_RefSeq_Fungi', label: 'ITS (真菌)' },
  ],
  protein: [
    { id: 'nr', label: 'nr (非冗余蛋白)' }, { id: 'refseq_protein', label: 'RefSeq 蛋白' }, { id: 'swissprot', label: 'UniProtKB/Swiss-Prot' }, { id: 'pdb', label: 'PDB 蛋白' },
  ],
};

function form(params: Record<string, string | number | undefined>): string {
  return Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
}

export async function submitBlast(http: HttpFn, q: { program: BlastProgram; database: string; sequence: string; expect?: number; hitlist?: number; megablast?: boolean; filter?: boolean }): Promise<{ rid: string; rtoe: number }> {
  const body = form({
    CMD: 'Put', PROGRAM: q.program, DATABASE: q.database, QUERY: q.sequence, EXPECT: q.expect ?? 10,
    HITLIST_SIZE: q.hitlist ?? 50, MEGABLAST: q.program === 'blastn' && q.megablast ? 'on' : undefined,
    FILTER: q.filter === false ? 'F' : 'L', FORMAT_TYPE: 'XML', TOOL,
  });
  const res = await http({ url: BLAST_URL, method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeoutMs: 60000 });
  if (res.status !== 200) throw new Error(`BLAST 提交失败: HTTP ${res.status}`);
  const rid = /RID = (\S+)/.exec(res.body)?.[1];
  const rtoe = parseInt(/RTOE = (\d+)/.exec(res.body)?.[1] ?? '10', 10);
  if (!rid) {
    const msg = /<p class="error">([\s\S]*?)<\/p>/i.exec(res.body)?.[1]?.replace(/<[^>]+>/g, '').trim();
    throw new Error(`BLAST 提交失败: ${msg ?? '没有返回 RID'}`);
  }
  return { rid, rtoe };
}

export async function pollBlast(http: HttpFn, rid: string, opts: { intervalMs?: number; timeoutMs?: number; signal?: AbortSignal; onStatus?: (s: string) => void; sleep?: (ms: number) => Promise<void> } = {}): Promise<BlastResult> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const interval = Math.max(opts.intervalMs ?? 15000, 1000);
  const deadline = Date.now() + (opts.timeoutMs ?? 15 * 60 * 1000);
  for (;;) {
    if (opts.signal?.aborted) throw new Error('已取消');
    const res = await http({ url: `${BLAST_URL}?${form({ CMD: 'Get', FORMAT_OBJECT: 'SearchInfo', RID: rid, TOOL })}`, timeoutMs: 60000 });
    const status = /Status=(\w+)/.exec(res.body)?.[1] ?? 'UNKNOWN';
    opts.onStatus?.(status);
    if (status === 'READY') {
      if (/ThereAreHits=no/.test(res.body)) return { program: '', database: '', query: '', queryLength: 0, hits: [], rid };
      const xml = await http({ url: `${BLAST_URL}?${form({ CMD: 'Get', FORMAT_TYPE: 'XML', RID: rid, TOOL })}`, timeoutMs: 120000 });
      const r = parseBlastXml(xml.body);
      r.rid = rid;
      return r;
    }
    if (status === 'FAILED') throw new Error('BLAST 搜索失败');
    if (status === 'UNKNOWN') throw new Error('BLAST RID 已过期或无效');
    if (Date.now() > deadline) throw new Error('BLAST 等待超时');
    await sleep(interval);
  }
}

function tag(xml: string, name: string): string {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? decodeXml(m[1]!.trim()) : '';
}
function tags(xml: string, name: string): string[] {
  const re = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'g');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(m[1]!);
  return out;
}
function decodeXml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
const num = (s: string) => (s ? parseFloat(s) : 0);

export function parseBlastXml(xml: string): BlastResult {
  const iteration = tags(xml, 'Iteration')[0] ?? xml;
  const hits: BlastHit[] = tags(iteration, 'Hit').map(h => ({
    accession: tag(h, 'Hit_accession') || tag(h, 'Hit_id'),
    title: tag(h, 'Hit_def'),
    length: num(tag(h, 'Hit_len')),
    hsps: tags(h, 'Hsp').map(p => ({
      score: num(tag(p, 'Hsp_score')), bits: num(tag(p, 'Hsp_bit-score')), evalue: num(tag(p, 'Hsp_evalue')),
      identity: num(tag(p, 'Hsp_identity')), positives: num(tag(p, 'Hsp_positive')), gaps: num(tag(p, 'Hsp_gaps')),
      alignLength: num(tag(p, 'Hsp_align-len')), qStart: num(tag(p, 'Hsp_query-from')), qEnd: num(tag(p, 'Hsp_query-to')),
      sStart: num(tag(p, 'Hsp_hit-from')), sEnd: num(tag(p, 'Hsp_hit-to')), qSeq: tag(p, 'Hsp_qseq'), sSeq: tag(p, 'Hsp_hseq'), midline: tag(p, 'Hsp_midline'),
    })),
  }));
  return {
    program: tag(xml, 'BlastOutput_program'), database: tag(xml, 'BlastOutput_db'),
    query: tag(xml, 'BlastOutput_query-def') || tag(iteration, 'Iteration_query-def'),
    queryLength: num(tag(xml, 'BlastOutput_query-len')), hits,
  };
}

/** Tabular BLAST output (-outfmt 6 / 7, default 12 columns). */
export function parseBlastTabular(text: string): BlastResult {
  const byAcc = new Map<string, BlastHit>();
  let query = '';
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const f = line.split('\t');
    if (f.length < 12) continue;
    const [q, s, pid, len, mism, gapo, qs, qe, ss, se, ev, bits] = f as [string, string, string, string, string, string, string, string, string, string, string, string];
    query = query || q;
    if (!byAcc.has(s)) byAcc.set(s, { accession: s, title: f[12] ?? s, length: 0, hsps: [] });
    const L = parseInt(len, 10);
    byAcc.get(s)!.hsps.push({
      score: 0, bits: parseFloat(bits), evalue: parseFloat(ev), identity: Math.round((parseFloat(pid) * L) / 100), positives: 0, gaps: parseInt(gapo, 10),
      alignLength: L, qStart: +qs, qEnd: +qe, sStart: +ss, sEnd: +se, qSeq: '', sSeq: '', midline: '',
    });
    void mism;
  }
  return { program: '', database: '', query, queryLength: 0, hits: [...byAcc.values()] };
}

export function blastReport(r: BlastResult): string {
  const out: string[] = [`程序: ${r.program}   数据库: ${r.database}`, `查询: ${r.query} (${r.queryLength})`, r.rid ? `RID: ${r.rid}` : '', '', `命中数: ${r.hits.length}`, ''];
  out.push('序号  登录号               得分(bits)   E 值        一致性      描述');
  r.hits.forEach((h, i) => {
    const p = h.hsps[0];
    if (!p) return;
    out.push(`${String(i + 1).padStart(4)}  ${h.accession.padEnd(20)} ${p.bits.toFixed(1).padStart(9)}   ${p.evalue.toExponential(1).padStart(9)}   ${`${p.identity}/${p.alignLength}`.padStart(10)}  ${h.title.slice(0, 80)}`);
  });
  out.push('', '======== 比对详情 ========', '');
  for (const h of r.hits) {
    out.push(`> ${h.accession} ${h.title}`, `  长度 = ${h.length}`, '');
    for (const p of h.hsps) {
      out.push(` 得分 = ${p.bits.toFixed(1)} bits (${p.score}), E 值 = ${p.evalue.toExponential(2)}`,
        ` 一致性 = ${p.identity}/${p.alignLength} (${((100 * p.identity) / Math.max(1, p.alignLength)).toFixed(0)}%), 相似 = ${p.positives}/${p.alignLength}, 空位 = ${p.gaps}/${p.alignLength}`, '');
      const W = 60;
      let qp = p.qStart, sp = p.sStart;
      const qDir = p.qEnd >= p.qStart ? 1 : -1, sDir = p.sEnd >= p.sStart ? 1 : -1;
      for (let i = 0; i < p.qSeq.length; i += W) {
        const qs = p.qSeq.slice(i, i + W), ss = p.sSeq.slice(i, i + W), ms = p.midline.slice(i, i + W);
        const qn = qs.replace(/-/g, '').length, sn = ss.replace(/-/g, '').length;
        out.push(`Query  ${String(qp).padEnd(8)} ${qs}  ${qp + qDir * (qn - 1)}`);
        out.push(`                ${ms}`);
        out.push(`Sbjct  ${String(sp).padEnd(8)} ${ss}  ${sp + sDir * (sn - 1)}`, '');
        qp += qDir * qn; sp += sDir * sn;
      }
    }
  }
  return out.join('\n');
}

export async function entrezFetch(http: HttpFn, ids: string[], db: 'nuccore' | 'protein', format: 'fasta' | 'gb'): Promise<string> {
  const url = `${EUTILS}/efetch.fcgi?${form({ db, id: ids.join(','), rettype: format === 'gb' ? (db === 'protein' ? 'gp' : 'gbwithparts') : 'fasta', retmode: 'text', tool: TOOL })}`;
  const res = await http({ url, timeoutMs: 120000 });
  if (res.status !== 200) throw new Error(`Entrez 下载失败: HTTP ${res.status} ${res.body.slice(0, 200)}`);
  if (/<ERROR>|Error:/i.test(res.body.slice(0, 300)) && !/^(>|LOCUS)/.test(res.body.trim())) throw new Error(`Entrez: ${res.body.slice(0, 300)}`);
  return res.body;
}

export async function entrezSearch(http: HttpFn, db: 'nuccore' | 'protein', term: string, retmax = 20): Promise<string[]> {
  const url = `${EUTILS}/esearch.fcgi?${form({ db, term, retmax, retmode: 'json', tool: TOOL })}`;
  const res = await http({ url, timeoutMs: 60000 });
  if (res.status !== 200) throw new Error(`Entrez 检索失败: HTTP ${res.status}`);
  const j = JSON.parse(res.body) as { esearchresult?: { idlist?: string[] } };
  return j.esearchresult?.idlist ?? [];
}

export async function entrezSummary(http: HttpFn, db: 'nuccore' | 'protein', ids: string[]): Promise<Array<{ id: string; accession: string; title: string; length: number }>> {
  if (!ids.length) return [];
  const url = `${EUTILS}/esummary.fcgi?${form({ db, id: ids.join(','), retmode: 'json', tool: TOOL })}`;
  const res = await http({ url, timeoutMs: 60000 });
  const j = JSON.parse(res.body) as { result?: Record<string, { uid?: string; accessionversion?: string; title?: string; slen?: number }> };
  const r = j.result ?? {};
  return ids.map(id => ({ id, accession: r[id]?.accessionversion ?? id, title: r[id]?.title ?? '', length: r[id]?.slen ?? 0 }));
}

/** Command-line arguments for local BLAST+ programs. */
export function localBlastArgs(p: { program: BlastProgram | 'makeblastdb'; query?: string; db: string; out?: string; evalue?: number; maxTargets?: number; dbtype?: 'nucl' | 'prot'; threads?: number }): string[] {
  if (p.program === 'makeblastdb') return ['-in', p.db, '-dbtype', p.dbtype ?? 'nucl', '-parse_seqids'];
  const args = ['-query', p.query ?? '-', '-db', p.db, '-outfmt', '5', '-evalue', String(p.evalue ?? 10), '-max_target_seqs', String(p.maxTargets ?? 50)];
  if (p.out) args.push('-out', p.out);
  if (p.threads) args.push('-num_threads', String(p.threads));
  return args;
}
