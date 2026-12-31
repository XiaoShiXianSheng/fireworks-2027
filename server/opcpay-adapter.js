/**
 * 一人付（opcpay@0.3.5，碳基圈 ai6666.com/opcpay）服务端接入适配层
 *
 * 已严格对照 node_modules/opcpay/index.d.ts 官方类型：
 * 1. access(userId) -> { access_granted, decision, purchase_url, purchase_qr_code, charging_options }
 * 2. purchase({ userId, idempotencyKey, skuId, callbackURL }) -> { status, idempotency_key, purchase_url, purchase_qr_code }
 * 3. Fail-Closed：PAY_MODE=opcpay 时配置缺失或调用异常直接报错，绝不降级到 demo 模拟解锁。
 */

import crypto from 'node:crypto';
import { opcpay } from 'opcpay';

const unlockedDemoUsers = new Set();

function isOpcpayMode() {
  return process.env.PAY_MODE === 'opcpay';
}

function getOpcpayConfigError() {
  if (!process.env.opcpay_api_key) {
    return '缺少环境变量 opcpay_api_key（请在 .env 或 Vercel 环境变量中配置）';
  }
  return null;
}

function getClient() {
  return new opcpay({ apiKey: process.env.opcpay_api_key });
}

export function getPublicPlanInfo() {
  return {
    planName: process.env.PLAN_NAME || '2027 跨年无水印定制包',
    price: process.env.PLAN_PRICE || '9.9',
  };
}

export async function getPayStatus(userId) {
  const plan = getPublicPlanInfo();

  if (isOpcpayMode()) {
    const cfgErr = getOpcpayConfigError();
    if (cfgErr) {
      return {
        mode: 'opcpay',
        unlocked: false,
        error: cfgErr,
        ...plan,
      };
    }

    try {
      const pay = getClient();
      const access = await pay.access(userId);
      const firstOption = access.charging_options?.[0];
      return {
        mode: 'opcpay',
        unlocked: Boolean(access.access_granted),
        decision: access.decision,
        capabilityStatus: access.capability_status,
        purchaseUrl: access.purchase_url || null,
        purchaseQrCode: access.purchase_qr_code || null,
        planName: firstOption?.display_name || plan.planName,
        price: firstOption?.price || plan.price,
      };
    } catch (err) {
      return {
        mode: 'opcpay',
        unlocked: false,
        error: '调用一人付权益查询失败',
        detail: err instanceof Error ? err.message : String(err),
        ...plan,
      };
    }
  }

  return {
    mode: 'demo',
    unlocked: unlockedDemoUsers.has(userId),
    ...plan,
  };
}

export async function createPayOrder({ userId, template, idempotencyKey }) {
  const plan = getPublicPlanInfo();

  if (isOpcpayMode()) {
    const cfgErr = getOpcpayConfigError();
    if (cfgErr) {
      return {
        ok: false,
        mode: 'opcpay',
        unlocked: false,
        message: cfgErr,
        ...plan,
      };
    }

    try {
      const pay = getClient();
      let skuId = process.env.OPCPAY_SKU_ID || undefined;
      if (!skuId) {
        const product = await pay.product();
        skuId = product.charging_options?.[0]?.sku_id;
      }

      const key =
        typeof idempotencyKey === 'string' && idempotencyKey.length >= 8 && idempotencyKey.length <= 128
          ? idempotencyKey
          : crypto.randomUUID();

      const purchaseRes = await pay.purchase({
        userId,
        idempotencyKey: key,
        skuId,
        callbackURL: process.env.OPCPAY_CALLBACK_URL || undefined,
      });

      const checkoutUrl = purchaseRes.purchase_url || null;
      if (!checkoutUrl && !purchaseRes.purchase_qr_code) {
        return {
          ok: false,
          mode: 'opcpay',
          unlocked: false,
          status: purchaseRes.status,
          idempotencyKey: purchaseRes.idempotency_key || key,
          message: purchaseRes.message || '一人付未返回支付链接或二维码，请确认支付宝商户审核状态。',
          ...plan,
        };
      }

      return {
        ok: true,
        mode: 'opcpay',
        unlocked: false,
        status: purchaseRes.status,
        idempotencyKey: purchaseRes.idempotency_key || key,
        checkoutUrl,
        purchaseQrCode: purchaseRes.purchase_qr_code || null,
        expireTime: purchaseRes.expire_time || null,
        template,
        planName: purchaseRes.charging_option?.display_name || plan.planName,
        price: purchaseRes.charging_option?.price || plan.price,
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'opcpay',
        unlocked: false,
        message: err instanceof Error ? err.message : '创建一人付订单失败',
        ...plan,
      };
    }
  }

  // 仅当 PAY_MODE=demo（非真实收款）时允许内存模拟解锁
  unlockedDemoUsers.add(userId);
  return {
    ok: true,
    mode: 'demo',
    unlocked: true,
    message: '演示模式已模拟解锁无水印（真实收款请配置 .env 并设置 PAY_MODE=opcpay）。',
    ...plan,
  };
}
