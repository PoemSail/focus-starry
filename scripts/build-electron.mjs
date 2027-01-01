import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const sharedOptions = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: false,
  external: ['electron'],
  alias: {
    '@shared': path.resolve(root, 'shared'),
  },
};

await Promise.all([
  build({
    ...sharedOptions,
    entryPoints: [path.resolve(root, 'electron/main.ts')],
    outfile: path.resolve(root, 'dist-electron/main.cjs'),
  }),
  build({
    ...sharedOptions,
    entryPoints: [path.resolve(root, 'electron/preload.ts')],
    outfile: path.resolve(root, 'dist-electron/preload.cjs'),
  }),
]);

console.log('[build-electron] Built dist-electron/main.cjs & preload.cjs');
