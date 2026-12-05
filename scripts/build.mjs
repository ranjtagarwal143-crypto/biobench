// Bundles main, preload, renderer and worker with esbuild into dist/.
import * as esbuild from 'esbuild';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';

const watch = process.argv.includes('--watch');
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/renderer', { recursive: true });

const common = { bundle: true, sourcemap: true, logLevel: 'info', target: 'es2023', legalComments: 'none' };
const builds = [
  { ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.cjs', platform: 'node', format: 'cjs', external: ['electron'] },
  { ...common, entryPoints: ['src/preload/preload.ts'], outfile: 'dist/preload.cjs', platform: 'node', format: 'cjs', external: ['electron'] },
  {
    ...common,
    entryPoints: { app: 'src/renderer/app.ts', worker: 'src/renderer/worker.ts' },
    outdir: 'dist/renderer',
    platform: 'browser',
    format: 'iife',
    loader: { '.css': 'css', '.svg': 'text' },
  },
];

if (watch) {
  for (const b of builds) (await esbuild.context(b)).watch();
} else {
  await Promise.all(builds.map(b => esbuild.build(b)));
}
cpSync('src/renderer/index.html', 'dist/renderer/index.html');
if (existsSync('assets')) cpSync('assets', 'dist/assets', { recursive: true });
console.log(watch ? 'watching…' : 'build complete');
