#!/usr/bin/env node
/* 生产备份到腾讯云 COS（每日一次，由 root cron 调用）。
 *
 * - MySQL：每日全量 mysqldump（压缩）+ 每日 binlog 增量（关闭的 binlog 文件）
 * - Redis：每日 RDB 快照（压缩）
 * - 保留：全量/Redis 30 天，binlog 14 天（可用环境变量覆盖）
 *
 * 依赖：mysqldump、redis-cli、mysql root（或 /root/.my.cnf）、COS_* 环境变量。
 * 环境变量：BACKUP_PREFIX / BACKUP_KEEP_DAYS / BACKUP_BINLOG_KEEP_DAYS /
 *          BACKUP_STATE_FILE（必须放在 shared/，不能被部署 rsync --delete 清掉）
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const COS = require('cos-nodejs-sdk-v5');
const config = require('../src/config');

const PREFIX = String(process.env.BACKUP_PREFIX || 'backups').replace(/^\/+|\/+$/g, '');
const KEEP_DAYS = Number(process.env.BACKUP_KEEP_DAYS || 30);
const BINLOG_KEEP_DAYS = Number(process.env.BACKUP_BINLOG_KEEP_DAYS || 14);
const STATE_FILE = process.env.BACKUP_STATE_FILE || path.resolve(__dirname, '../.backup-binlog-state.json');

const DAY_MS = 86400000;
function bkDate(ts) {
  const d = new Date((ts == null ? Date.now() : ts) + 8 * 3600000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
function pad(n) { return String(n).padStart(2, '0'); }
function dayKey(ts) { return bkDate(ts); }

function cosClient() {
  return new COS({ SecretId: config.cos.secretId, SecretKey: config.cos.secretKey });
}
function putObject(cos, key, body, contentType) {
  return new Promise((resolve, reject) => {
    cos.putObject({
      Bucket: config.cos.bucket,
      Region: config.cos.region,
      Key: key,
      Body: body,
      ContentType: contentType || 'application/octet-stream',
      ACL: 'private',
    }, (err, data) => (err ? reject(err) : resolve(data)));
  });
}
function listAll(cos, prefix) {
  const out = [];
  let marker = '';
  return new Promise((resolve, reject) => {
    function next() {
      cos.getBucket({
        Bucket: config.cos.bucket,
        Region: config.cos.region,
        Prefix: prefix,
        Marker: marker,
        MaxKeys: 1000,
      }, (err, data) => {
        if (err) return reject(err);
        (data.Contents || []).forEach(x => out.push(x));
        if (data.IsTruncated === 'true' || data.IsTruncated === true) {
          marker = data.NextMarker || (out[out.length - 1] && out[out.length - 1].Key) || '';
          if (marker) return next();
        }
        resolve(out);
      });
    }
    next();
  });
}
function deleteObject(cos, key) {
  return new Promise((resolve, reject) => {
    cos.deleteObject({ Bucket: config.cos.bucket, Region: config.cos.region, Key: key },
      (err) => (err ? reject(err) : resolve()));
  });
}
async function deleteOld(cos, prefix, days) {
  const cutoff = Date.now() - days * DAY_MS;
  const all = await listAll(cos, prefix);
  let n = 0;
  for (const o of all) {
    const t = Date.parse(o.LastModified);
    if (Number.isFinite(t) && t < cutoff) {
      await deleteObject(cos, o.Key);
      n++;
    }
  }
  return n;
}

function mysqlRoot(args) {
  const opts = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
  if (fs.existsSync('/root/.my.cnf')) {
    return execFileSync('mysql', ['--defaults-extra-file=/root/.my.cnf', ...args], opts);
  }
  return execFileSync('mysql', ['-uroot', ...args], opts);
}
function mysqlDump() {
  return execFileSync('mysqldump', [
    '--single-transaction', '--quick', '--routines', '--triggers', '--events',
    '--default-character-set=utf8mb4',
    '-h', config.db.host, '-P', String(config.db.port),
    '-u', config.db.user, config.db.database,
  ], {
    env: Object.assign({}, process.env, { MYSQL_PWD: config.db.password }),
    maxBuffer: 1024 * 1024 * 1024,
  });
}
function redisRdb() {
  const tmp = path.join(os.tmpdir(), `rt-redis-${process.pid}.rdb`);
  try {
    execFileSync('redis-cli', ['-u', config.redis.url, '--rdb', tmp], {
      stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 64 * 1024 * 1024,
    });
    return fs.readFileSync(tmp);
  } finally {
    try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
  }
}
function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { return {}; }
}
function writeState(obj) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(obj), { mode: 0o600 });
}

async function main() {
  if (!config.cos.secretId || !config.cos.secretKey || !config.cos.bucket || !config.cos.region) {
    throw new Error('COS_* 未配置');
  }
  const cos = cosClient();
  const today = dayKey();
  const result = { day: today, mysqlFull: false, mysqlBinlog: 0, redis: false, deleted: 0, errors: [] };

  /* 1) MySQL 全量 */
  try {
    const dump = mysqlDump();
    await putObject(cos, `${PREFIX}/mysql/full/${today}.sql.gz`, zlib.gzipSync(dump), 'application/gzip');
    result.mysqlFull = true;
  } catch (e) {
    result.errors.push('mysqlFull: ' + (e && e.message ? e.message : e));
  }

  /* 2) MySQL binlog 增量：先切日志，再上传已关闭的文件 */
  try {
    mysqlRoot(['-e', 'FLUSH BINARY LOGS']);
    const baseOut = mysqlRoot(['-N', '-e', "SHOW VARIABLES LIKE 'log_bin_basename'"]);
    const base = String(baseOut).trim().split('\t')[1] || '';
    const dir = base ? path.dirname(base) : '/var/lib/mysql';
    const logsOut = mysqlRoot(['-N', '-e', 'SHOW BINARY LOGS']);
    const names = String(logsOut).trim().split('\n')
      .map(l => l.split('\t')[0].trim())
      .filter(Boolean);
    const closed = names.slice(0, -1); // 最后一个是刚切出来的当前文件
    const state = readState();
    const last = state.binlog || '';
    const todo = last ? closed.filter(n => n > last) : closed;
    for (const name of todo) {
      const buf = fs.readFileSync(path.join(dir, name));
      await putObject(cos, `${PREFIX}/mysql/binlog/${name}.gz`, zlib.gzipSync(buf), 'application/gzip');
      result.mysqlBinlog++;
    }
    if (todo.length) writeState({ binlog: todo[todo.length - 1] });
  } catch (e) {
    result.errors.push('mysqlBinlog: ' + (e && e.message ? e.message : e));
  }

  /* 3) Redis RDB 快照 */
  try {
    const rdb = redisRdb();
    await putObject(cos, `${PREFIX}/redis/${today}.rdb.gz`, zlib.gzipSync(rdb), 'application/gzip');
    result.redis = true;
  } catch (e) {
    result.errors.push('redis: ' + (e && e.message ? e.message : e));
  }

  /* 4) 保留策略 */
  try {
    const a = await deleteOld(cos, `${PREFIX}/mysql/full/`, KEEP_DAYS);
    const b = await deleteOld(cos, `${PREFIX}/mysql/binlog/`, BINLOG_KEEP_DAYS);
    const c = await deleteOld(cos, `${PREFIX}/redis/`, KEEP_DAYS);
    result.deleted = a + b + c;
  } catch (e) {
    result.errors.push('retention: ' + (e && e.message ? e.message : e));
  }

  console.log('[backup]', JSON.stringify(result));
  if (result.errors.length) process.exitCode = 1;
}

main().catch(err => {
  console.error('[backup] 失败:', err && err.message ? err.message : err);
  process.exit(1);
});
