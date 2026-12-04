/**
 * Watch src → vite build → pack into dist/wechat or dist/douyin.
 * Keep 微信/抖音开发者工具 pointed at that folder; most changes hot-reload.
 *
 *   node scripts/dev-minigame.mjs douyin
 *   node scripts/dev-minigame.mjs wechat
 *   node scripts/dev-minigame.mjs both
 */
import { build } from 'vite';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const arg = (process.argv[2] || 'douyin').toLowerCase();
const targets =
  arg === 'both' || arg === 'all'
    ? ['wechat', 'douyin']
    : arg === 'wechat'
      ? ['wechat']
      : ['douyin'];

function pack(target) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [path.join(cwd, 'scripts/pack-minigame.mjs'), target, '--soft'],
      { cwd, stdio: 'inherit' },
    );
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`pack ${target} exited ${code}`));
    });
  });
}

async function watchTarget(target) {
  let packing = false;
  let pending = false;

  const runPack = async () => {
    if (packing) {
      pending = true;
      return;
    }
    packing = true;
    try {
      await pack(target);
      console.log(`[dev:${target}] synced → dist/${target}`);
    } catch (err) {
      console.error(`[dev:${target}] pack failed`, err);
    } finally {
      packing = false;
      if (pending) {
        pending = false;
        void runPack();
      }
    }
  };

  console.log(`[dev:${target}] watching… import dist/${target} in DevTools`);
  await build({
    configFile: path.join(cwd, 'vite.config.ts'),
    root: cwd,
    mode: target,
    build: {
      watch: {
        exclude: ['**/node_modules/**', '**/dist/**'],
      },
    },
    plugins: [
      {
        name: 'pack-after-build',
        closeBundle() {
          void runPack();
        },
      },
    ],
  });
}

await Promise.all(targets.map((t) => watchTarget(t)));
