import { build } from 'esbuild';
import { copyFile, mkdir, rm, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, 'dist');

// Only generated assets are removed; application and backend sources are retained.
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });

await build({
  absWorkingDir: root,
  entryPoints: ['app.js'],
  outfile: join(output, 'app.js'),
  bundle: true,
  minify: true,
  sourcemap: false,
  platform: 'browser',
  format: 'esm',
  target: ['es2022'],
  charset: 'utf8',
  legalComments: 'eof',
  treeShaking: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
});

// Explicit allowlist prevents private files or backend configuration being published.
for (const filename of ['index.html', 'app.css']) {
  await copyFile(join(root, filename), join(output, filename));
}

for (const filename of ['favicon.svg', 'icon.svg']) {
  try {
    await access(join(root, filename));
  } catch (error) {
    if (error.code === 'ENOENT') continue;
    throw error;
  }
  await copyFile(join(root, filename), join(output, filename));
}

await writeFile(join(output, '.nojekyll'), '');
