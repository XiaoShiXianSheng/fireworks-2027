/**
 * Vercel Serverless 适配：POST /api/pay/create
 */
import crypto from 'node:crypto';
import { createPayOrder } from '../../server/opcpay-adapter.js';

const SESSION_COOKIE = 'fw2027_sid';
const SECRET = process.env.SESSION_SECRET || 'ephemeral-dev-only-change-in-prod';

function getSid(req, res) {
  const header = req.headers.cookie || '';
  const match = header.match(/(?:^|;\s*)fw2027_sid=([^;]+)/);
  if (match) {
    const raw = decodeURIComponent(match[1]);
    const [sid, sig] = raw.split('.');
    if (sid && sig && /^[a-zA-Z0-9_-]{12,64}$/.test(sid)) {
      const exp = crypto.createHmac('sha256', SECRET).update(sid).digest('hex').slice(0, 24);
      if (exp === sig) return sid;
    }
  }
  const sid = 's_' + crypto.randomBytes(16).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(sid).digest('hex').slice(0, 24);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(`${sid}.${sig}`)}; HttpOnly; Path=/; SameSite=Lax; Secure; Max-Age=2592000`
  );
  return sid;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }
  const userId = getSid(req, res);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const template = String(body.template || 'countdown').slice(0, 24);
  const idempotencyKey = body.idempotencyKey ? String(body.idempotencyKey) : undefined;
  const result = await createPayOrder({ userId, template, idempotencyKey });
  res.setHeader('Cache-Control', 'no-store');
  res.status(result.ok ? 200 : 400).json(result);
}
