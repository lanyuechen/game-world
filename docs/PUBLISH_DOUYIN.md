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

本地改代码自动同步到小游戏包（开发者工具导入 `dist/douyin` 后保持打开）：

```bash
npm run dev:douyin
```

微信同理：`npm run dev:wechat`；两端一起：`npm run dev:minigame`。

## 3. 侧边栏复访（必接）

首页右上角「礼包」入口（宿主 `tt.checkScene({ scene: 'sidebar' })` 为 true 时展示）：

1. 非侧边栏进入 → 引导文案 +「去侧边栏」调用 `tt.navigateToScene`
2. 从首页侧边栏进入（`launch_from=homepage` + `location=sidebar_card`）→「领取奖励」
3. 每日一次，奖励：加孔 / 清空 / 打乱各 +1

`game.js` 里 `web-adapter.js` 会在加载玩法包之前同步 `tt.onShow`；真机请按开放平台「开发者模式」从侧边栏测完整链路。

## 4. 审核要点

- 侧边栏复访礼包可走通（必接）
- 广告点：加暂存 / 提示 / 双倍；失败可重开
- 过关「炫耀一下」与系统分享菜单可用（未强制分享领奖）
- 合规页齐全
- 玩法完整可通关

## 5. 提交

开发者工具上传并提交审核。
