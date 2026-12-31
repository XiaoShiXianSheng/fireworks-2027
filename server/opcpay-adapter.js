/**
 * 一人付（opcpay，碳基圈 ai6666.com）服务端接入适配层
 *
 * 已按 Codex 评审 + Yapie0/opcpay 官方集成参考加固：
 * 1. 严格 Fail-Closed：当 PAY_MODE=opcpay 时，配置缺失或 SDK 调用失败直接报错，绝不降级到 demo 解锁。
 * 2. 配置项对齐官方：使用 process.env.opcpay_api_key + OPCPAY_SKU_ID + OPCPAY_CALLBACK_URL。
 * 3. 下单接口对齐官方：调用 purchase({ userId, idempotencyKey, skuId, callbackURL })，由服务端决定 skuId。
 * 4. 提醒：当前演示用 HttpOnly Cookie 会话标识 userId；正式商业化请接入真实登录系统并持久化幂等键/订单表。
 */

import crypto from 'node:crypto';

const unlockedDemoUsers = new Set();

function isOpcpayMode() {
  return process.env.PAY_MODE === 'opcpay';
}

function getOpcpayConfigError() {
  if (!process.env.opcpay_api_key) {
    return '缺少环境变量 opcpay_api_key（请在 .env 中配置）';
  }
  if (!process.env.OPCPAY_SKU_ID) {
    return '缺少环境变量 OPCPAY_SKU_ID（需在服务端固定 SKU，防止前端篡改）';
  }
  return null;
}

async function loadOpcpayClient() {
  const mod = await import('opcpay');
  const OpcpayCtor = mod.opcpay || mod.default;
  if (typeof OpcpayCtor !== 'function') {
    throw new Error('opcpay 包导出异常，请核对 Yapie0/opcpay SDK 版本');
  }
  return new OpcpayCtor();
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
      const client = await loadOpcpayClient();
      if (typeof client.access !== 'function') {
        throw new Error('opcpay 实例缺少 access() 方法，请核对 SDK 版本');
      }
      const access = await client.access(userId);
      // 严格判断返回结果，不盲目宽松吞掉异常状态
      const unlocked = Boolean(
        access === true ||
          access?.hasAccess === true ||
          access?.active === true ||
          access?.allowed === true
      );
      return {
        mode: 'opcpay',
        unlocked,
        ...plan,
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
      const client = await loadOpcpayClient();
      if (typeof client.purchase !== 'function') {
        throw new Error('opcpay 实例缺少 purchase() 方法，请安装最新 Yapie0/opcpay 并核对文档');
      }

      const key =
        typeof idempotencyKey === 'string' && idempotencyKey.length >= 8 && idempotencyKey.length <= 128
          ? idempotencyKey
          : crypto.randomUUID();

      const purchaseRes = await client.purchase({
        userId,
        idempotencyKey: key,
        skuId: process.env.OPCPAY_SKU_ID,
        callbackURL: process.env.OPCPAY_CALLBACK_URL || undefined,
      });

      const checkoutUrl =
        purchaseRes?.checkoutUrl || purchaseRes?.payUrl || purchaseRes?.url || null;

      if (!checkoutUrl) {
        return {
          ok: false,
          mode: 'opcpay',
          unlocked: false,
          idempotencyKey: key,
          message: '一人付 purchase() 未返回支付跳转链接，请检查返回结构与回调配置。',
          ...plan,
        };
      }

      return {
        ok: true,
        mode: 'opcpay',
        unlocked: false,
        idempotencyKey: key,
        checkoutUrl,
        template,
        ...plan,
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
