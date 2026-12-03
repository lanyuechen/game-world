import { GameApp } from './app/GameApp';
import { loadHandFont } from './crayon/font';
import { resolveGameCanvas } from './platform/canvas';

const canvas = resolveGameCanvas();
const app = new GameApp(canvas);

void loadHandFont().finally(() => {
  app.start();
});
