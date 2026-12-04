# 微信小游戏上架

## 1. 准备

- 注册微信小游戏主体并创建小游戏
- 将 `dist/wechat/project.config.json` 中 `appid` 换成真实 AppID
- 将 `configs/ads.json` → `wechat.rewarded` 换成激励视频广告位 ID
- 在公众平台配置隐私政策在线 URL，并同步游戏内「隐私政策」文案

## 2. 构建

```bash
npm install
npm run build:wechat
```

用微信开发者工具导入 `dist/wechat`。

本地改代码自动同步到小游戏包（开发者工具导入 `dist/wechat` 后保持打开）：

```bash
npm run dev:wechat
```

抖音同理：`npm run dev:douyin`；两端一起：`npm run dev:minigame`。

> 当前主可玩包为浏览器 Canvas 构建（`npm run dev` / `dist/web`）。微信包提供工程骨架与入口；正式提审建议接入官方 web adapter 或将引导逻辑改为小游戏原生 canvas 引导（同一套 `src` 逻辑可复用）。

## 3. 审核清单

- [ ] 隐私政策 / 用户协议 / 适龄提示可打开
- [ ] 激励视频真实 adUnitId，失败不软锁（可重开）
- [ ] 过关「炫耀一下」与右上角转发可用（未强制分享领奖）
- [ ] 无「即将推出」半成品关卡
- [ ] 图标、截图、类目信息齐全
- [ ] 中低端真机可玩、无明显崩溃

## 4. 提交

开发者工具 → 上传 → 管理后台提交审核。
