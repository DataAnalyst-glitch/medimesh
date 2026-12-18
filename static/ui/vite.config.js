import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

// MOCK=1 builds a local preview that swaps @forge/bridge for an in-memory mock (outDir preview/).
const mock = process.env.MOCK === '1';
export default defineConfig({
  plugins: [react()],
  base: './',
  resolve: mock ? { alias: { '@forge/bridge': resolve(__dirname, 'src/mock-bridge.js') } } : {},
  build: { outDir: mock ? 'preview' : 'build', emptyOutDir: true }
});
