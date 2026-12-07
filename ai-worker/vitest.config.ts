import { defineConfig } from 'vitest/config';

// Own config: without it vitest walks up to the app's config and its setup file.
export default defineConfig({ test: { include: ['src/**/*.test.ts'], environment: 'node' } });
