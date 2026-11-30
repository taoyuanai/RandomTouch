# 生产环境部署 Runbook

目标：一台独立的生产服务器（或至少独立 DB/Redis/COS 命名空间），`APP_ENV=prod`，
HTTPS 已备案域名，`SEC_MODE=real`，内容/提醒/审核链路全部就绪。

> 不要复用测试库、测试 COS 前缀或测试服务器。生产与测试必须隔离。

## 0. 前置（平台/资质，人工完成）

- [ ] 小程序主体认证、服务类目、**小程序备案**
- [ ] API 域名 ICP 备案 + HTTPS 证书（可用 Let's Encrypt）
- [ ] 微信后台配置 request / uploadFile / downloadFile 合法域名（API + COS/CDN）
- [ ] 隐私保护指引：相册、摄像头、保存到相册、图片裁剪
- [ ] 消息推送 URL：`https://<域名>/api/v1/sec/callback`，数据格式 JSON
- [ ] 订阅消息模板建好，拿到模板 ID 与字段名（用于 `WX_TMPL_REMIND*`）
- [ ] COS：生产 bucket、对象公有读（或 CDN）、`COS_PUBLIC_BASE` 使用 HTTPS 域名

## 1. 首次部署

### 1.1 先准备生产 .env（必须在 bootstrap 启动服务前）

bootstrap 只在 `.env` 不存在时生成模板；生产必须**先创建**，否则会带着 `CHANGE_ME` 启动失败。

```bash
sudo mkdir -p /data/project/RandomTouch/prod/shared
sudo cp /path/to/RandomTouch/server/.env.example \
        /data/project/RandomTouch/prod/shared/.env
sudo vi /data/project/RandomTouch/prod/shared/.env
sudo chown rt-prod:rt-prod /data/project/RandomTouch/prod/shared/.env
sudo chmod 600 /data/project/RandomTouch/prod/shared/.env
```

至少填写：

```ini
APP_ENV=prod
DB_PASSWORD=<强密码>
REDIS_URL=redis://:<密码>@127.0.0.1:6379
JWT_SECRET=<长随机串>
WX_APPID=<正式 AppID>
WX_SECRET=<正式 AppSecret>
WX_CALLBACK_TOKEN=<与消息推送 Token 一致>
WX_CALLBACK_AES_KEY=<安全模式时填写>
WX_TMPL_REMIND=<每日提醒模板 ID>
WX_TMPL_REMIND_DATA={"thing1":{"value":"今天还没抽卡，来抽一张吧"}}
COS_SECRET_ID=...
COS_SECRET_KEY=...
COS_BUCKET=<生产 bucket>
COS_REGION=ap-shanghai
COS_PUBLIC_BASE=https://<COS/CDN 域名>
COS_PREFIX=prod
SEC_MODE=real
```

`APP_ENV=prod` 时服务启动会硬校验：JWT_SECRET、DB_PASSWORD、微信、COS、`SEC_MODE=real`、
`WX_CALLBACK_TOKEN`，缺一项直接失败。

### 1.2 执行部署（复用幂等 bootstrap，指定 prod 参数）

```bash
cd /path/to/RandomTouch
sudo ENV=prod SVC_USER=rt-prod DB_NAME=randomtouch_prod DB_USER=rt_prod \
     REDIS_DB=2 REDIS_PREFIX=rt:prod: DOMAIN=api.example.com \
     bash deploy/test/bootstrap.sh
```

生产会：
- 同步 `server/` 与 `services/mock/seed.js`
- 建库/建用户/schema
- **跳过演示 seed**（不会创建演示用户、收益、互动数据）
- 启动 `randomtouch-prod-api`
- 安装 `randomtouch-prod-remind.timer`（每 10 分钟检查一次提醒）

> 服务器 `server/src/services/cos.js` 含 `ACL: 'public-read'` 热修复（未入库）。
> 从本地重新同步代码后，需把该文件从 `test/current` 或备份复制回 `server/` 再部署。

### 1.3 切换 HTTPS + 生产限流

bootstrap 生成的是 80 端口配置。用生产模板覆盖：

```bash
sudo cp deploy/prod/nginx-randomtouch.conf /etc/nginx/conf.d/randomtouch-prod.conf
sudo vi /etc/nginx/conf.d/randomtouch-prod.conf   # 域名 + 证书路径
sudo nginx -t && sudo systemctl reload nginx
curl -fsS https://api.example.com/healthz
```

> 之后再执行 bootstrap 时，`ENV=prod` 会保留已存在的 Nginx 配置，不会把 HTTPS 覆盖回 HTTP。

### 1.4 导入正式内容

```bash
cd /data/project/RandomTouch/prod/current/server
. /data/project/RandomTouch/prod/shared/env.sh

node scripts/import-content.js /data/content --dry-run
node scripts/import-content.js /data/content
```

内容 JSON 必须通过 `validate-content` 同规则；知识类必须带 `disclaimer`。
不要在生产执行 `db/seed.js` / `attach-demo.js`。

### 1.5 首次冒烟

```bash
TOKEN=$(node scripts/mint-token.js prod-smoke-openid | node -pe 'JSON.parse(fs.readFileSync(0)).token')
node scripts/smoke.js --base=http://127.0.0.1:3000 --token="$TOKEN"
```

`mint-token.js` 仅限服务器本地运维使用，不要暴露 HTTP 接口；冒烟会写入测试账号数据。

### 1.6 客户端切生产

在仓库 `services/config.js`：

```js
const ENV = 'prod';
const PROD_API_BASE = 'https://api.example.com/api/v1';
```

并填写 `TMPL_IDS`（订阅消息模板 ID，可为空走兜底 toast）。
确认 `project.config.json` 的 `packOptions.ignore` 已排除 preview/downloads 等；
开发者工具「包体分析」应小于主包 2MB。上传体验版 → 真机回归 → 提审。

## 2. 日常运维

```bash
systemctl status randomtouch-prod-api
tail -f /data/project/RandomTouch/prod/logs/api.log
systemctl list-timers 'randomtouch-prod-remind.timer'
journalctl -u randomtouch-prod-remind -n 50 --no-pager
```

- 审核后台：`https://randomtouch.site/admin`，令牌为 `.env` 的 `ADMIN_TOKEN`
  - CLI 备用：`node scripts/review.js list` / `approve <id>` / `reject <id> --reason=...`
- 每日备份到 COS：复制 `deploy/prod/backup-cos.sh` 到 `prod/shared/backup-cos.sh`，
  安装 `/etc/cron.d/randomtouch-prod-backup`（03:30）；日志轮转见 `deploy/prod/logrotate-randomtouch`
  - 路径：`backups/mysql/full/`、`backups/mysql/binlog/`、`backups/redis/`
  - 保留：全量/Redis 30 天、binlog 14 天；手动执行：
    `ENV_FILE=/data/project/RandomTouch/prod/shared/.env /data/project/RandomTouch/prod/shared/backup-cos.sh`
- 提醒：`WX_TMPL_REMIND` 为空时定时任务会跳过；配置后自动生效，每天每用户最多一条。
- 内容安全回调：`WX_CALLBACK_TOKEN` 必填；安全模式还需 `WX_CALLBACK_AES_KEY`。

## 3. 上线检查（提审前）

- [ ] `services/config.js`：`ENV=prod`、`PROD_API_BASE` 已填
- [ ] `USE_MOCK=false` / `DEBUG=false` 由 prod profile 保证；grep 无 `__apiDebug` 调试入口
- [ ] 服务器 `/healthz` 返回 `db:ok, redis:PONG`
- [ ] `SEC_MODE=real` 已用真实文本/图片样本验证
- [ ] 消息推送回调 URL 已配置且通过微信「验证」
- [ ] 订阅消息模板 ID/字段已配置并真机授权成功
- [ ] 合法域名、隐私指引、备案、类目全部通过
- [ ] 生产 smoke + 真机全量烟测（抽卡/邮戳/上传裁剪/海报/扫码回流）
- [ ] MySQL 备份任务已跑通一次恢复演练
- [ ] 回滚：保留上一版 `current` 与 DB 备份；客户端可回退体验版
