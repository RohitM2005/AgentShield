import { build } from 'esbuild';
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('..', import.meta.url));
// Place the bundle under the existing dependency directory so Node resolves the same packages.
const folder = mkdtempSync(join(cwd, 'node_modules', 'phase06-'));
const output = join(folder, 'security.test.mjs');
try {
  const bundle = await build({
    absWorkingDir: cwd, entryPoints: ['tests/security.test.ts'], bundle: true,
    platform: 'node', format: 'esm', packages: 'external', write: false,
  });
  writeFileSync(output, bundle.outputFiles[0].contents);
  const result = spawnSync(process.execPath, ['--test', output], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} finally {
  try { unlinkSync(output); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  rmdirSync(folder);
}
