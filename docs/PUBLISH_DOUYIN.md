# 抖音小游戏上架

## 1. 准备

- 抖音开放平台创建小游戏
- `dist/douyin/project.config.json` 填写真实 appid
- `configs/ads.json` → `douyin.rewarded` 填写激励广告位
- 配置隐私协议与适龄提示

## 2. 构建

```bash
npm install
npm run build:douyin
```

用抖音开发者工具导入 `dist/douyin`（小游戏工程，入口为 `game.js`，不要当普通网页打开 `index.html`）。

画布由运行时 `tt.createCanvas()` 创建；若仍报 canvas 相关错误，先确认导入的是重新 `npm run build:douyin` 后的目录。

浏览器完整试玩：`npm run dev`。

## 3. 审核要点

- 广告点：加暂存 / 提示 / 双倍；失败可重开
- 合规页齐全
- 玩法完整可通关

## 4. 提交

开发者工具上传并提交审核。
