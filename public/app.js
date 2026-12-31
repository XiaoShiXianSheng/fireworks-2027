/**
 * 2027 跨年烟火大会前端核心
 * 支持：3 大模板、文字/爱心粒子聚合、本地照片回忆墙、点击/滑动烟花、
 *       可选 MediaPipe 手势控制、Web Audio 合成音效、浏览器一键录屏、一人付（opcpay）前端对接。
 */

(() => {
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d');
  const bgVideo = document.getElementById('bgVideo');
  const inputBgVideo = document.getElementById('inputBgVideo');
  const btnClearBgVideo = document.getElementById('btnClearBgVideo');
  const photoLayer = document.getElementById('photoLayer');
  const watermarkEl = document.getElementById('watermark');
  const heroHud = document.getElementById('heroHud');
  const heroBadge = document.getElementById('heroBadge');
  const heroSubtitle = document.getElementById('heroSubtitle');
  const cdHours = document.getElementById('cdHours');
  const cdMins = document.getElementById('cdMins');
  const cdSecs = document.getElementById('cdSecs');
  const bigCount = document.getElementById('bigCount');

  const bottomBar = document.getElementById('bottomBar');
  const btnShowHud = document.getElementById('btnShowHud');
  const drawer = document.getElementById('drawer');
  const camBox = document.getElementById('camBox');
  const camVideo = document.getElementById('camVideo');
  const camOverlay = document.getElementById('camOverlay');
  const gestureLabel = document.getElementById('gestureLabel');
  const recBadge = document.getElementById('recBadge');
  const recText = document.getElementById('recText');
  const recModal = document.getElementById('recModal');
  const recPreviewVideo = document.getElementById('recPreviewVideo');
  const recDownloadLink = document.getElementById('recDownloadLink');
  const btnCloseRecModal = document.getElementById('btnCloseRecModal');
  let lastRecUrl = '';
  const payModal = document.getElementById('payModal');
  const payStatusLine = document.getElementById('payStatusLine');
  const payPrice = document.getElementById('payPrice');
  const payPlanName = document.getElementById('payPlanName');
  const payDebugNote = document.getElementById('payDebugNote');
  const toastEl = document.getElementById('toast');

  const inputMainText = document.getElementById('inputMainText');
  const inputSubText = document.getElementById('inputSubText');
  const inputTargetName = document.getElementById('inputTargetName');
  const inputPhotos = document.getElementById('inputPhotos');
  const photoPreview = document.getElementById('photoPreview');

  // 开关：是否启用「付费解锁无水印」按钮与演示水印（设为 true 即启用一人付收款拦截）
  const PAYWALL_ENABLED = false;

  let state = {
    template: 'countdown', // countdown | photos | love
    mainText: '2027',
    subText: '万事胜意 · 岁岁平安',
    targetName: '',
    photos: [], // { url, name, img }
    floatingCards: [], // 直接画进 Canvas 的照片墙卡片，确保录屏可见
    photoTimer: 0,
    unlocked: !PAYWALL_ENABLED,
    soundOn: true,
    gestureOn: false,
    simTimer: null,
    payConfig: { mode: 'demo', price: '9.9', planName: '2027 跨年无水印定制包' },
    lastLaunchTime: 0,
    pendingIdempotencyKey: '',
    bgVideoActive: false,
    customBgUrl: '',
    skyline: [],
  };

  let W = 0;
  let H = 0;
  let DPR = Math.min(window.devicePixelRatio || 1, 2);
  let fireworks = [];
  let sparks = [];
  let morphParticles = [];
  let stars = [];
  let morphActiveUntil = 0;
  let audioCtx = null;

  // 录屏相关
  let recorder = null;
  let recChunks = [];
  let recStart = 0;
  let recInterval = null;

  // 手势相关
  let handsStream = null;
  let handsDetector = null;
  let handLoopRunning = false;
  let handInFlight = false;
  let handErrorCount = 0;
  let lastGestureAction = 0;
  let lastGestureName = '';
  let handCursor = null; // { x, y, gesture, updatedAt }

  function showToast(msg, ms = 2200) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.add('hidden'), ms);
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    initStars();
    initSkyline();
  }

  function initSkyline() {
    const bars = [];
    let x = 0;
    const baseH = H * 0.84;
    while (x < W + 40) {
      const bw = 24 + Math.random() * 44;
      const bh = 28 + Math.random() * (H * 0.14);
      const isTower = Math.random() < 0.14;
      bars.push({
        x,
        w: bw,
        h: isTower ? bh + H * 0.08 : bh,
        baseH,
        spire: isTower,
        winSeed: Math.random() * 100,
      });
      x += bw - 2;
    }
    state.skyline = bars;
  }

  function drawSkyline() {
    if (state.bgVideoActive) return;
    const horizonY = H * 0.84;
    // 远景城市暖光氛围
    const glow = ctx.createLinearGradient(0, horizonY - 120, 0, horizonY);
    glow.addColorStop(0, 'rgba(255, 160, 70, 0)');
    glow.addColorStop(1, state.template === 'love' ? 'rgba(255, 94, 138, 0.18)' : 'rgba(255, 180, 90, 0.16)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, horizonY - 120, W, 120);

    // 建筑剪影
    ctx.fillStyle = 'rgba(5, 7, 16, 0.96)';
    for (const b of state.skyline) {
      const top = horizonY - b.h;
      ctx.fillRect(b.x, top, b.w, b.h + 2);
      if (b.spire) {
        ctx.fillRect(b.x + b.w * 0.45, top - 28, Math.max(2, b.w * 0.1), 28);
      }
      // 微弱灯火
      ctx.fillStyle = 'rgba(255, 224, 150, 0.24)';
      for (let wy = top + 10; wy < horizonY - 8; wy += 12) {
        for (let wx = b.x + 6; wx < b.x + b.w - 6; wx += 10) {
          if (Math.sin(wx * 12.7 + wy * 7.3 + b.winSeed) > 0.62) {
            ctx.fillRect(wx, wy, 2.5, 3.5);
          }
        }
      }
      ctx.fillStyle = 'rgba(5, 7, 16, 0.96)';
    }

    // 湖面暗影与倒影波光
    const waterGrad = ctx.createLinearGradient(0, horizonY, 0, H);
    waterGrad.addColorStop(0, '#070a18');
    waterGrad.addColorStop(1, '#020308');
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, horizonY, W, H - horizonY);

    ctx.fillStyle = 'rgba(255, 210, 120, 0.08)';
    for (let i = 0; i < 14; i++) {
      const ry = horizonY + 8 + i * ((H - horizonY) / 14);
      const rw = W * (0.28 - i * 0.014);
      ctx.fillRect(W / 2 - rw / 2 + Math.sin(Date.now() * 0.001 + i) * 18, ry, Math.max(40, rw), 1.5);
    }
  }

  function tryLoadTemplateVideo(tpl) {
    if (state.customBgUrl) {
      activateBgVideo(state.customBgUrl);
      return;
    }
    const candidate = `./videos/${tpl}.mp4`;
    bgVideo.onerror = () => {
      state.bgVideoActive = false;
      bgVideo.classList.add('hidden');
    };
    bgVideo.onloadeddata = () => {
      state.bgVideoActive = true;
      bgVideo.classList.remove('hidden');
      bgVideo.play().catch(() => {});
    };
    bgVideo.src = candidate;
  }

  function activateBgVideo(url) {
    bgVideo.onerror = () => {
      state.bgVideoActive = false;
      bgVideo.classList.add('hidden');
    };
    bgVideo.onloadeddata = () => {
      state.bgVideoActive = true;
      bgVideo.classList.remove('hidden');
      bgVideo.play().catch(() => {});
    };
    bgVideo.src = url;
  }

  function drawBgVideoCover() {
    if (!state.bgVideoActive || bgVideo.readyState < 2) return false;
    const vw = bgVideo.videoWidth;
    const vh = bgVideo.videoHeight;
    if (!vw || !vh) return false;
    const scale = Math.max(W / vw, H / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    const dx = (W - dw) / 2;
    const dy = (H - dh) / 2;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 0.88;
    ctx.drawImage(bgVideo, dx, dy, dw, dh);
    ctx.globalAlpha = 1;
    // 压暗一层薄雾让粒子和文字更清晰
    ctx.fillStyle = 'rgba(4, 6, 16, 0.24)';
    ctx.fillRect(0, 0, W, H);
    return true;
  }

  function initStars() {
    stars = [];
    const count = Math.min(120, Math.floor((W * H) / 11000));
    for (let i = 0; i < count; i++) {
      stars.push({
        x: Math.random() * W,
        y: Math.random() * H * 0.78,
        r: Math.random() * 1.4 + 0.3,
        a: Math.random() * 0.7 + 0.2,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  // 合成音效（无需外链音频文件）
  function ensureAudio() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }

  function playBoom(volume = 0.22) {
    if (!state.soundOn || !audioCtx) return;
    try {
      const now = audioCtx.currentTime;
      const bufSize = audioCtx.sampleRate * 0.45;
      const buf = audioCtx.createBuffer(1, bufSize, audioCtx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (audioCtx.sampleRate * 0.14));
      }
      const noise = audioCtx.createBufferSource();
      noise.buffer = buf;

      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(620, now);
      filter.frequency.exponentialRampToValueAtTime(95, now + 0.42);

      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(audioCtx.destination);
      noise.start(now);
    } catch {
      // 忽略音频播放异常
    }
  }

  // 配色方案（随模板切换）
  function getPalette() {
    if (state.template === 'love') {
      return [335, 350, 15, 300, 320, 42];
    }
    if (state.template === 'photos') {
      return [38, 46, 24, 340, 200, 52];
    }
    return [42, 28, 350, 195, 280, 55, 16];
  }

  class Rocket {
    constructor(sx, sy, tx, ty, hue, pattern = 'normal') {
      this.x = sx;
      this.y = sy;
      this.tx = tx;
      this.ty = ty;
      this.hue = hue;
      this.pattern = pattern;
      this.trail = [];
      const angle = Math.atan2(ty - sy, tx - sx);
      const speed = 10 + Math.random() * 4;
      this.vx = Math.cos(angle) * speed;
      this.vy = Math.sin(angle) * speed;
      this.alive = true;
    }

    update() {
      this.trail.push([this.x, this.y]);
      if (this.trail.length > 7) this.trail.shift();

      this.x += this.vx;
      this.y += this.vy;
      this.vx *= 0.992;
      this.vy *= 0.992;

      const dist = Math.hypot(this.tx - this.x, this.ty - this.y);
      if (dist < 18 || this.y <= this.ty) {
        this.alive = false;
        explode(this.tx, this.ty, this.hue, this.pattern);
      }
    }

    draw() {
      if (this.trail.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(this.trail[0][0], this.trail[0][1]);
      ctx.lineTo(this.x, this.y);
      ctx.strokeStyle = `hsla(${this.hue}, 100%, 75%, 0.9)`;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(this.x, this.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#fff9df';
      ctx.fill();
    }
  }

  class Spark {
    constructor(x, y, vx, vy, hue, size = 2.1, decay = 0.015, gravity = 0.09) {
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.vy = vy;
      this.hue = hue;
      this.size = size;
      this.alpha = 1;
      this.decay = decay;
      this.gravity = gravity;
      this.trail = [];
    }

    update() {
      this.trail.push([this.x, this.y]);
      if (this.trail.length > 5) this.trail.shift();
      this.vx *= 0.972;
      this.vy *= 0.972;
      this.vy += this.gravity;
      this.x += this.vx;
      this.y += this.vy;
      this.alpha -= this.decay;
    }

    draw() {
      if (this.alpha <= 0) return;
      const last = this.trail[0] || [this.x, this.y];
      ctx.beginPath();
      ctx.moveTo(last[0], last[1]);
      ctx.lineTo(this.x, this.y);
      ctx.strokeStyle = `hsla(${this.hue}, 100%, 68%, ${this.alpha})`;
      ctx.lineWidth = this.size;
      ctx.stroke();
    }
  }

  function launchFirework(tx, ty, pattern) {
    const palette = getPalette();
    const hue = palette[Math.floor(Math.random() * palette.length)];
    const sx = W * (0.2 + Math.random() * 0.6);
    const chosenPattern = pattern || (state.template === 'love' && Math.random() < 0.45 ? 'heart' : Math.random() < 0.25 ? 'ring' : 'normal');
    fireworks.push(new Rocket(sx, H + 8, tx, ty, hue, chosenPattern));
  }

  function explode(x, y, hue, pattern = 'normal') {
    playBoom(0.16);
    const count = pattern === 'heart' ? 78 : pattern === 'ring' ? 60 : 88;
    for (let i = 0; i < count; i++) {
      let vx = 0;
      let vy = 0;
      if (pattern === 'heart') {
        const t = (Math.PI * 2 * i) / count;
        const hx = 16 * Math.pow(Math.sin(t), 3);
        const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        const scale = 0.26 + Math.random() * 0.08;
        vx = hx * scale;
        vy = hy * scale;
      } else if (pattern === 'ring') {
        const ang = (Math.PI * 2 * i) / count;
        const spd = 4.2 + Math.random() * 0.8;
        vx = Math.cos(ang) * spd;
        vy = Math.sin(ang) * spd;
      } else {
        const ang = Math.random() * Math.PI * 2;
        const spd = Math.pow(Math.random(), 0.55) * 6.8 + 0.8;
        vx = Math.cos(ang) * spd;
        vy = Math.sin(ang) * spd;
      }
      const jitterHue = hue + (Math.random() * 26 - 13);
      sparks.push(
        new Spark(
          x,
          y,
          vx,
          vy,
          jitterHue,
          Math.random() * 1.8 + 1.1,
          0.01 + Math.random() * 0.014,
          pattern === 'heart' ? 0.04 : 0.085
        )
      );
    }

    // 限制粒子总量保证手机流畅
    if (sparks.length > 1800) {
      sparks.splice(0, sparks.length - 1800);
    }
  }

  function launchFinale() {
    for (let i = 0; i < 6; i++) {
      setTimeout(() => {
        const tx = W * (0.14 + (i / 5) * 0.72) + (Math.random() * 40 - 20);
        const ty = H * (0.18 + Math.random() * 0.28);
        launchFirework(tx, ty, i % 2 === 0 ? 'normal' : state.template === 'love' ? 'heart' : 'ring');
      }, i * 160);
    }
  }

  // 文字 / 爱心粒子聚合（放大字号与粒子亮度，确保手机竖屏和桌面端都震撼）
  function sampleTextPoints(text) {
    const off = document.createElement('canvas');
    const ow = Math.min(1100, Math.floor(W * 0.94));
    const oh = Math.max(280, Math.floor(H * 0.36));
    off.width = ow;
    off.height = oh;
    const octx = off.getContext('2d');
    octx.clearRect(0, 0, ow, oh);
    const maxByWidth = Math.floor((ow * 0.92) / Math.max(2.1, text.length * 0.62));
    const maxByHeight = Math.floor(oh * 0.78);
    const fontSize = Math.max(76, Math.min(240, maxByWidth, maxByHeight));
    octx.font = `900 ${fontSize}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
    octx.fillStyle = '#ffffff';
    octx.textAlign = 'center';
    octx.textBaseline = 'middle';
    octx.fillText(text, ow / 2, oh / 2);

    const img = octx.getImageData(0, 0, ow, oh).data;
    const pts = [];
    const step = W < 600 ? 5 : 6;
    for (let y = 0; y < oh; y += step) {
      for (let x = 0; x < ow; x += step) {
        if (img[(y * ow + x) * 4 + 3] > 120) {
          pts.push({
            tx: W / 2 - ow / 2 + x,
            ty: H * 0.45 - oh / 2 + y,
          });
        }
      }
    }
    return pts;
  }

  function sampleHeartPoints(count = 220) {
    const pts = [];
    const scale = Math.min(W, H) * 0.0155;
    for (let i = 0; i < count; i++) {
      const t = (Math.PI * 2 * i) / count;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      pts.push({
        tx: W / 2 + hx * scale,
        ty: H * 0.45 + hy * scale,
      });
    }
    return pts;
  }

  function triggerMorph(customText, durationMs = 5200) {
    let pts;
    if (state.template === 'love' && !customText) {
      pts = sampleHeartPoints(240);
      if (state.targetName) {
        pts = pts.concat(sampleTextPoints(state.targetName));
      }
    } else {
      const text = (customText || state.mainText || '2027').trim();
      pts = sampleTextPoints(text);
    }

    const palette = getPalette();
    morphParticles = pts.map((p) => {
      const startAngle = Math.random() * Math.PI * 2;
      const startRadius = Math.max(W, H) * (0.25 + Math.random() * 0.35);
      return {
        x: W / 2 + Math.cos(startAngle) * startRadius,
        y: H * 0.44 + Math.sin(startAngle) * startRadius,
        tx: p.tx,
        ty: p.ty,
        hue: palette[Math.floor(Math.random() * palette.length)],
        size: Math.random() * 1.8 + 2.0,
      };
    });
    morphActiveUntil = Date.now() + durationMs;
    playBoom(0.12);
  }

  // 照片墙卡片（直接绘制进 Canvas，确保录屏能完整导出照片与文案）
  function spawnPhotoCard() {
    if (state.template !== 'photos' || state.photos.length === 0) return;
    const item = state.photos[Math.floor(Math.random() * state.photos.length)];
    if (!item.img || !item.img.complete) return;
    const w = Math.max(118, Math.min(182, W * 0.22));
    state.floatingCards.push({
      img: item.img,
      caption: state.subText || '2027 新年快乐',
      x: W * (0.14 + Math.random() * 0.72),
      y: H + w,
      vy: 0.9 + Math.random() * 0.45,
      rot: (-10 + Math.random() * 20) * (Math.PI / 180),
      vrot: (-0.0008 + Math.random() * 0.0016),
      w,
      h: w * 0.75,
      born: Date.now(),
      life: 11000,
    });
    if (state.floatingCards.length > 8) {
      state.floatingCards.shift();
    }
  }

  function drawFloatingCards() {
    if (!state.floatingCards.length) return;
    const now = Date.now();
    ctx.globalCompositeOperation = 'source-over';
    for (let i = state.floatingCards.length - 1; i >= 0; i--) {
      const c = state.floatingCards[i];
      const age = now - c.born;
      if (age > c.life || c.y < -c.h - 80) {
        state.floatingCards.splice(i, 1);
        continue;
      }
      c.y -= c.vy;
      c.rot += c.vrot;
      const t = age / c.life;
      const alpha = t < 0.12 ? t / 0.12 : t > 0.8 ? (1 - t) / 0.2 : 1;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(0.95, alpha));
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);

      const pad = 8;
      const boxW = c.w + pad * 2;
      const boxH = c.h + pad + 26;
      ctx.fillStyle = 'rgba(255, 250, 240, 0.96)';
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 18;
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 10);
      } else {
        ctx.rect(-boxW / 2, -boxH / 2, boxW, boxH);
      }
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.drawImage(c.img, -c.w / 2, -boxH / 2 + pad, c.w, c.h);

      ctx.fillStyle = '#3a3028';
      ctx.font = '12px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.caption.slice(0, 14), 0, boxH / 2 - 12);
      ctx.restore();
    }
  }

  function drawCanvasWatermark() {
    if (state.unlocked) return;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.font = '13px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = 'rgba(255, 238, 190, 0.45)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('演示版 · 定制无水印同款', W - 18, H - 16);
    ctx.restore();
  }

  // 模板切换
  function applyTemplate(tpl) {
    state.template = tpl;
    document.querySelectorAll('[data-tpl]').forEach((el) => {
      el.classList.toggle('active', el.dataset.tpl === tpl);
    });

    photoLayer.innerHTML = '';
    state.floatingCards = [];
    tryLoadTemplateVideo(tpl);
    if (tpl === 'countdown') {
      heroBadge.textContent = '2027 跨年烟火大会';
      heroSubtitle.textContent = state.subText || '点击屏幕放烟花 · 开启手势可隔空控火';
      triggerMorph(state.mainText || '2027', 4200);
    } else if (tpl === 'photos') {
      heroBadge.textContent = '跨年回忆照片墙';
      heroSubtitle.textContent = state.photos.length
        ? '你的照片正在烟火里升空 ✨'
        : '点右下角「定制」上传 1～6 张照片即可浮现';
      if (state.photos.length) spawnPhotoCard();
      launchFinale();
    } else if (tpl === 'love') {
      heroBadge.textContent = state.targetName ? `献给 ${state.targetName} 的 2027` : '2027 爱心表白烟火';
      heroSubtitle.textContent = state.subText || '愿新的一年，所念皆所愿';
      triggerMorph('', 5200);
    }
  }

  // 实时倒计时（目标 2027-01-01 00:00:00 本地时间）
  const targetTs = new Date('2027-01-01T00:00:00').getTime();
  function updateCountdown() {
    const diff = Math.max(0, targetTs - Date.now());
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    cdHours.textContent = String(h).padStart(2, '0');
    cdMins.textContent = String(m).padStart(2, '0');
    cdSecs.textContent = String(s).padStart(2, '0');
    if (diff === 0 && !updateCountdown._done) {
      updateCountdown._done = true;
      heroBadge.textContent = '🎉 2027 新年快乐 🎉';
      triggerMorph('2027', 6500);
      launchFinale();
    }
  }

  // 模拟 5 秒倒数（方便拍抖音演示）
  function simulateFiveSecCountdown() {
    if (state.simTimer) clearInterval(state.simTimer);
    let n = 5;
    bigCount.textContent = String(n);
    bigCount.classList.remove('hidden');
    state.simTimer = setInterval(() => {
      n -= 1;
      if (n <= 0) {
        clearInterval(state.simTimer);
        state.simTimer = null;
        bigCount.classList.add('hidden');
        triggerMorph(state.template === 'love' ? '' : state.mainText || '2027', 6000);
        launchFinale();
        return;
      }
      bigCount.textContent = String(n);
      bigCount.style.animation = 'none';
      void bigCount.offsetWidth;
      bigCount.style.animation = 'pulseCount 0.9s ease-out';
    }, 1000);
  }

  // 主渲染循环
  function tick(now) {
    requestAnimationFrame(tick);

    // 若已加载 Flow/实拍背景视频，则直接绘入 Canvas（录屏也能完整带出视频底片）
    const drewVideo = drawBgVideoCover();
    if (!drewVideo) {
      // 渐变夜空尾迹
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgba(4, 6, 16, 0.22)';
      ctx.fillRect(0, 0, W, H);

      // 闪烁星空
      for (const s of stars) {
        const a = s.a * (0.65 + 0.35 * Math.sin(now * 0.002 + s.phase));
        ctx.fillStyle = `rgba(255, 248, 225, ${a})`;
        ctx.fillRect(s.x, s.y, s.r, s.r);
      }

      drawSkyline();
    }

    // 烟花高光混合
    ctx.globalCompositeOperation = 'lighter';

    for (let i = fireworks.length - 1; i >= 0; i--) {
      fireworks[i].update();
      fireworks[i].draw();
      if (!fireworks[i].alive) fireworks.splice(i, 1);
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      sparks[i].update();
      sparks[i].draw();
      if (sparks[i].alpha <= 0.02) sparks.splice(i, 1);
    }

    // 凝聚粒子
    if (morphParticles.length) {
      const fadeOut = Date.now() > morphActiveUntil;
      for (let i = morphParticles.length - 1; i >= 0; i--) {
        const p = morphParticles[i];
        p.x += (p.tx - p.x) * 0.095;
        p.y += (p.ty - p.y) * 0.095;
        if (fadeOut) {
          p.ty += 1.6;
          p.size *= 0.975;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = `hsla(${p.hue}, 100%, 76%, ${fadeOut ? 0.55 : 0.95})`;
        ctx.fill();
        if (fadeOut && p.size < 0.25) {
          morphParticles.splice(i, 1);
        }
      }
    }

    // 自动氛围烟花
    if (Math.random() < (state.template === 'love' ? 0.025 : 0.036)) {
      launchFirework(
        W * (0.12 + Math.random() * 0.76),
        H * (0.16 + Math.random() * 0.34)
      );
    }

    // 照片墙定时浮现
    if (state.template === 'photos' && state.photos.length && now - state.photoTimer > 2600) {
      state.photoTimer = now;
      spawnPhotoCard();
    }

    drawFloatingCards();
    drawHandCursor();
    drawCanvasWatermark();
  }

  // 在主画布上绘制手势实时光环（伸手即可看到跟随光点）
  function drawHandCursor() {
    if (!handCursor || Date.now() - handCursor.updatedAt > 600) return;
    const { x, y, gesture } = handCursor;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const r = gesture === 'palm' ? 42 : gesture === 'fist' ? 28 : 20;
    const color =
      gesture === 'fist'
        ? 'rgba(255, 110, 150, 0.85)'
        : gesture === 'palm'
        ? 'rgba(255, 220, 120, 0.9)'
        : 'rgba(130, 220, 255, 0.9)';
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, 'rgba(255, 255, 240, 0.95)');
    grad.addColorStop(0.4, color);
    grad.addColorStop(1, 'rgba(255, 200, 100, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.72 + Math.sin(Date.now() * 0.015) * 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 一键录制画布视频（WebM）
  function startRecording() {
    if (recorder && recorder.state === 'recording') {
      showToast('正在录制中…');
      return;
    }
    if (!canvas.captureStream || !window.MediaRecorder) {
      showToast('当前浏览器不支持直接录屏，请用系统录屏功能');
      return;
    }
    try {
      const stream = canvas.captureStream(30);
      const mimeCandidates = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
      const mime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recChunks = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) recChunks.push(e.data);
      };
      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mime || 'video/webm';
        const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(recChunks, { type: finalMime });
        if (lastRecUrl) URL.revokeObjectURL(lastRecUrl);
        lastRecUrl = URL.createObjectURL(blob);
        const filename = `2027-fireworks-${state.template}.${ext}`;

        clearInterval(recInterval);
        recBadge.classList.add('hidden');

        // 弹窗展示视频预览 + 显式保存按钮（解决手机端静默下载无提示问题）
        if (recPreviewVideo && recDownloadLink && recModal) {
          recPreviewVideo.src = lastRecUrl;
          recDownloadLink.href = lastRecUrl;
          recDownloadLink.download = filename;
          recDownloadLink.textContent = `⬇️ 保存视频（.${ext}）`;
          recModal.classList.remove('hidden');
        }
        try {
          const a = document.createElement('a');
          a.href = lastRecUrl;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
        } catch {
          // 若浏览器拦截自动下载，用户可在弹窗点按钮手动保存
        }
        showToast(`视频已生成（.${ext}），可在弹窗预览或点保存`);
      };
      recorder.start();
      recStart = Date.now();
      recBadge.classList.remove('hidden');
      recInterval = setInterval(() => {
        const sec = Math.floor((Date.now() - recStart) / 1000);
        const mm = String(Math.floor(sec / 60)).padStart(2, '0');
        const ss = String(sec % 60).padStart(2, '0');
        recText.textContent = `录制中 ${mm}:${ss}`;
      }, 300);
      drawer.classList.add('hidden');
      showToast('开始录制烟火画布，点击「停止并保存」导出');
    } catch {
      showToast('启动录制失败，请改用手机/电脑系统录屏');
    }
  }

  // 加载可选摄像头手势（固定版本 MediaPipe Hands CDN + 错误显式提示 + 多源回退）
  const MP_VERSION = '0.4.1675469240';
  const MP_BASES = [
    `https://cdn.jsdelivr.net/npm/@mediapipe/hands@${MP_VERSION}`,
    `https://unpkg.com/@mediapipe/hands@${MP_VERSION}`,
  ];
  let activeMpBase = MP_BASES[0];

  async function ensureMediaPipeLoaded() {
    if (window.Hands) return true;
    for (const base of MP_BASES) {
      const ok = await loadScript(`${base}/hands.js`);
      if (ok && window.Hands) {
        activeMpBase = base;
        return true;
      }
    }
    return false;
  }

  async function toggleGesture() {
    if (state.gestureOn) {
      stopGesture();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('当前浏览器不支持摄像头，请改用 Safari / Chrome（HTTPS）');
      return;
    }
    try {
      handsStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      camVideo.srcObject = handsStream;
      camVideo.setAttribute('playsinline', '');
      camVideo.setAttribute('muted', '');
      await new Promise((resolve) => {
        if (camVideo.readyState >= 1) return resolve();
        camVideo.onloadedmetadata = resolve;
      });
      await camVideo.play();
      camVideo.width = camVideo.videoWidth || 640;
      camVideo.height = camVideo.videoHeight || 480;

      camBox.classList.remove('hidden');
      state.gestureOn = true;
      handErrorCount = 0;
      lastGestureName = '';
      gestureLabel.textContent = '正在加载手势模型…';

      const loaded = await ensureMediaPipeLoaded();
      if (!loaded) {
        gestureLabel.textContent = '手势模型加载失败（网络受限）';
        showToast('手势模型 CDN 加载失败，请检查网络或直接点屏幕放烟花', 3200);
        return;
      }

      if (!handsDetector) {
        handsDetector = new window.Hands({
          locateFile: (file) => `${activeMpBase}/${file}`,
        });
        handsDetector.setOptions({
          maxNumHands: 1,
          modelComplexity: 0,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        handsDetector.onResults(onHandResults);
      }

      handLoopRunning = true;
      gestureLabel.textContent = '请把手伸入镜头…';
      showToast('手势已开启：张掌放烟花 / 握拳聚字 / 食指连发', 2600);
      runHandLoop();
    } catch (err) {
      stopGesture();
      const msg = err && err.name === 'NotAllowedError'
        ? '未获得摄像头权限，请在浏览器设置中允许摄像头'
        : '摄像头启动失败，已保持点击放烟花模式';
      showToast(msg, 3000);
    }
  }

  function stopGesture() {
    state.gestureOn = false;
    handLoopRunning = false;
    handCursor = null;
    if (handsStream) {
      handsStream.getTracks().forEach((t) => t.stop());
      handsStream = null;
    }
    camBox.classList.add('hidden');
  }

  async function runHandLoop() {
    if (!handLoopRunning) return;
    if (handsDetector && camVideo.readyState >= 2 && camVideo.videoWidth > 0 && !handInFlight) {
      handInFlight = true;
      try {
        await handsDetector.send({ image: camVideo });
        handErrorCount = 0;
      } catch (err) {
        handErrorCount++;
        console.warn('[Gesture] MediaPipe send error:', err);
        if (handErrorCount >= 5) {
          const reason = err && err.message ? err.message.slice(0, 24) : '浏览器限制';
          gestureLabel.textContent = `手势不可用（${reason}），请点屏幕放烟花`;
          showToast('当前浏览器手势模型运行受限，请直接点击/滑动屏幕放烟花', 3200);
          handLoopRunning = false;
          return;
        }
      } finally {
        handInFlight = false;
      }
    }
    if (handLoopRunning) requestAnimationFrame(runHandLoop);
  }

  const HAND_BONES = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17],
  ];

  function isFingerExtended(lm, tipIdx, pipIdx, mcpIdx) {
    const wrist = lm[0];
    const tipDist = Math.hypot(lm[tipIdx].x - wrist.x, lm[tipIdx].y - wrist.y);
    const pipDist = Math.hypot(lm[pipIdx].x - wrist.x, lm[pipIdx].y - wrist.y);
    const mcpDist = Math.hypot(lm[mcpIdx].x - wrist.x, lm[mcpIdx].y - wrist.y);
    return tipDist > pipDist * 1.12 && tipDist > mcpDist * 1.25;
  }

  function onHandResults(results) {
    const octx = camOverlay.getContext('2d');
    const vw = camVideo.videoWidth || 320;
    const vh = camVideo.videoHeight || 240;
    if (camOverlay.width !== vw || camOverlay.height !== vh) {
      camOverlay.width = vw;
      camOverlay.height = vh;
    }
    octx.clearRect(0, 0, vw, vh);

    if (!results.multiHandLandmarks || !results.multiHandLandmarks.length) {
      handCursor = null;
      lastGestureName = '';
      gestureLabel.textContent = '把手伸进镜头试试';
      return;
    }

    const lm = results.multiHandLandmarks[0];
    // 绘制骨架连线与关节点，方便肉眼确认追踪是否生效
    octx.strokeStyle = 'rgba(247, 210, 122, 0.72)';
    octx.lineWidth = 2;
    octx.beginPath();
    for (const [a, b] of HAND_BONES) {
      octx.moveTo(lm[a].x * vw, lm[a].y * vh);
      octx.lineTo(lm[b].x * vw, lm[b].y * vh);
    }
    octx.stroke();

    octx.fillStyle = '#fff5cf';
    for (const p of lm) {
      octx.beginPath();
      octx.arc(p.x * vw, p.y * vh, 2.8, 0, Math.PI * 2);
      octx.fill();
    }

    const indexUp = isFingerExtended(lm, 8, 6, 5);
    const middleUp = isFingerExtended(lm, 12, 10, 9);
    const ringUp = isFingerExtended(lm, 16, 14, 13);
    const pinkyUp = isFingerExtended(lm, 20, 18, 17);
    const extendedCount = [indexUp, middleUp, ringUp, pinkyUp].filter(Boolean).length;

    const now = Date.now();
    // 掌心/指尖镜像映射坐标到主画布
    const palmX = (1 - (lm[0].x + lm[9].x) * 0.5) * W;
    const palmY = ((lm[0].y + lm[9].y) * 0.5) * H * 0.75;
    const tipX = (1 - lm[8].x) * W;
    const tipY = lm[8].y * H * 0.75;

    let gesture = 'idle';
    if (extendedCount >= 3) {
      gesture = 'palm';
    } else if (extendedCount === 0) {
      gesture = 'fist';
    } else if (indexUp && !middleUp && !ringUp && !pinkyUp) {
      gesture = 'point';
    } else if (indexUp && middleUp && !ringUp && !pinkyUp) {
      gesture = 'peace';
    }

    handCursor = {
      x: gesture === 'point' ? tipX : palmX,
      y: gesture === 'point' ? tipY : palmY,
      gesture,
      updatedAt: now,
    };

    const switched = gesture !== lastGestureName;
    if (gesture === 'palm' && (switched || now - lastGestureAction > 520)) {
      lastGestureAction = now;
      lastGestureName = gesture;
      gestureLabel.textContent = '🖐 张掌 · 绽放烟花';
      launchFirework(palmX, palmY);
      launchFirework(W * (0.2 + Math.random() * 0.6), H * (0.16 + Math.random() * 0.28));
    } else if (gesture === 'fist' && switched && now - lastGestureAction > 600) {
      lastGestureAction = now;
      lastGestureName = gesture;
      gestureLabel.textContent = '✊ 握拳 · 凝聚主字（松手可重触）';
      triggerMorph(state.template === 'love' ? '' : state.mainText || '2027', 4800);
      showToast('✊ 握拳识别成功 · 粒子聚字中', 1400);
    } else if (gesture === 'fist') {
      gestureLabel.textContent = '✊ 已锁定主字（张手后可再次触发）';
    } else if (gesture === 'point' && now - lastGestureAction > 240) {
      lastGestureAction = now;
      lastGestureName = gesture;
      gestureLabel.textContent = '☝️ 食指 · 指尖连发';
      launchFirework(tipX, tipY);
    } else if (gesture === 'peace' && (switched || now - lastGestureAction > 1200)) {
      lastGestureAction = now;
      lastGestureName = gesture;
      gestureLabel.textContent = '✌️ 比耶 · 爱心齐射';
      launchFirework(palmX, palmY, 'heart');
      launchFinale();
    } else if (gesture === 'idle') {
      gestureLabel.textContent = `已识别手部（伸直 ${extendedCount} 指）`;
    }
  }

  function loadScript(src) {
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = src;
      s.crossOrigin = 'anonymous';
      s.onload = () => resolve(true);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  }

  // 一人付（opcpay）前端状态与下单逻辑（会话由服务端 HttpOnly Cookie 维护）
  async function loadPayStatus() {
    try {
      const res = await fetch('/api/pay/status', { credentials: 'same-origin' });
      const data = await res.json();
      state.payConfig = data;
      payPrice.textContent = data.price || '9.9';
      payPlanName.textContent = data.planName || '2027 跨年无水印定制包';
      if (data.error) {
        setUnlocked(false);
        payStatusLine.textContent = `支付通道暂不可用：${data.error}`;
      } else if (data.unlocked) {
        setUnlocked(true);
        payStatusLine.textContent = '已解锁无水印版，可直接录制导出！';
      } else if (data.mode === 'opcpay') {
        payStatusLine.textContent = '已连接「一人付」支付宝收款通道（实时直达）。';
      } else {
        payStatusLine.textContent = '当前为本地演示模式（未启用真实收款），点下方可体验解锁流程。';
      }
    } catch {
      setUnlocked(false);
      payStatusLine.textContent = '未连接到后端服务，当前仅限带水印预览（请运行 node server/index.js）。';
    }
  }

  function setUnlocked(val) {
    state.unlocked = Boolean(val);
    watermarkEl.classList.toggle('hidden', state.unlocked);
    const btn = document.getElementById('btnUnlock');
    btn.textContent = state.unlocked ? '✅ 已解锁' : '✨ 解锁无水印';
  }

  async function handlePayClick() {
    if (!state.pendingIdempotencyKey) {
      state.pendingIdempotencyKey =
        window.crypto && crypto.randomUUID
          ? crypto.randomUUID()
          : 'fw_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
    }
    try {
      const res = await fetch('/api/pay/create', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          template: state.template,
          idempotencyKey: state.pendingIdempotencyKey,
        }),
      });
      const data = await res.json();
      if (data.checkoutUrl || data.purchaseQrCode) {
        const payLink = data.purchaseQrCode || data.checkoutUrl;
        payDebugNote.classList.remove('hidden');
        payDebugNote.innerHTML = '';
        const tip = document.createElement('div');
        tip.textContent = '请使用手机支付宝扫码完成 ¥' + (data.price || '9.90') + ' 支付（手机端可直接点下方打开支付宝）：';
        payDebugNote.appendChild(tip);
        const link = document.createElement('a');
        link.href = payLink;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = '👉 点击打开支付宝收款页 / 二维码';
        link.style.cssText = 'display:inline-block;margin-top:8px;color:#f7d27a;font-weight:700;text-decoration:underline;';
        payDebugNote.appendChild(link);
        if (data.checkoutUrl && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
          window.location.href = data.checkoutUrl;
        } else {
          window.open(payLink, '_blank', 'noopener');
        }
        payStatusLine.textContent = '已生成真实支付宝订单，付款成功后点「我已支付，刷新权益」自动去水印！';
        return;
      }
      if (res.ok && data.unlocked && data.mode === 'demo') {
        state.pendingIdempotencyKey = '';
        setUnlocked(true);
        payModal.classList.add('hidden');
        showToast('演示模式已解锁无水印！');
        return;
      }
      // 真实模式下严格 Fail-Closed，绝不误解锁
      setUnlocked(false);
      payDebugNote.classList.remove('hidden');
      payDebugNote.textContent = data.message || '下单失败，请稍后重试或联系店主。';
    } catch {
      setUnlocked(false);
      payDebugNote.classList.remove('hidden');
      payDebugNote.textContent = '网络或后端服务异常，无法发起支付（已保持水印保护）。';
    }
  }

  // 隐蔽测试开关：连续快速点击顶部「2027 跨年烟火大会」标题 5 次（3 秒内），切换隐藏/显示水印与付费入口
  let secretTapCount = 0;
  let secretTapTimer = null;
  function handleSecretTap() {
    secretTapCount += 1;
    clearTimeout(secretTapTimer);
    secretTapTimer = setTimeout(() => {
      secretTapCount = 0;
    }, 3000);
    if (secretTapCount >= 5) {
      secretTapCount = 0;
      clearTimeout(secretTapTimer);
      const unlockBtn = document.getElementById('btnUnlock');
      const nextUnlocked = !state.unlocked;
      setUnlocked(nextUnlocked);
      if (unlockBtn) unlockBtn.classList.toggle('hidden', nextUnlocked);
      showToast(nextUnlocked ? '已临时隐藏水印与付费入口' : '已恢复水印与付费入口', 1800);
    }
  }
  heroBadge.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    ensureAudio();
    handleSecretTap();
  });

  // 事件绑定（首次点击页面任意位置自动解锁浏览器音频策略）
  document.addEventListener('pointerdown', () => ensureAudio(), { once: true });
  document.addEventListener('touchstart', () => ensureAudio(), { once: true });
  window.addEventListener('resize', resize);

  canvas.addEventListener('pointerdown', (e) => {
    ensureAudio();
    launchFirework(e.clientX, e.clientY);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons !== 1) return;
    const now = Date.now();
    if (now - state.lastLaunchTime > 180) {
      state.lastLaunchTime = now;
      launchFirework(e.clientX, e.clientY);
    }
  });

  document.querySelectorAll('[data-tpl]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ensureAudio();
      applyTemplate(btn.dataset.tpl);
    });
  });

  document.getElementById('btnGesture').addEventListener('click', toggleGesture);

  document.getElementById('btnSound').addEventListener('click', (e) => {
    ensureAudio();
    state.soundOn = !state.soundOn;
    e.currentTarget.textContent = state.soundOn ? '🔊 音效' : '🔇 音效';
    if (state.soundOn) playBoom(0.18);
  });

  document.getElementById('btnPanel').addEventListener('click', () => {
    drawer.classList.toggle('hidden');
  });

  document.getElementById('btnCloseDrawer').addEventListener('click', () => {
    drawer.classList.add('hidden');
  });

  document.getElementById('btnClean').addEventListener('click', () => {
    heroHud.classList.add('hidden');
    bottomBar.classList.add('hidden');
    drawer.classList.add('hidden');
    btnShowHud.classList.remove('hidden');
    showToast('已进入纯净录屏模式，点右下角恢复');
  });

  btnShowHud.addEventListener('click', () => {
    heroHud.classList.remove('hidden');
    bottomBar.classList.remove('hidden');
    btnShowHud.classList.add('hidden');
  });

  document.getElementById('btnUnlock').addEventListener('click', () => {
    payModal.classList.remove('hidden');
    loadPayStatus();
  });

  document.getElementById('btnClosePay').addEventListener('click', () => {
    payModal.classList.add('hidden');
  });

  document.getElementById('btnPayNow').addEventListener('click', handlePayClick);
  document.getElementById('btnCheckAccess').addEventListener('click', loadPayStatus);

  document.getElementById('btnMorphText').addEventListener('click', () => {
    ensureAudio();
    state.mainText = inputMainText.value.trim() || '2027';
    triggerMorph(state.mainText, 5200);
    drawer.classList.add('hidden');
  });

  document.getElementById('btnSimCountdown').addEventListener('click', () => {
    ensureAudio();
    drawer.classList.add('hidden');
    simulateFiveSecCountdown();
  });

  document.getElementById('btnFinale').addEventListener('click', () => {
    ensureAudio();
    drawer.classList.add('hidden');
    launchFinale();
  });

  const WISH_POOLS = {
    general: [
      '万事胜意 · 岁岁平安',
      '新年有新愿，所念皆所成',
      '2027 奔赴下一场山海与烟火',
      '平安喜乐，所得皆所期',
      '前路浩浩荡荡，万事尽可期待',
      '烟火起，照人间，举杯敬此年',
    ],
    lover: [
      '岁岁年年，烟火与你都耀眼',
      '2027 的第一份心动依然是你',
      '愿新的一年，四季都有你陪我',
      '山河远阔，唯你是我的人间烟火',
    ],
    bestie: [
      '新的一年继续一起发财一起发光',
      '愿我们永远有说走就走的底气',
      '岁岁有今朝，友谊永不散场',
      '2027 一起美美哒、开心加倍',
    ],
    family: [
      '愿家人平安顺遂，身体健康',
      '灯火可亲，家人安康就是最好的年',
      '岁岁常欢愉，万事皆顺意',
      '新的一年，少点操劳多点笑容',
    ],
    friend: [
      '祝你暴富开心，好运连连',
      '2027 一起解锁更多好风景',
      '凡是过往皆为序章，前程似锦',
      '有福同享，新一年继续相聚',
    ],
  };

  let activeRole = 'general';

  function pickWishForRole(role = activeRole) {
    const pool = WISH_POOLS[role] || WISH_POOLS.general;
    const rawName = (inputTargetName.value || '').trim();
    const candidates = pool.filter((w) => !inputSubText.value.includes(w));
    const base = candidates[Math.floor(Math.random() * candidates.length)] || pool[0];
    const finalText = rawName ? `${rawName}，${base}` : base;
    inputSubText.value = finalText.slice(0, 28);
    state.subText = inputSubText.value;
    heroSubtitle.textContent = inputSubText.value;
  }

  document.querySelectorAll('#roleChips [data-role]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeRole = btn.dataset.role || 'general';
      document.querySelectorAll('#roleChips [data-role]').forEach((el) => {
        const isActive = el === btn;
        el.classList.toggle('active', isActive);
        el.style.borderColor = isActive ? 'rgba(247,210,122,0.4)' : 'rgba(255,255,255,0.18)';
        el.style.background = isActive ? 'rgba(247,210,122,0.16)' : 'rgba(255,255,255,0.06)';
        el.style.color = isActive ? '#f7d27a' : '#f7f4eb';
      });
      pickWishForRole(activeRole);
      showToast('已按身份生成专属祝福 ✨', 1400);
    });
  });

  const btnQuickRec = document.getElementById('btnQuickRec');
  if (btnQuickRec) btnQuickRec.addEventListener('click', startRecording);

  const btnRandomWish = document.getElementById('btnRandomWish');
  if (btnRandomWish) {
    btnRandomWish.addEventListener('click', () => {
      pickWishForRole(activeRole);
      showToast('已随机切换祝福语 ✨', 1400);
    });
  }

  const btnRecLegacy = document.getElementById('btnRecord');
  if (btnRecLegacy) btnRecLegacy.addEventListener('click', startRecording);
  document.getElementById('btnStopRec').addEventListener('click', () => {
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
    }
  });
  if (btnCloseRecModal) {
    btnCloseRecModal.addEventListener('click', () => {
      recModal.classList.add('hidden');
      recPreviewVideo.pause();
    });
  }

  inputMainText.addEventListener('input', () => {
    state.mainText = inputMainText.value.trim() || '2027';
  });

  inputSubText.addEventListener('input', () => {
    state.subText = inputSubText.value.trim() || '万事胜意 · 岁岁平安';
    heroSubtitle.textContent = state.subText;
  });

  inputTargetName.addEventListener('input', () => {
    state.targetName = inputTargetName.value.trim();
    if (state.template === 'love') {
      heroBadge.textContent = state.targetName ? `献给 ${state.targetName} 的 2027` : '2027 爱心表白烟火';
    }
  });

  function renderPhotoPreview() {
    photoPreview.innerHTML = '';
    state.photos.forEach((p, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'photo-thumb';

      const img = document.createElement('img');
      img.src = p.url;
      img.alt = p.name || `照片 ${idx + 1}`;
      wrap.appendChild(img);

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'photo-del';
      del.textContent = '×';
      del.title = '移除这张照片';
      del.addEventListener('click', () => {
        URL.revokeObjectURL(p.url);
        state.photos.splice(idx, 1);
        renderPhotoPreview();
        if (state.template === 'photos') {
          heroSubtitle.textContent = state.photos.length
            ? '你的照片正在烟火里升空 ✨'
            : '点右下角「定制」上传 1～6 张照片即可浮现';
        }
      });
      wrap.appendChild(del);
      photoPreview.appendChild(wrap);
    });

    if (state.photos.length < 6) {
      const addTile = document.createElement('button');
      addTile.type = 'button';
      addTile.className = 'photo-add-tile';
      addTile.innerHTML = `＋<small>${state.photos.length}/6 添加</small>`;
      addTile.addEventListener('click', () => inputPhotos.click());
      photoPreview.appendChild(addTile);
    }
  }

  inputPhotos.addEventListener('change', () => {
    const picked = Array.from(inputPhotos.files || []);
    if (!picked.length) return;
    const remaining = 6 - state.photos.length;
    if (remaining <= 0) {
      showToast('最多上传 6 张照片，可先点右上角 × 删除再添');
      inputPhotos.value = '';
      return;
    }
    const added = picked.slice(0, remaining).map((file) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.src = url;
      return { url, name: file.name, img };
    });
    state.photos = state.photos.concat(added);
    inputPhotos.value = ''; // 清空，允许连续点击添加同/不同照片
    renderPhotoPreview();
    if (state.photos.length) {
      applyTemplate('photos');
      showToast(`已加入 ${added.length} 张（当前 ${state.photos.length}/6 张）`);
    }
  });

  const btnPickBgVideo = document.getElementById('btnPickBgVideo');
  const bgVideoFileName = document.getElementById('bgVideoFileName');
  if (btnPickBgVideo && inputBgVideo) {
    btnPickBgVideo.addEventListener('click', () => inputBgVideo.click());
  }

  if (inputBgVideo) {
    inputBgVideo.addEventListener('change', () => {
      const file = inputBgVideo.files && inputBgVideo.files[0];
      if (!file) return;
      if (state.customBgUrl) URL.revokeObjectURL(state.customBgUrl);
      state.customBgUrl = URL.createObjectURL(file);
      activateBgVideo(state.customBgUrl);
      btnClearBgVideo.classList.remove('hidden');
      if (bgVideoFileName) bgVideoFileName.textContent = `已选视频：${file.name}`;
      showToast('已载入自定义烟火视频底片，录屏将一并导出！');
    });
  }

  if (btnClearBgVideo) {
    btnClearBgVideo.addEventListener('click', () => {
      if (state.customBgUrl) URL.revokeObjectURL(state.customBgUrl);
      state.customBgUrl = '';
      state.bgVideoActive = false;
      bgVideo.removeAttribute('src');
      bgVideo.load();
      bgVideo.classList.add('hidden');
      btnClearBgVideo.classList.add('hidden');
      inputBgVideo.value = '';
      if (bgVideoFileName) bgVideoFileName.textContent = '当前使用默认模板烟火底片';
      tryLoadTemplateVideo(state.template);
      showToast('已恢复默认烟火背景');
    });
  }

  // 启动
  if (!PAYWALL_ENABLED) {
    watermarkEl.classList.add('hidden');
    const unlockBtn = document.getElementById('btnUnlock');
    if (unlockBtn) unlockBtn.classList.add('hidden');
  }
  renderPhotoPreview();
  resize();
  updateCountdown();
  setInterval(updateCountdown, 1000);
  tryLoadTemplateVideo(state.template);
  requestAnimationFrame(tick);
  triggerMorph('2027', 3800);
  launchFinale();
})();
