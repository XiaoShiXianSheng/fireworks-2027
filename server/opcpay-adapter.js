/**
 * 一人付（opcpay，碳基圈 ai6666.com）接入适配层
 *
 * 设计原则：
 * 1. 未配置 .env 或未安装 opcpay 包时，自动降级为 demo 模式，保证前端立即可演示。
 * 2. 密钥只从 process.env 读取，严禁硬编码到前端或 Git 仓库。
 * 3. 由于 opcpay SDK 版本迭代较快，具体字段与签名请在安装 `npm install opcpay` 后，
 *    对照 `Yapie0/opcpay` 官方 README 或 `npx --package=opcpay opcpay-skill` 核对本文件。
 */

const unlockedDemoUsers = new Set();

function isOpcpayConfigured() {
  return (
    process.env.PAY_MODE === 'opcpay' &&
    Boolean(process.env.OPCPAY_APP_ID || process.env.OPCPAY_SITE_URL)
  );
}

async function tryLoadOpcpayClient() {
  try {
    const mod = await import('opcpay');
    const OpcpayCtor = mod.opcpay || mod.default;
    if (typeof OpcpayCtor !== 'function') {
      return null;
    }
    return new OpcpayCtor();
  } catch {
    return null;
  }
}

export function getPublicPlanInfo() {
  return {
    planName: process.env.PLAN_NAME || '2027 跨年无水印定制包',
    price: process.env.PLAN_PRICE || '9.9',
  };
}

export async function getPayStatus(userId) {
  const plan = getPublicPlanInfo();

  if (isOpcpayConfigured()) {
    const client = await tryLoadOpcpayClient();
    if (client && typeof client.access === 'function') {
      try {
        const access = await client.access(userId);
        const unlocked = Boolean(access?.active || access?.hasAccess || access?.allowed || access === true);
        return {
          mode: 'opcpay',
          unlocked,
          ...plan,
        };
      } catch (err) {
        return {
          mode: 'opcpay',
          unlocked: false,
          error: '调用一人付权益查询失败，请核对服务端配置与 SDK 版本',
          detail: err instanceof Error ? err.message : String(err),
          ...plan,
        };
      }
    }

    return {
      mode: 'opcpay',
      unlocked: false,
      error: '已设置 PAY_MODE=opcpay，但未安装 opcpay 包（请执行 npm install opcpay）',
      ...plan,
    };
  }

  return {
    mode: 'demo',
    unlocked: unlockedDemoUsers.has(userId),
    ...plan,
  };
}

export async function createPayOrder({ userId, template }) {
  const plan = getPublicPlanInfo();

  if (isOpcpayConfigured()) {
    const client = await tryLoadOpcpayClient();
    if (!client) {
      return {
        ok: false,
        mode: 'opcpay',
        message: '未检测到 opcpay 依赖，请先在项目目录执行 npm install opcpay。',
      };
    }

    try {
      // 适配 official opcpay: 获取产品信息或发起收银台链接（按实际 SDK 返回字段提取）
      const product = typeof client.product === 'function' ? await client.product() : null;
      const checkoutUrl =
        product?.checkoutUrl ||
        product?.payUrl ||
        product?.url ||
        (typeof client.checkout === 'function'
          ? (await client.checkout({ userId, metadata: { template } }))?.url
          : null);

      if (checkoutUrl) {
        return {
          ok: true,
          mode: 'opcpay',
          checkoutUrl,
          ...plan,
        };
      }

      return {
        ok: false,
        mode: 'opcpay',
        message:
          '已连接 opcpay SDK，但未能直接解析 checkoutUrl。请对照 Yapie0/opcpay 最新文档补充 server/opcpay-adapter.js 的下单字段映射。',
      };
    } catch (err) {
      return {
        ok: false,
        mode: 'opcpay',
        message: err instanceof Error ? err.message : '创建一人付订单失败',
      };
    }
  }

  // 演示模式：仅本地内存中解锁该 userId，方便快速体验完整流程
  unlockedDemoUsers.add(userId);
  return {
    ok: true,
    mode: 'demo',
    unlocked: true,
    message: '演示模式已模拟解锁无水印（真实收款请配置 .env 并切换 PAY_MODE=opcpay）。',
    ...plan,
  };
}
