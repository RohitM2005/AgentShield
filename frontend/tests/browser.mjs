import { build } from 'esbuild';
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const browser = [
  process.env.AGENTSHIELD_TEST_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(path => path && existsSync(path));
if (!browser) throw Error('Set AGENTSHIELD_TEST_BROWSER to an installed Chromium browser executable.');
const assets = join(cwd, 'dist', 'assets');
const css = readdirSync(assets).find(file => file.endsWith('.css'));
if (!css) throw Error('Run the frontend build first.');

const parent = realpathSync(tmpdir());
const folder = mkdtempSync(join(parent, 'agentshield-browser-'));
try {
  const { outputFiles } = await build({
    absWorkingDir: cwd, entryPoints: ['tests/browser.fixture.tsx'],
    bundle: true, format: 'iife', jsx: 'automatic', write: false,
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  });
  const page = join(folder, 'index.html');
  writeFileSync(join(folder, 'fixture.js'), outputFiles[0].contents);
  writeFileSync(page, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${pathToFileURL(join(assets, css)).href}">
<div id="root"></div><output id="results">Running</output>
<script>window.fetch = (...args) => window.fixtureFetch(...args)</script><script src="fixture.js"></script>`);
  const run = spawnSync(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--disable-extensions', '--no-proxy-server',
    '--window-size=400,650', '--virtual-time-budget=8000', '--dump-dom',
    '--user-data-dir=' + join(folder, 'profile'), pathToFileURL(page).href,
  ], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const output = /<output id="results">([^<]+)<\/output>/.exec(run.stdout ?? '')?.[1];
  console.log(output ?? 'Browser fixture did not report a result.');
  process.exitCode = run.status === 0 && output?.startsWith('PASS ') ? 0 : 1;
} finally {
  if (dirname(realpathSync(folder)) === parent) rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
}
