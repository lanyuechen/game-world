import fs from 'node:fs';
import path from 'node:path';

const target = process.argv[2] === 'douyin' ? 'douyin' : 'wechat';
/** Soft pack: overwrite in place (watch / DevTools friendly — no full wipe). */
const soft = process.argv.includes('--soft');
const root = process.cwd();
const webDir = path.join(root, `dist/${target}-web`);
const outDir = path.join(root, `dist/${target}`);

if (!fs.existsSync(webDir)) {
  console.error(`Missing ${webDir}, run vite build first`);
  process.exit(1);
}

// Preserve real Douyin appid across re-packs (outDir may be wiped below).
let preservedDouyinAppId = null;
if (target === 'douyin') {
  const prevCfg = path.join(outDir, 'project.config.json');
  if (fs.existsSync(prevCfg)) {
    try {
      const prev = JSON.parse(fs.readFileSync(prevCfg, 'utf8'));
      if (prev.appid && !String(prev.appid).includes('REPLACE')) {
        preservedDouyinAppId = prev.appid;
      }
    } catch {
      /* ignore */
    }
  }
}

if (!soft) {
  fs.rmSync(outDir, { recursive: true, force: true });
}
fs.mkdirSync(outDir, { recursive: true });

// Ensure bundled font path works in mini-game package root.
const fontsSrc = path.join(root, 'public/fonts');
if (fs.existsSync(fontsSrc)) {
  fs.cpSync(fontsSrc, path.join(outDir, 'fonts'), { recursive: true });
}

// Keep a stable BGM path for InnerAudioContext (single copy — package ≤4MB).
const bgmSrc = path.join(root, 'assets/audio/bgm.mp3');
if (fs.existsSync(bgmSrc)) {
  fs.mkdirSync(path.join(outDir, 'assets'), { recursive: true });
  fs.cpSync(bgmSrc, path.join(outDir, 'assets/bgm.mp3'));
}

// Share cover for wx/tt.shareAppMessage imageUrl (local package path only).
const shareCoverSrc = path.join(root, 'assets/share-cover.png');
if (fs.existsSync(shareCoverSrc)) {
  fs.mkdirSync(path.join(outDir, 'assets'), { recursive: true });
  fs.cpSync(shareCoverSrc, path.join(outDir, 'assets/share-cover.png'));
}

// Copy built assets (skip source maps — DevTools module graph gets confused by them).
for (const name of fs.readdirSync(webDir)) {
  if (name.endsWith('.map')) continue;
  fs.cpSync(path.join(webDir, name), path.join(outDir, name), { recursive: true });
}

// Prefer IIFE mini-game bundle; fall back to hashed vite asset from index.html.
const iifeBundle = 'game-bundle.js';
const indexHtml = fs.existsSync(path.join(webDir, 'index.html'))
  ? fs.readFileSync(path.join(webDir, 'index.html'), 'utf8')
  : '';
const scriptMatch = indexHtml.match(/src="([^"]+\.js)"/);
const cssMatch = indexHtml.match(/href="([^"]+\.css)"/);
const bundleFile = fs.existsSync(path.join(webDir, iifeBundle))
  ? iifeBundle
  : (scriptMatch?.[1]?.replace(/^\.\//, '') ?? 'assets/index.js');
const cssHref = cssMatch?.[1];

const adapterSrc = `/** Minimal runtime shims for Canvas2D mini-games (WeChat / Douyin). */
(function () {
  var g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this);
  if (typeof g.window === 'undefined') g.window = g;
  if (typeof g.global === 'undefined') g.global = g;

  var api = g.tt || g.wx || null;
  if (api && typeof api.getSystemInfoSync === 'function') {
    try {
      var info = api.getSystemInfoSync();
      g.devicePixelRatio = info.pixelRatio || 2;
      g.innerWidth = info.windowWidth || info.screenWidth || 375;
      g.innerHeight = info.windowHeight || info.screenHeight || 667;
    } catch (e) {}
  }

  if (typeof g.document === 'undefined') {
    g.document = {
      getElementById: function () { return null; },
      createElement: function () { return null; },
      body: null,
      fonts: null,
    };
  }

  // Douyin 侧边栏复访：必须在 game-bundle 之前同步监听 onShow，否则侧边栏热启动收不到参数。
  if (g.tt && typeof g.tt.onShow === 'function' && !g.__sidebarShowInstalled) {
    g.__sidebarShowInstalled = true;
    g.__ttLastShow = g.__ttLastShow || null;
    g.__ttShowListeners = g.__ttShowListeners || [];
    try {
      if (typeof g.tt.getEnterOptionsSync === 'function') {
        g.__ttLastShow = g.tt.getEnterOptionsSync();
      } else if (typeof g.tt.getLaunchOptionsSync === 'function') {
        g.__ttLastShow = g.tt.getLaunchOptionsSync();
      }
    } catch (e) {}
    g.tt.onShow(function (res) {
      g.__ttLastShow = res;
      var cbs = g.__ttShowListeners;
      if (!cbs) return;
      for (var i = 0; i < cbs.length; i++) {
        try { cbs[i](res); } catch (err) {}
      }
    });
  }

  console.log('[吃饭睡觉打螺丝] ${target} adapter ready');
})();
`;

if (target === 'wechat') {
  fs.writeFileSync(
    path.join(outDir, 'game.json'),
    JSON.stringify(
      {
        deviceOrientation: 'portrait',
        showStatusBar: false,
        networkTimeout: { request: 5000, connectSocket: 5000, uploadFile: 5000, downloadFile: 5000 },
      },
      null,
      2,
    ),
  );
  fs.writeFileSync(
    path.join(outDir, 'project.config.json'),
    JSON.stringify(
      {
        description: '吃饭睡觉打螺丝',
        packOptions: {
          ignore: [
            { type: 'file', value: 'README_UPLOAD.txt' },
            { type: 'file', value: 'game-bundle.js' },
            { type: 'file', value: 'web-adapter.js' },
            { type: 'suffix', value: '.map' },
          ],
          include: [],
        },
        setting: {
          urlCheck: false,
          // Vite already emits ES2018 IIFE — leave es6 off to avoid DevTools re-bundling.
          es6: false,
          postcss: false,
          minified: false,
          enhance: false,
        },
        compileType: 'game',
        appid: 'wx65352f4fd7948d9a',
        projectname: '吃饭睡觉打螺丝',
        // WeChat DevTools rejects "game"; use a base-lib version string.
        libVersion: '3.17.3',
      },
      null,
      2,
    ),
  );
} else {
  fs.writeFileSync(
    path.join(outDir, 'game.json'),
    JSON.stringify({ deviceOrientation: 'portrait', showStatusBar: false }, null, 2),
  );
  // TMA upload packer reads setting.es6 — missing `setting` throws TypeError.
  fs.writeFileSync(
    path.join(outDir, 'project.config.json'),
    JSON.stringify(
      {
        description: '吃饭睡觉打螺丝',
        appid: preservedDouyinAppId || 'tt762e0093e85d66d002',
        projectname: '吃饭睡觉打螺丝',
        compileType: 'game',
        setting: {
          urlCheck: false,
          es6: true,
          postcss: true,
          minified: true,
        },
        packOptions: { ignore: [], include: [] },
      },
      null,
      2,
    ),
  );
}

// Single-file entry: WeChat/Douyin DevTools are brittle with require() graphs on
// prebundled IIFEs ("module 'game.js' is not defined"). Inline adapter + game.
const bundlePath = path.join(outDir, bundleFile);
if (!fs.existsSync(bundlePath)) {
  console.error(`Missing game bundle: ${bundlePath}`);
  process.exit(1);
}
let bundleSrc = fs.readFileSync(bundlePath, 'utf8');
bundleSrc = bundleSrc.replace(/\/\/[#@]\s*sourceMappingURL=.*$/gm, '');
fs.writeFileSync(
  path.join(outDir, 'game.js'),
  `${adapterSrc}\n;\n${bundleSrc}\n`,
);

// Drop duplicates / browser leftovers — WeChat main package limit is 4MB.
const dropNames = [
  'index.html',
  'game-bundle.js',
  'web-adapter.js',
  // Legacy path from older packs (BGM now only under assets/).
  path.join('audio', 'bgm.mp3'),
];
for (const name of dropNames) {
  const p = path.join(outDir, name);
  fs.rmSync(p, { force: true });
}
// Remove empty audio/ if present.
const audioDir = path.join(outDir, 'audio');
if (fs.existsSync(audioDir) && fs.readdirSync(audioDir).length === 0) {
  fs.rmSync(audioDir, { recursive: true, force: true });
}

fs.writeFileSync(
  path.join(outDir, 'README_UPLOAD.txt'),
  `1. 用${target === 'wechat' ? '微信' : '抖音'}开发者工具导入本目录\n2. 填写真实 appid 与 configs/ads.json 广告位\n3. 浏览器产物也可直接用 dist/web 预览完整玩法\n` +
    (cssHref ? `CSS: ${cssHref}\n` : ''),
);

function walkFiles(dir, base = dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkFiles(p, base, out);
    else out.push({ rel: path.relative(base, p), size: fs.statSync(p).size });
  }
  return out;
}
const files = walkFiles(outDir).sort((a, b) => b.size - a.size);
const bytes = files.reduce((n, f) => n + f.size, 0);
const kb = Math.round(bytes / 1024);
const limitKb = 4 * 1024;
const over = target === 'wechat' && kb > limitKb;
console.log(
  `Packed ${target} mini-game -> ${outDir} (${kb}KB` +
    (target === 'wechat' ? `, limit ${limitKb}KB${over ? ' ⚠ OVER' : ' ✓'}` : '') +
    ')',
);
console.log('Top files:');
for (const f of files.slice(0, 8)) {
  console.log(`  ${String(Math.round(f.size / 1024)).padStart(5)}KB  ${f.rel}`);
}
if (over) {
  console.error(
    `\nWeChat main package exceeds 4MB (${kb}KB).\n` +
      'Shrink: compress fonts/BGM/share-cover, drop unused shapes from library.json,\n' +
      'avoid duplicate assets, or move large media to a subpackage / CDN.\n' +
      'See docs/PUBLISH_WECHAT.md § Package size.',
  );
  process.exit(1);
}
