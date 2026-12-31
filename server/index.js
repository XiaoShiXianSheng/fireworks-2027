/**
 * 2027 跨年烟火大会 · 极简零依赖本地服务
 * - 托管 public/ 静态资源
 * - 提供 /api/pay/status 与 /api/pay/create 给前端调用一人付（opcpay）适配层
 * - 支持自动读取项目根目录 .env（无需额外安装 dotenv）
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPayStatus, createPayOrder } from './opcpay-adapter.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

loadDotEnv(path.join(ROOT_DIR, '.env'));

const PORT = Number(process.env.PORT || 3088);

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

function sanitizeUserId(val) {
  const s = String(val || '').trim();
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(s)) {
    return null;
  }
  return s;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/api/pay/status' && req.method === 'GET') {
    const userId = sanitizeUserId(url.searchParams.get('userId'));
    if (!userId) {
      return sendJson(res, 400, { error: 'userId 非法' });
    }
    const status = await getPayStatus(userId);
    return sendJson(res, 200, status);
  }

  if (url.pathname === '/api/pay/create' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const userId = sanitizeUserId(body.userId);
      if (!userId) {
        return sendJson(res, 400, { error: 'userId 非法' });
      }
      const template = String(body.template || 'countdown').slice(0, 24);
      const result = await createPayOrder({ userId, template });
      return sendJson(res, result.ok ? 200 : 400, result);
    } catch (err) {
      return sendJson(res, 400, { error: err instanceof Error ? err.message : '请求失败' });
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
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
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
