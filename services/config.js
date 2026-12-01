/* 运行配置：
 * RELEASE=true  → 体验/正式：真实后端，必须 HTTPS；DEBUG 永远 false。
 * 开发者工具 develop 仍走 mock，便于本地调试（不污染生产数据）。
 *
 * 发布前执行：node tools/release-check.js
 * （PAYMENT_READY / TMPL_IDS 未就绪时，release-check 会明确失败）
 */
const RELEASE = true;

const DEV_API_BASE = 'http://106.54.4.127/api/v1';
const RELEASE_API_BASE = 'https://randomtouch.site/api/v1';

function runtimeEnvVersion() {
  try {
    return (wx.getAccountInfoSync().miniProgram.envVersion) || 'develop';
  } catch (e) {
    return 'develop';
  }
}
const RUNTIME = runtimeEnvVersion();

/* 开发者工具（develop）走 mock；体验版（trial）/正式版（release）走真实后端。 */
const USE_MOCK = RUNTIME === 'develop' ? true : !RELEASE;
const DEBUG = false; // 永远关闭 __apiDebug 后门；本地测试直接用 services/mock 的 _debug

// P0-6B 真实微信支付接入并验证回调后改为 true；当前 unlock 仍是模拟支付。
const PAYMENT_READY = false;

function releaseErrors() {
  const errs = [];
  if (!RELEASE) errs.push('RELEASE=false');
  if (!RELEASE) errs.push('USE_MOCK=true');
  if (DEBUG) errs.push('DEBUG=true');
  if (!PAYMENT_READY) errs.push('PAYMENT_READY=false（真实支付未接入）');
  if (!/^https:\/\//i.test(RELEASE_API_BASE || '')) errs.push('RELEASE_API_BASE 不是 HTTPS');
  if (/example\.com|localhost|127\.0\.0\.1|(?:\d{1,3}\.){3}\d{1,3}/i.test(RELEASE_API_BASE || '')) {
    errs.push('RELEASE_API_BASE 仍是占位/本地/IP 地址');
  }
  return errs;
}

module.exports = {
  RELEASE,
  RUNTIME,
  USE_MOCK,
  DEBUG,
  PAYMENT_READY,
  CLOUD_ENV: '', // 可选：小程序码云函数环境；自建后端 QR 可不填
  API_BASE: RELEASE ? RELEASE_API_BASE : DEV_API_BASE,
  DEV_API_BASE,
  RELEASE_API_BASE,
  TOKEN_KEY: 'dsm_token',
  TMPL_IDS: ['_fWyHh8rS_aUHjQEd1Ibg08t6eeEToY8ReAdWWA_Veg'], // 打卡提醒模板
  releaseErrors,
};
