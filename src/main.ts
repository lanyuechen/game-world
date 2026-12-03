import { GameApp } from './app/GameApp';
import { loadHandFont } from './crayon/font';
import { detectPlatformName } from './platform/IPlatform';
import { resolveGameCanvas } from './platform/canvas';
import { installDouyinShowListener } from './platform/sidebarRevisit';

// Douyin: reinforce onShow before GameApp (adapter already hooks it in game.js).
if (detectPlatformName() === 'douyin') {
  installDouyinShowListener();
}

const canvas = resolveGameCanvas();
const app = new GameApp(canvas);

void loadHandFont().finally(() => {
  app.start();
});
