**结论：目前不能安全地上线真实“一人付”收款。** 这套代码仍是演示骨架：前端可自行指定 `userId`，服务端没有可靠的登录身份；下单调用也没有按当前官方 SDK 的购买接口完成。即便支付查询失败，前端还会直接隐藏水印。

按优先级，最值得立刻修的 5 条：

1. **先堵住伪造身份和客户端自助解锁。** `userId` 从浏览器 `localStorage` 生成并随请求提交，服务端只校验格式，没有认证或会话绑定：[app.js](/D:/fireworks-2027/public/app.js:81)、[index.js](/D:/fireworks-2027/server/index.js:83)。任何人都能伪造用户 ID 查询或创建订单，不能据此授予真实权益。官方集成说明要求使用服务端认证账号的稳定内部 ID。[opcpay 集成参考](https://github.com/Yapie0/opcpay/blob/main/skills/opcpay/references/integration.md)

2. **按真实订单流程重做适配器。** 现有配置检查的是 `OPCPAY_APP_ID` / `OPCPAY_SITE_URL`，但官方 SDK 文档说明服务端通过 `opcpay_api_key` 初始化；适配器则猜测 `product()` 的 URL 字段或调用 `checkout()`，没有创建绑定用户的购买记录：[opcpay-adapter.js](/D:/fireworks-2027/server/opcpay-adapter.js:13)、[opcpay-adapter.js](/D:/fireworks-2027/server/opcpay-adapter.js:20)、[opcpay-adapter.js](/D:/fireworks-2027/server/opcpay-adapter.js:95)。官方接口是 `purchase({userId, idempotencyKey, skuId, callbackURL})`；还需用服务端确定的 SKU、持久化幂等键和购买意图，并核对订单状态及权益。[opcpay 集成参考](https://github.com/Yapie0/opcpay/blob/main/skills/opcpay/references/integration.md)

3. **支付失败时绝不能解锁。** `handlePayClick()` 的 `catch` 会执行 `setUnlocked(true)`，网络断开或后端报错即可去水印；这会把故障误报成支付成功：[app.js](/D:/fireworks-2027/public/app.js:766)。应失败关闭，且不能让浏览器本地状态成为权益依据。当前 `/api/pay/status` 只调用 `access(userId)` 并宽松地把多个返回字段转成布尔值，没有订单级确认、持久状态或明确错误边界：[opcpay-adapter.js](/D:/fireworks-2027/server/opcpay-adapter.js:40)。

4. **明确录屏范围与手机导出能力。** 录制源只有 `canvas.captureStream()`，DOM 照片卡、标题、倒计时、摄像头画面、录屏徽章等浮层不会进入导出视频；界面内容与录屏会不一致：[app.js](/D:/fireworks-2027/public/app.js:557)。此外 MIME 固定为 WebM，移动浏览器不支持时只能失败提示，且音效没有被混入录制流。应选定“纯画布录制”或“合成完整画面”的产品行为，并按浏览器能力选择格式和降级方式。

5. **改善手势稳定性与窄屏操作。** 手势分类只看指尖到手腕的距离，并以 260–450 毫秒重复触发，容易因抖动连续发射；异步逐帧推理没有明确的在途帧锁：[app.js](/D:/fireworks-2027/public/app.js:663)、[app.js](/D:/fireworks-2027/public/app.js:694)。手机布局也把控制栏限制在横向滚动区域，需检查末端按钮是否容易被遮挡，以及安全区、抽屉和录屏提示重叠：[style.css](/D:/fireworks-2027/public/style.css:258)。

另有一个运维风险：真实模式配置不完整或 SDK 不可用时，系统会落入 `demo` 解锁流程（适配器第 71–77、128–135 行），生产配置错误可能表现成模拟付款成功。**真实模式应配置不满足就启动失败或明确报错，不应自动降级。**

本次只读评审，没有修改文件，也没有运行测试。