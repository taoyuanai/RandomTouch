/* 环境配置
 * ────────────────────────────────────────────────────────────
 * 本地开发 / 开发者工具演示：ENV = 'dev'（走 services/mock）
 * 提审 / 正式环境：          ENV = 'prod'（走 services/real）
 *
 * 上线前只改两处：
 *   1) ENV = 'prod'
 *   2) PROD_API_BASE = 'https://你的已备案域名/api/v1'
 * 其余开关由 profile 统一控制，避免漏改 USE_MOCK / DEBUG。
 */
const ENV = 'prod'; // 'dev' | 'prod'
const PROD_API_BASE = 'https://randomtouch.site/api/v1'; // 生产域名（ICP 备案通过后生效）

/* 开发者工具（develop）保留 mock，便于本地调试；
 * 体验版（trial）与正式版（release）使用生产后端。 */
function runtimeEnvVersion() {
  try {
    return (wx.getAccountInfoSync().miniProgram.envVersion) || 'develop';
  } catch (e) {
    return 'develop';
  }
}
const RUNTIME = runtimeEnvVersion();
const useProd = ENV === 'prod' && RUNTIME !== 'develop';

const PROFILES = {
  dev: { USE_MOCK: true, DEBUG: true, API_BASE: '' },
  prod: { USE_MOCK: false, DEBUG: false, API_BASE: PROD_API_BASE },
};
const profile = useProd ? PROFILES.prod : PROFILES.dev;
if (useProd && !PROD_API_BASE) {
  console.error('[config] ENV=prod 但 PROD_API_BASE 为空，上线前必须填写已备案 HTTPS 域名');
}

module.exports = {
  ENV,
  RUNTIME,
  USE_MOCK: profile.USE_MOCK,
  DEBUG: profile.DEBUG,
  CLOUD_ENV: '', // 可选：填入云开发环境 ID 后启用云函数小程序码；自建后端已提供 /qr
  API_BASE: profile.API_BASE,
  TOKEN_KEY: 'dsm_token',
  TMPL_IDS: [], // 订阅消息模板 ID；为空时客户端走兜底 toast（≤2 个入口）
};
