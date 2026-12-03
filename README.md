# 吃饭睡觉打螺丝

TypeScript + Canvas + **Matter.js** 混合玩法螺丝解密小游戏（物理铰链 + 同色收集/暂存），面向微信/抖音 IAA 上架。

## 快速开始

```bash
npm install
npm run dev
```

浏览器打开后即可完整游玩：教学关 + 主线生成关、选关存档、激励视频（浏览器为模拟确认框）。

## 脚本

| 命令 | 说明 |
|---|---|
| `npm run dev` | 本地试玩 |
| `npm run build` | 构建网页包 `dist/web` |
| `npm run gen:levels` | 导出关卡 JSON 到 `configs/levels` |
| `npm run build:wechat` | 打包微信目录 `dist/wechat` |
| `npm run build:douyin` | 打包抖音目录 `dist/douyin` |

## 玩法要点

- ≥2 钉：木板锁死；1 钉：Matter 铰链重力下垂；0 钉：掉落
- 撞到其它钉子由 Matter 摩擦/碰撞决定挂住或滑脱
- 仅显示最上 3 层：顶层全彩，下两层更淡
- 露出的螺丝可拧（按遮挡粒度）
- IAA：加暂存、提示、过关双倍

## 上架

见 [docs/PUBLISH_WECHAT.md](docs/PUBLISH_WECHAT.md) 与 [docs/PUBLISH_DOUYIN.md](docs/PUBLISH_DOUYIN.md)。

将 `configs/ads.json` 与各端 `appid` 换成真实值后即可提审流程对接。
