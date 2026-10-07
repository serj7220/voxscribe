import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/server.ts'],
  format: 'esm',
  platform: 'node',
  target: 'node24',
  deps: {
    // `@voxscribe/shared` is an internal package that ships TypeScript source, so it has to be
    // compiled into the bundle. Other dependencies stay external and are installed at runtime.
    alwaysBundle: ['@voxscribe/shared'],
  },
});
