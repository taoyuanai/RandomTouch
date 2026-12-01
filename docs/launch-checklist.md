# 上线检查清单

> 范围说明：按当前决策，**真实支付（A1）**与**COS 对象 ACL 改造（A9-ACL）**不做。
> 其余代码项已完成，平台/资质项需人工在微信公众平台与服务器执行。

## A. 代码项状态

| 项 | 状态 | 位置 / 说明 |
|---|---|---|
| A2 内容安全异步回调 | ✅ | [server/src/routes/sec.js](../server/src/routes/sec.js)、[wxCallback.js](../server/src/services/wxCallback.js)；需配消息推送 URL 与 `WX_CALLBACK_*` |
| A3 投稿审核 | ✅ | CLI：[server/scripts/review.js](../server/scripts/review.js)（list/approve/reject） |
| A4 每日提醒 | ✅ | [remind.js](../server/src/services/remind.js)、[send-reminders.js](../server/scripts/send-reminders.js)、systemd timer；需 `WX_TMPL_REMIND*` |
| A5 内容导入 / 演示数据 | ✅ | [import-content.js](../server/scripts/import-content.js)；生产 bootstrap 跳过演示 seed |
| A6 客户端生产开关 | ✅ | [services/config.js](../services/config.js)：`ENV='prod'` + `PROD_API_BASE` |
| A7 包体排除 | ✅ | [project.config.json](../project.config.json)：排除 preview/downloads/docs/tools 等，主包约 1MB |
| A8 接口限流 | ✅ | Nginx login/API 限流（含 bootstrap 生成配置与 [生产模板](../deploy/prod/nginx-randomtouch.conf)） |
| A9 healthz 分项探活 | ✅ | [server/src/index.js](../server/src/index.js) |
| A1 真实支付 | ⏸ 不做 | 付费卡集/收益/提现需在产品上隐藏或标注 |
| A9 COS ACL | ⏸ 不做 | 维持服务器现状；上线前确认图片访问方式与 downloadFile 域名 |

## B. 平台与合规（人工）

- [ ] 小程序主体认证、服务类目、**小程序备案**
- [ ] API 域名 ICP 备案 + HTTPS 证书（含自动续期）
- [ ] 微信后台：request / uploadFile / downloadFile 合法域名（API + COS/CDN）
- [ ] 用户隐私保护指引：相册、摄像头、保存到相册、图片裁剪
- [ ] 消息推送 URL：`https://<域名>/api/v1/sec/callback`，JSON；Token 与 `WX_CALLBACK_TOKEN` 一致
- [ ] 订阅消息模板：每日提醒模板 ID + 字段名填入 `WX_TMPL_REMIND` / `WX_TMPL_REMIND_DATA`
- [ ] 用户协议、隐私政策、UGC 审核机制说明（提审材料）
- [ ] COS 生产 bucket、公有读/CDN、`COS_PUBLIC_BASE` 为 HTTPS
- [ ] 安全组只开 22/80/443；MySQL/Redis 仅本机并设密码

## C. 部署与验收

- [ ] 按 [deploy/prod/README.md](../deploy/prod/README.md) 完成生产部署
- [ ] `APP_ENV=prod` 启动校验通过（JWT/DB/微信/COS/SEC_MODE/WX_CALLBACK_TOKEN）
- [ ] 生产 `/healthz` 返回 `{ok:true, db:"ok", redis:"PONG"}`
- [ ] `scripts/import-content.js` 完成正式内容导入并通过 `validate-content`
- [ ] `scripts/review.js` 审核链路走通一单（提交 → 通过 → 上架可见）
- [ ] 内容安全：真实文本 + 图片样本，回调后 `stamps.sec_media` / `set_reviews.status` 正确更新
- [ ] 提醒：真机授权后到点收到订阅消息；`remind_logs` 一天一条
- [ ] 客户端 `ENV='prod'` 上传体验版；包体分析 < 2MB
- [ ] 真机烟测：登录、抽卡、邮戳、上传裁剪、海报保存、扫码回流、订阅授权
- [ ] MySQL 备份跑通并做过一次恢复演练
- [ ] 回滚方案：上一版 `current` + DB 备份；客户端回退体验版

## D. 本地/服务器验证命令

```bash
# 客户端 mock 回归（97 项）
node /Users/taoyuan/WeChatProjects/.rt-tests/rt-test.js

# 服务端纯函数单测
cd server && npm test

# 服务器冒烟（生产环境；测试账号用后清理）
. /data/project/RandomTouch/prod/shared/env.sh
cd /data/project/RandomTouch/prod/current/server
TOKEN=$(node scripts/mint-token.js prod-smoke-openid | node -pe 'JSON.parse(fs.readFileSync(0)).token')
node scripts/smoke.js --base=http://127.0.0.1:3001 --token="$TOKEN"
```
