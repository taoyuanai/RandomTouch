# 今日做点小事 · 自建后端

Node 20 + Express + MySQL + Redis + 腾讯云 COS。实现 `contract.md` v1 的 22 个方法；
小程序只通过 `services/real/index.js` 接入，页面与 `lib/` 零改动。

## 架构

```
小程序 ──HTTPS──> Nginx ──> Node API (127.0.0.1:3000) ──> MySQL / Redis
小程序 ──HTTPS 直读──> COS（图片）
```

- **MySQL 是唯一事实源**；Redis 只做幂等快路径、缓存、限流。
- 「天」= 北京时间（UTC+8），统一由 `src/services/time.js` 计算。
- 抽卡无保底、无权重：collect 在未收集卡里均匀随机，resident 全池均匀随机。

## 目录

```
src/
  index.js              启动 / 路由挂载 / 错误处理
  config.js             环境变量
  db.js  redis.js
  http/                 auth / errors / respond / upload
  routes/               auth sets social feed craft income media misc
  services/             draw stamp feed social craft income setPayload qr cos sec session time
db/
  schema.sql            全部表（可重复执行）
  seed.js               从 services/mock/seed.js 导入内容
scripts/
  run-schema.js  attach-demo.js  mint-token.js  smoke.js
  send-reminders.js  review.js  import-content.js
```

## 系统兼容

- 目标测试机：CentOS 7 / RHEL 7（glibc 2.17）。官方 Node 20 需要 glibc ≥ 2.28，
  `deploy/test/bootstrap.sh` 会自动安装 Node 20 的 **glibc-217** 构建到 `/opt/node20`。
- Node ≥ 20；MySQL 需支持 JSON 字段（MySQL 5.7+ / MariaDB 10.2+）。
- API 只监听 `127.0.0.1:3000`，由 Nginx 反代；CentOS 7 下需
  `setsebool -P httpd_can_network_connect 1`（bootstrap 已处理）。

## 本地/服务器运行

```bash
cd server
cp .env.example .env        # 本地开发；服务器由 bootstrap 生成 shared/.env
npm install
node scripts/run-schema.js
node db/seed.js
npm start
```

部署统一使用幂等脚本 `deploy/test/bootstrap.sh`（历史路径名），生产参数与迁移步骤见
[deploy/prod/README.md](../deploy/prod/README.md)。测试环境已移除，开发/测试统一在生产执行。

## 环境变量

见 `.env.example`。关键项：

| 变量 | 说明 |
|---|---|
| `DB_*` | MySQL 连接 |
| `REDIS_URL/REDIS_DB/REDIS_PREFIX` | Redis（生产 db 2 + `rt:prod:` 前缀） |
| `JWT_SECRET` | 必填，登录态签名 |
| `WX_APPID/WX_SECRET` | 微信登录；Secret 只放服务器 |
| `WX_CALLBACK_TOKEN/WX_CALLBACK_AES_KEY` | 消息推送验签/解密（内容安全异步回调） |
| `WX_TMPL_REMIND/WX_TMPL_REMIND_DATA` | 每日提醒订阅消息模板与字段 JSON |
| `COS_*` | 图片存储；`COS_PUBLIC_BASE` 需加入小程序 downloadFile 合法域名 |
| `SEC_MODE` | `mock`（测试放行）/ `real`（调微信内容安全） |

### COS 权限

- `COS_BUCKET` 必须是完整桶名：`<name>-<appid>`（例如 `random-touch-1450639415`）。
- 桶可以保持「私有读写」；代码在上传时给对象设置 `ACL: public-read`，
  小程序 `<image>` 可直接使用 `COS_PUBLIC_BASE/<key>`。
- 因此 COS 子账号需要 `cos:PutObject` + `cos:PutObjectACL`（桶用户权限里的「完全控制」也可，
  但正式环境建议收窄到这两个动作）。
- 如果不想对象公开，改用 CDN 回源或服务端签发临时 URL，并相应调整 `rec.img`。

## 冒烟

```bash
# 服务器上（先加载生产环境变量）
. /data/project/RandomTouch/prod/shared/env.sh
node scripts/mint-token.js <openid>          # 输出 JWT
node scripts/smoke.js --base=http://127.0.0.1:3001 --token=<jwt>
```

覆盖：healthz → listSets → subscribe → draw 幂等 → 当日二次抽 → saveStamp →
feed → income → craft → author → like → markWeekly。

## 测试演示数据

```bash
node scripts/attach-demo.js --openid=<openid>
```
把账号绑定到种子创作者「打工人小王」并回填种子卡集进度（订阅页/周记/收益可跑）。

## 内容安全 / 提醒 / 审核 / 内容导入

```bash
# 内容安全异步回调：微信消息推送 URL = https://<域名>/api/v1/sec/callback（JSON）
# 需要 WX_CALLBACK_TOKEN；安全模式另需 WX_CALLBACK_AES_KEY
# 运营审核后台（生产）：https://<域名>/admin，令牌 = .env 的 ADMIN_TOKEN
node scripts/review.js list [reviewing|approved|rejected]
node scripts/review.js approve <reviewId>
node scripts/review.js reject <reviewId> --reason="文案"

# 每日提醒（bootstrap 会安装 systemd timer，每 10 分钟跑一次）
node scripts/send-reminders.js

# 运营内容导入（validate-content 同规则；--dry-run 只校验）
node scripts/import-content.js /data/content --dry-run
node scripts/import-content.js /data/content
```

## 已知缺口

1. **解锁 / 提现**：v1 按契约模拟成功；正式收款/打款必须接支付回调（微信支付 + 回调验签）。
2. **审核后台**：Web 页面 `/admin` 已提供；另有 CLI `scripts/review.js` 作为备用。
3. **图片上传**：v1 经服务端中转写 COS；如需彻底剥离服务器带宽，可换 STS 直传。
4. **限流**：目前只在 Nginx 做 IP 级限流，没有按用户/接口维度的应用层限流。
5. **COS 历史对象**：旧 `test/` 对象仍需 `PutObjectACL` 权限才能全部转私有；新对象已私有。

## 运维

```bash
systemctl status randomtouch-prod-api
systemctl list-timers 'randomtouch-prod-remind.timer'
journalctl -u randomtouch-prod-api -n 100 --no-pager
journalctl -u randomtouch-prod-remind -n 50 --no-pager
tail -f /data/project/RandomTouch/prod/logs/api.log
tail -f /data/project/RandomTouch/prod/logs/remind.log
curl http://127.0.0.1:3001/healthz
```

回滚前端：`services/config.js` 把 `RELEASE` 改回 `false`（开发者工具走 mock）。
测试环境已移除，后续开发/测试在生产环境执行。
生产部署见 [deploy/prod/README.md](../deploy/prod/README.md)。
