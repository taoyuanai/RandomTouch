/* 环境配置：只从 process.env 读取，缺失时给安全默认值。
 * 生产（APP_ENV=prod）缺关键密钥应启动失败，避免带病上线。
 */
try { require('dotenv').config(); } catch (e) { /* 纯校验脚本可无依赖运行 */ }

const env = process.env;
const APP_ENV = env.APP_ENV || 'test';
const isProd = APP_ENV === 'prod';

function num(v, d) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function parseJson(v, d) {
  if (!v) return d;
  try { return JSON.parse(v); } catch (e) { return d; }
}

const config = {
  appEnv: APP_ENV,
  isProd,
  port: num(env.PORT, 3000),
  host: env.HOST || '127.0.0.1',
  logLevel: env.LOG_LEVEL || 'info',

  jwtSecret: env.JWT_SECRET || '',
  jwtExpire: env.JWT_EXPIRE || '30d',

  db: {
    host: env.DB_HOST || '127.0.0.1',
    port: num(env.DB_PORT, 3306),
    user: env.DB_USER || 'rt_test',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'randomtouch_test',
    connectionLimit: num(env.DB_POOL, 10),
  },

  redis: {
    url: env.REDIS_URL || 'redis://127.0.0.1:6379',
    db: num(env.REDIS_DB, 1),
    keyPrefix: env.REDIS_PREFIX || 'rt:test:',
  },

  wx: {
    appid: env.WX_APPID || '',
    secret: env.WX_SECRET || '',
    // 订阅消息：每日提醒模板 ID（为空则不发送）
    tmplRemind: env.WX_TMPL_REMIND || '',
    // 模板字段（JSON），由运营按模板实际字段配置；默认对应「打卡提醒」
    tmplRemindData: parseJson(env.WX_TMPL_REMIND_DATA, {
      thing3: { value: '今天还没抽卡，来抽一张吧' },
      time10: { value: '21:00' },
      thing11: { value: '你' },
    }),
  },

  // 微信消息推送（内容安全异步回调）：Token / EncodingAESKey
  wxCallback: {
    token: env.WX_CALLBACK_TOKEN || '',
    aesKey: env.WX_CALLBACK_AES_KEY || '',
  },

  cos: {
    secretId: env.COS_SECRET_ID || '',
    secretKey: env.COS_SECRET_KEY || '',
    bucket: env.COS_BUCKET || '',
    region: env.COS_REGION || '',
    publicBase: (env.COS_PUBLIC_BASE || '').replace(/\/+$/, ''),
    prefix: (env.COS_PREFIX || 'test').replace(/^\/+|\/+$/g, ''),
    urlExpire: num(env.COS_URL_EXPIRE, 86400),
  },

  secMode: env.SEC_MODE === 'real' ? 'real' : 'mock',
  uploadMaxBytes: num(env.UPLOAD_MAX_BYTES, 5 * 1024 * 1024),
  withdrawThreshold: num(env.WITHDRAW_THRESHOLD, 100),
  adminToken: env.ADMIN_TOKEN || '',
};

function assertProd() {
  if (!isProd) return;
  const missing = [];
  const unset = v => !v || String(v).includes('CHANGE_ME');
  if (unset(config.jwtSecret)) missing.push('JWT_SECRET');
  if (unset(config.db.password)) missing.push('DB_PASSWORD');
  if (unset(config.wx.appid) || unset(config.wx.secret)) missing.push('WX_APPID/WX_SECRET');
  if (unset(config.cos.secretId) || unset(config.cos.secretKey) || unset(config.cos.bucket)) missing.push('COS_*');
  if (config.secMode !== 'real') missing.push('SEC_MODE=real');
  if (unset(config.wxCallback.token)) missing.push('WX_CALLBACK_TOKEN');
  if (unset(config.adminToken)) missing.push('ADMIN_TOKEN');
  if (missing.length) {
    throw new Error(`[config] 生产环境缺少必填项: ${missing.join(', ')}`);
  }
  if (!config.wx.tmplRemind) {
    console.warn('[config] WX_TMPL_REMIND 未配置，每日提醒不会发送');
  }
}
assertProd();

module.exports = config;
