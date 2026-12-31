/**
 * 2027 跨年烟火大会 · 极简零依赖本地服务
 * - 托管 public/ 静态资源
 * - 通过 HttpOnly + HMAC 签名 Cookie 绑定服务端会话 ID，拒绝信任前端自报 userId
 * - 提供 /api/pay/status 与 /api/pay/create 给前端调用一人付（opcpay）适配层
 * - 当 PAY_MODE=opcpay 且缺少关键配置时，启动即明确报错（Fail-Closed）
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { getPayStatus, createPayOrder } from './opcpay-adapter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

loadDotEnv(path.join(ROOT_DIR, '.env'));

const PORT = Number(process.env.PORT || 3088);
const SESSION_COOKIE = 'fw2027_sid';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

// 真实支付模式下强制校验必要配置，防止配置错误静默降级
if (process.env.PAY_MODE === 'opcpay') {
  if (!process.env.opcpay_api_key || !process.env.OPCPAY_SKU_ID) {
    console.error('[FATAL] PAY_MODE=opcpay 时必须在 .env 中配置 opcpay_api_key 和 OPCPAY_SKU_ID');
    process.exit(1);
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

function signSessionId(sid) {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(sid).digest('hex').slice(0, 24);
  return `${sid}.${sig}`;
}

function verifySessionCookie(rawValue) {
  if (!rawValue || typeof rawValue !== 'string') return null;
  const parts = rawValue.split('.');
  if (parts.length !== 2) return null;
  const [sid, sig] = parts;
  if (!/^[a-zA-Z0-9_-]{12,64}$/.test(sid)) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(sid).digest('hex').slice(0, 24);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return sid;
}

function parseCookies(header) {
  const map = {};
  if (!header) return map;
  for (const item of header.split(';')) {
    const idx = item.indexOf('=');
    if (idx === -1) continue;
    const k = item.slice(0, idx).trim();
    const v = item.slice(idx + 1).trim();
    map[k] = decodeURIComponent(v);
  }
  return map;
}

function getOrCreateSession(req, res) {
  const cookies = parseCookies(req.headers.cookie);
  const verified = verifySessionCookie(cookies[SESSION_COOKIE]);
  if (verified) return verified;

  const sid = 's_' + crypto.randomBytes(16).toString('base64url');
  const signed = signSessionId(sid);
  const isHttps = req.headers['x-forwarded-proto'] === 'https';
  const cookieStr = [
    `${SESSION_COOKIE}=${encodeURIComponent(signed)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    'Max-Age=2592000',
    isHttps ? 'Secure' : '',
  ]
    .filter(Boolean)
    .join('; ');
  res.setHeader('Set-Cookie', cookieStr);
  return sid;
}

function sendJson(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 64) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON 格式错误'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/api/pay/status' && req.method === 'GET') {
    const userId = getOrCreateSession(req, res);
    const status = await getPayStatus(userId);
    return sendJson(res, status.error ? 503 : 200, status);
  }

  if (url.pathname === '/api/pay/create' && req.method === 'POST') {
    try {
      const userId = getOrCreateSession(req, res);
      const body = await readJsonBody(req);
      const template = String(body.template || 'countdown').slice(0, 24);
      const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey) : undefined;
      const result = await createPayOrder({ userId, template, idempotencyKey });
      return sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      return sendJson(res, 400, { ok: false, unlocked: false, message: err instanceof Error ? err.message : '请求失败' });
    }
  }

  // 静态文件服务（防路径穿越）
  const reqPath = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  const fullPath = path.join(PUBLIC_DIR, safePath);

  if (!fullPath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    const ext = path.extname(fullPath).toLowerCase();
    const contentType = MIME[ext] || 'application/octet-stream';
    const stat = fs.statSync(fullPath);

    // 支持 Range 请求（iOS Safari 播放 MP4 视频必需）
    const range = req.headers.range;
    if (range && (ext === '.mp4' || ext === '.webm')) {
      const match = /bytes=(\d+)-(\d*)/.exec(range);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
        if (start <= end && start < stat.size) {
          res.writeHead(206, {
            'Content-Type': contentType,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
          });
          fs.createReadStream(fullPath, { start, end }).pipe(res);
          return;
        }
      }
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(fullPath).pipe(res);
    return;
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`2027 跨年烟火大会已启动: http://127.0.0.1:${PORT}`);
  console.log(`当前支付模式: ${process.env.PAY_MODE === 'opcpay' ? 'opcpay（一人付）' : 'demo（本地演示）'}`);
});
