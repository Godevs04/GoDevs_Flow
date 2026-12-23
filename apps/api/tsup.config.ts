import { defineConfig } from 'tsup';

// Production bundle. The shared workspace package ships TypeScript source, so it is bundled in;
// npm dependencies stay external and are installed in the runtime image.
export default defineConfig({
  entry: { server: 'src/server.ts', seed: 'src/scripts/seed.ts', 'purge-closed': 'src/scripts/purge-closed.ts', setup: 'src/scripts/setup.ts', 'mfa-reset': 'src/scripts/mfa-reset.ts' },
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  noExternal: [/^@godevsflow\//],
});
