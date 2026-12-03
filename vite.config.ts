import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const mini = mode === 'wechat' || mode === 'douyin';
  return {
    base: './',
    resolve: {
      alias: {
        '@': path.resolve(root, 'src'),
      },
    },
    build: {
      outDir: mini ? `dist/${mode}-web` : 'dist/web',
      assetsDir: 'assets',
      sourcemap: true,
      target: 'es2018',
      // Mini-games: single IIFE from main.ts (no HTML / ESM).
      ...(mini
        ? {
            cssCodeSplit: false,
            rollupOptions: {
              input: path.resolve(root, 'src/main.ts'),
              output: {
                format: 'iife',
                name: 'ScrewGame',
                inlineDynamicImports: true,
                entryFileNames: 'game-bundle.js',
                assetFileNames: 'assets/[name][extname]',
              },
            },
          }
        : {}),
    },
    server: {
      port: 5173,
      open: true,
    },
  };
});
