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
  let morphScrim = null;
  let lastShowcase = Date.now();
  let audioCtx = null;

  // ================= 视觉增强层（v2）=================
  // 思路：用「预渲染光晕精灵 + 离屏天空合成 + 显式粒子尾迹」替代 shadowBlur / 逐帧重绘星空，
  // 既不依赖昂贵的 canvas 模糊（安卓极度掉帧），又能得到电影级辉光、拖尾与层次。
  const QUALITY = (() => {
    const px = (window.innerWidth || 1024) * (window.innerHeight || 768);
    if (px < 460000) return { maxSparks: 950, trail: 7, glow: 1.0, puffs: 32 };
    if (px < 1000000) return { maxSparks: 1400, trail: 9, glow: 1.1, puffs: 40 };
    return { maxSparks: 2200, trail: 11, glow: 1.25, puffs: 48 };
  })();

  const GLOW_BUCKET = 10;
  let glowSprites = [];
  let glowWhite = null;
  let bgCanvas = null;
  let skyStars = [];
  let twinkles = [];
  let nebulas = [];
  let shootingStar = null;
  let skylineBars = [];
  let flashes = [];
  let puffs = [];
  let shake = 0;
  let PARTICLE_SCALE = 1;

  // 桌面横版专用底图（竖版 MP4 在 16:9 屏上裁切很难看，横屏改用电影感静帧 + 程序化烟花）
  const bgPoster = new Image();
  let bgPosterReady = false;
  bgPoster.onload = () => {
    bgPosterReady = true;
    if (W >= H * 1.02) buildBackdrop();
  };
  bgPoster.src = './bg/desktop-2027.jpg';

  function makeGlowSprite(hue) {
    const S = 96;
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.16, `hsla(${hue},100%,92%,0.95)`);
    grd.addColorStop(0.36, `hsla(${hue},100%,70%,0.42)`);
    grd.addColorStop(0.64, `hsla(${hue},100%,58%,0.13)`);
    grd.addColorStop(1, `hsla(${hue},100%,52%,0)`);
    g.fillStyle = grd;
    g.fillRect(0, 0, S, S);
    return c;
  }

  function buildGlowSprites() {
    glowSprites = [];
    for (let h = 0; h < 360; h += GLOW_BUCKET) glowSprites.push(makeGlowSprite(h));
    glowWhite = makeGlowSprite(50);
  }

  function spriteForHue(hue) {
    if (!glowSprites.length) return glowWhite;
    const h = ((hue % 360) + 360) % 360;
    return glowSprites[Math.min(glowSprites.length - 1, Math.round(h / GLOW_BUCKET))];
  }

  function drawGlow(x, y, hue, radius, alpha) {
    if (alpha <= 0.003 || radius <= 0.2) return;
    const s = spriteForHue(hue) || glowWhite;
    ctx.globalAlpha = alpha > 1 ? 1 : alpha;
    ctx.drawImage(s, x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = 1;
  }

  // ---------- 离屏天空（天空渐变 / 星云 / 静态星空 / 城市天际线 / 水面）----------
  function initStars() {
    skyStars = [];
    twinkles = [];
    const count = Math.min(240, Math.floor((W * H) / 5200));
    for (let i = 0; i < count; i++) {
      const star = {
        x: Math.random() * W,
        y: Math.random() * H * 0.8,
        r: 0.4 + Math.random() * 1.3,
        a: 0.18 + Math.random() * 0.6,
        tint: Math.random() < 0.22 ? 200 : Math.random() < 0.3 ? 40 : 0,
      };
      skyStars.push(star);
      if (i % 6 === 0) {
        twinkles.push({ x: star.x, y: star.y, r: star.r, ph: Math.random() * Math.PI * 2, sp: 0.5 + Math.random() });
      }
    }
  }

  function initSkyline() {
    skylineBars = [];
    let x = -20;
    const baseH = H * 0.84;
    while (x < W + 40) {
      const bw = 22 + Math.random() * 46;
      const bh = 26 + Math.random() * (H * 0.14);
      const isTower = Math.random() < 0.14;
      skylineBars.push({
        x,
        w: bw,
        h: isTower ? bh + H * 0.08 : bh,
        tower: isTower,
        winSeed: Math.random() * 100,
      });
      x += bw - 2;
    }
    state.skyline = skylineBars;
  }

  function drawPosterBackdrop(g) {
    const iw = bgPoster.naturalWidth || 1920;
    const ih = bgPoster.naturalHeight || 1080;
    const s = Math.max(W / iw, H / ih) * 1.05;
    const dw = iw * s;
    const dh = ih * s;
    g.drawImage(bgPoster, (W - dw) / 2, (H - dh) * 0.48, dw, dh);

    const top = g.createLinearGradient(0, 0, 0, H * 0.44);
    top.addColorStop(0, 'rgba(3,5,12,0.74)');
    top.addColorStop(1, 'rgba(3,5,12,0)');
    g.fillStyle = top;
    g.fillRect(0, 0, W, H * 0.44);

    const bottom = g.createLinearGradient(0, H * 0.52, 0, H);
    bottom.addColorStop(0, 'rgba(3,5,12,0)');
    bottom.addColorStop(1, 'rgba(2,3,8,0.92)');
    g.fillStyle = bottom;
    g.fillRect(0, H * 0.52, W, H * 0.48);

    const vig = g.createRadialGradient(
      W * 0.5, H * 0.48, Math.min(W, H) * 0.28,
      W * 0.5, H * 0.48, Math.max(W, H) * 0.74
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.56)');
    g.fillStyle = vig;
    g.fillRect(0, 0, W, H);
  }

  function buildBackdrop() {
    if (!W || !H) return;
    const warm = state.template === 'love' ? '255,96,142' : state.template === 'photos' ? '255,176,92' : '255,178,96';
    const cool = state.template === 'love' ? '140,90,255' : '96,124,255';
    bgCanvas = document.createElement('canvas');
    bgCanvas.width = Math.max(1, Math.floor(W * DPR));
    bgCanvas.height = Math.max(1, Math.floor(H * DPR));
    const g = bgCanvas.getContext('2d');
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    const horizonY = H * 0.84;

    // 横屏且有静帧底图：走电影感照片底
    if (W >= H * 1.02 && bgPosterReady) {
      drawPosterBackdrop(g);
      return;
    }

    // 夜空渐变（顶部近黑 → 地平线带紫橙）
    const sky = g.createLinearGradient(0, 0, 0, horizonY);
    sky.addColorStop(0, '#04060f');
    sky.addColorStop(0.35, '#070a1c');
    sky.addColorStop(0.68, '#0d0d24');
    sky.addColorStop(0.9, '#16112c');
    sky.addColorStop(1, '#221634');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, horizonY + 2);

    // 星云/银河雾带
    nebulas = [];
    for (let i = 0; i < 5; i++) {
      const cx = ((i + 0.5) / 5) * W + (Math.random() * 60 - 30);
      const cy = H * (0.08 + Math.random() * 0.3);
      const r = Math.max(W, H) * (0.2 + Math.random() * 0.16);
      const tint = i % 2 === 0 ? cool : warm;
      const rg = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, `rgba(${tint},0.085)`);
      rg.addColorStop(0.5, `rgba(${tint},0.035)`);
      rg.addColorStop(1, `rgba(${tint},0)`);
      g.fillStyle = rg;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
      nebulas.push({ x: cx, y: cy, r });
    }

    // 静态星点（闪烁星另由 drawTwinkles 实时绘制）
    for (const s of skyStars) {
      if (twinkles.some((t) => t.x === s.x && t.y === s.y)) continue;
      g.fillStyle = s.tint
        ? `hsla(${s.tint}, 70%, 88%, ${s.a})`
        : `rgba(255,248,232,${s.a})`;
      g.beginPath();
      g.arc(s.x, s.y, s.r * 0.62, 0, Math.PI * 2);
      g.fill();
    }

    // 地平线暖雾
    const haze = g.createLinearGradient(0, horizonY - 260, 0, horizonY + 30);
    haze.addColorStop(0, `rgba(${warm},0)`);
    haze.addColorStop(0.62, `rgba(${warm},0.055)`);
    haze.addColorStop(1, `rgba(${warm},0.2)`);
    g.fillStyle = haze;
    g.fillRect(0, horizonY - 260, W, 290);

    // 城市天际线（带窗灯与轮廓层次）
    for (const b of skylineBars) {
      const top = horizonY - b.h;
      const bodyGrad = g.createLinearGradient(0, top, 0, horizonY);
      bodyGrad.addColorStop(0, 'rgba(9,12,26,0.98)');
      bodyGrad.addColorStop(1, 'rgba(3,5,12,1)');
      g.fillStyle = bodyGrad;
      g.fillRect(b.x, top, b.w, b.h + 2);
      if (b.tower) {
        g.fillRect(b.x + b.w * 0.46, top - 34, Math.max(1.6, b.w * 0.08), 34);
        g.fillStyle = 'rgba(255,120,110,0.85)';
        g.fillRect(b.x + b.w * 0.46, top - 36, Math.max(1.6, b.w * 0.08), 2.4);
      }
      // 窗灯：稀疏暖光，越靠上越暗
      for (let wy = top + 9; wy < horizonY - 10; wy += 11) {
        for (let wx = b.x + 5; wx < b.x + b.w - 6; wx += 9) {
          const rnd = Math.sin(wx * 12.7 + wy * 7.3 + b.winSeed);
          if (rnd > 0.72) {
            const depth = 1 - (horizonY - wy) / b.h;
            g.fillStyle = rnd > 0.94 ? `rgba(255,236,190,${0.42 + depth * 0.4})` : `rgba(255,214,150,${0.16 + depth * 0.22})`;
            g.fillRect(wx, wy, 1.8, 2.6);
          }
        }
      }
    }

    // 湖面：与地平线暖光对应的镜面反射
    const water = g.createLinearGradient(0, horizonY, 0, H);
    water.addColorStop(0, '#0a0d1e');
    water.addColorStop(0.35, '#05070f');
    water.addColorStop(1, '#010206');
    g.fillStyle = water;
    g.fillRect(0, horizonY, W, H - horizonY);

    const refl = g.createLinearGradient(0, horizonY, 0, H);
    refl.addColorStop(0, `rgba(${warm},0.16)`);
    refl.addColorStop(0.4, `rgba(${warm},0.05)`);
    refl.addColorStop(1, `rgba(${warm},0)`);
    g.fillStyle = refl;
    g.fillRect(W * 0.18, horizonY, W * 0.64, H - horizonY);

    // 水面波光
    for (let i = 0; i < 18; i++) {
      const ry = horizonY + 6 + i * ((H - horizonY) / 18);
      const rw = W * (0.3 - i * 0.013);
      g.fillStyle = `rgba(255,208,140,${0.05 - i * 0.0022})`;
      g.fillRect(W / 2 - rw / 2 + Math.sin(i * 1.7) * 22, ry, Math.max(30, rw), 1.2);
    }
  }

  function drawTwinkles(now) {
    ctx.globalCompositeOperation = 'lighter';
    for (const t of twinkles) {
      const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(now * 0.0016 * t.sp + t.ph));
      drawGlow(t.x, t.y, 48, t.r * 4.2, a * 0.38);
    }
    // 偶尔一颗流星
    if (!shootingStar && Math.random() < 0.0016) {
      shootingStar = {
        x: Math.random() * W * 0.7,
        y: Math.random() * H * 0.25,
        vx: 6 + Math.random() * 4,
        vy: 2 + Math.random() * 1.6,
        life: 1,
      };
    }
    if (shootingStar) {
      const s = shootingStar;
      s.x += s.vx;
      s.y += s.vy;
      s.life -= 0.012;
      if (s.life <= 0 || s.x > W + 60 || s.y > H * 0.5) {
        shootingStar = null;
      } else {
        ctx.globalAlpha = Math.max(0, s.life) * 0.8;
        ctx.strokeStyle = 'rgba(220,232,255,0.9)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.lineTo(s.x - s.vx * 7, s.y - s.vy * 7);
        ctx.stroke();
        drawGlow(s.x, s.y, 40, 7, Math.max(0, s.life) * 0.9);
        ctx.globalAlpha = 1;
      }
    }
  }

  // ---------- 爆炸闪光 / 烟尘 ----------
  function addFlash(x, y, hue, power) {
    flashes.push({ x, y, hue, t: 0, life: 24 + Math.random() * 10, power: power || 1 });
    if (flashes.length > 20) flashes.shift();
  }

  function addPuffs(x, y, hue) {
    const n = 3;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.3 + Math.random() * 0.9;
      puffs.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 0.2,
        r: (52 + Math.random() * 46) * PARTICLE_SCALE,
        t: 0,
        life: 70 + Math.random() * 55,
        hue,
      });
    }
    if (puffs.length > 24) puffs.splice(0, puffs.length - 24);
  }

  function drawFlashes() {
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.t += 1;
      const p = f.t / f.life;
      if (p >= 1) {
        flashes.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - p, 2.4);
      // 爆点核心强光 + 一层大范围暖光把天空"点亮"，真实烟花在夜里就是这个效果
      drawGlow(f.x, f.y, f.hue, (26 + ease * 120 * f.power) * PARTICLE_SCALE, (1 - p) * 0.55 * f.power);
      drawGlow(f.x, f.y, 42, (110 + ease * 330 * f.power) * PARTICLE_SCALE, (1 - p) * 0.09 * f.power);
    }
  }

  function drawPuffs() {
    if (!puffs.length) return;
    ctx.globalCompositeOperation = 'source-over';
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.t += 1;
      const k = p.t / p.life;
      if (k >= 1) {
        puffs.splice(i, 1);
        continue;
      }
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.985;
      p.vy = p.vy * 0.985 - 0.005;
      p.r *= 1.006;
      const a = 0.075 * (1 - k) * Math.min(1, k * 6);
      const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      grd.addColorStop(0, `hsla(${p.hue}, 30%, 66%, ${a})`);
      grd.addColorStop(0.55, `hsla(228, 26%, 46%, ${a * 0.6})`);
      grd.addColorStop(1, 'hsla(228, 26%, 30%, 0)');
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
  }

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
    // 大屏按面积等比放大粒子，避免 2K 屏上烟花变成一团小芝麻
    PARTICLE_SCALE = Math.max(0.9, Math.min(1.9, Math.sqrt((W * H) / (1440 * 900))));
    if (!glowSprites.length) buildGlowSprites();
    initStars();
    initSkyline();
    buildBackdrop();
  }

  // 底片延后加载：首屏先出静帧天空与粒子字，视频等首帧稳定后再拉，避免抢带宽拖慢首屏
  let videoLoadTimer = null;
  function tryLoadTemplateVideo(tpl, delayMs) {
    if (videoLoadTimer) {
      clearTimeout(videoLoadTimer);
      videoLoadTimer = null;
    }
    const run = () => {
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
    };
    const wait = delayMs != null ? delayMs : 1100;
    if (wait > 0) {
      bgVideo.classList.add('hidden');
      videoLoadTimer = setTimeout(() => {
        videoLoadTimer = null;
        run();
      }, wait);
    } else {
      run();
    }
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
    // 桌面横屏用静帧底图时，不再叠加竖版视频（否则会出现生硬的竖条裁切）
    if (W >= H * 1.02 && bgPosterReady) return false;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    const isPortrait = H >= W * 1.02;
    if (isPortrait) {
      // 手机竖屏：直接铺满，裁切最少（底片本身就是 9:16）
      const scale = Math.max(W / vw, H / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      ctx.drawImage(bgVideo, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } else {
      // 横屏但静帧未就绪时的兜底：暗色氛围底 + 居中完整画面
      const cover = Math.max(W / vw, H / vh);
      ctx.globalAlpha = 0.42;
      ctx.drawImage(bgVideo, (W - vw * cover) / 2, (H - vh * cover) / 2, vw * cover, vh * cover);
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(3, 5, 12, 0.5)';
      ctx.fillRect(0, 0, W, H);

      const fit = Math.min(W / vw, H / vh) * 1.02;
      const dw = vw * fit;
      const dh = vh * fit;
      const dx = (W - dw) / 2;
      const dy = (H - dh) * 0.5;
      ctx.drawImage(bgVideo, dx, dy, dw, dh);

      // 两侧羽化，避免出现生硬的矩形边界
      const feather = Math.max(60, dw * 0.12);
      const left = ctx.createLinearGradient(dx - feather, 0, dx + feather, 0);
      left.addColorStop(0, 'rgba(3, 5, 12, 0.92)');
      left.addColorStop(1, 'rgba(3, 5, 12, 0)');
      ctx.fillStyle = left;
      ctx.fillRect(dx - feather, 0, feather * 2, H);
      const right = ctx.createLinearGradient(dx + dw - feather, 0, dx + dw + feather, 0);
      right.addColorStop(0, 'rgba(3, 5, 12, 0)');
      right.addColorStop(1, 'rgba(3, 5, 12, 0.92)');
      ctx.fillStyle = right;
      ctx.fillRect(dx + dw - feather, 0, feather * 2, H);

      // 上下压暗，给标题与倒计时留出可读区域
      const topFade = ctx.createLinearGradient(0, 0, 0, H * 0.34);
      topFade.addColorStop(0, 'rgba(3, 5, 12, 0.78)');
      topFade.addColorStop(1, 'rgba(3, 5, 12, 0)');
      ctx.fillStyle = topFade;
      ctx.fillRect(0, 0, W, H * 0.34);
      const bottomFade = ctx.createLinearGradient(0, H * 0.72, 0, H);
      bottomFade.addColorStop(0, 'rgba(3, 5, 12, 0)');
      bottomFade.addColorStop(1, 'rgba(3, 5, 12, 0.86)');
      ctx.fillStyle = bottomFade;
      ctx.fillRect(0, H * 0.72, W, H * 0.28);
    }

    // 压暗一层薄雾让粒子和文字更清晰（视频底片本身较亮）
    ctx.fillStyle = 'rgba(4, 6, 16, 0.14)';
    ctx.fillRect(0, 0, W, H);
    return true;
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

  // 配色方案（随模板切换）：保持「暖金为主、少量冷色点缀」，避免变成彩色纸屑
  function getPalette() {
    if (state.template === 'love') {
      return [340, 348, 8, 320, 300, 42];
    }
    if (state.template === 'photos') {
      return [40, 46, 28, 340, 200];
    }
    return [42, 34, 24, 12, 48, 55];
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
      if (this.trail.length > 12) this.trail.shift();

      this.x += this.vx;
      this.y += this.vy;
      this.vx *= 0.992;
      this.vy *= 0.992;

      // 升空尾迹撒火星：真实礼花弹上升时是"带颗粒的火焰尾巴"
      if (sparks.length < QUALITY.maxSparks && Math.random() < 0.55) {
        sparks.push(
          new Spark(this.x, this.y, (Math.random() - 0.5) * 1.2, Math.random() * 1.1 + 0.4, 38 + Math.random() * 12, {
            size: 0.8 + Math.random() * 0.7,
            decay: 0.03 + Math.random() * 0.02,
            gravity: 0.02,
            drag: 0.97,
            len: 4,
            twinkle: true,
          })
        );
      }

      const dist = Math.hypot(this.tx - this.x, this.ty - this.y);
      if (dist < 18 || this.y <= this.ty || (this.age = (this.age || 0) + 1) > 150) {
        this.alive = false;
        explode(this.tx, this.ty, this.hue, this.pattern);
      }
    }

    draw() {
      // 尾焰：由弱到强的光点串，比单根直线更有速度感
      const n = this.trail.length;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const p = this.trail[i];
        drawGlow(p[0], p[1], this.hue, (1.4 + t * 5.2) * QUALITY.glow * PARTICLE_SCALE, 0.05 + t * 0.22);
      }
      drawGlow(this.x, this.y, this.hue, 11 * QUALITY.glow * PARTICLE_SCALE, 0.9);
      drawGlow(this.x, this.y, 50, 3.6 * PARTICLE_SCALE, 1);
    }
  }

  class Spark {
    constructor(x, y, vx, vy, hue, opts = {}) {
      this.x = x;
      this.y = y;
      this.vx = vx;
      this.vy = vy;
      this.hue = hue;
      this.size = (opts.size != null ? opts.size : 1.1 + Math.random() * 1.7) * PARTICLE_SCALE;
      this.life = 1;
      this.decay = opts.decay != null ? opts.decay : 0.009 + Math.random() * 0.01;
      this.gravity = opts.gravity != null ? opts.gravity : 0.05;
      this.drag = opts.drag != null ? opts.drag : 0.976;
      this.twinkle = !!opts.twinkle;
      this.seed = Math.random() * 1000;
      this.len = Math.max(4, Math.min(16, opts.len != null ? opts.len : QUALITY.trail));
      this.hxs = new Float32Array(this.len);
      this.hys = new Float32Array(this.len);
      this.hxs.fill(x);
      this.hys.fill(y);
      this.head = 0;
    }

    update() {
      this.head = (this.head + 1) % this.len;
      this.hxs[this.head] = this.x;
      this.hys[this.head] = this.y;
      this.vx *= this.drag;
      this.vy *= this.drag;
      this.vy += this.gravity;
      this.x += this.vx;
      this.y += this.vy;
      this.life -= this.decay;
    }

    draw(now) {
      if (this.life <= 0.012) return;
      const a = Math.min(1, this.life);
      const tw = this.twinkle ? 0.62 + 0.38 * Math.abs(Math.sin(now * 0.028 + this.seed)) : 1;
      const len = this.len;
      const hx = this.hxs;
      const hy = this.hys;
      const head = this.head;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // 尾迹只取最近一小段：整段轨迹都发亮会让爆炸变成"蒲公英伞骨"
      const near = Math.max(2, Math.min(len - 1, Math.round(len * 0.45)));

      // 远端细尾：只提供一点方向感，几乎不发光
      let idx = (head + near) % len;
      ctx.beginPath();
      ctx.moveTo(hx[idx], hy[idx]);
      for (let i = near + 1; i < len; i++) {
        idx = (head + i) % len;
        ctx.lineTo(hx[idx], hy[idx]);
      }
      ctx.strokeStyle = `hsla(${this.hue}, 100%, 58%, ${0.13 * a * tw})`;
      ctx.lineWidth = Math.max(0.8, this.size * 0.9);
      ctx.stroke();

      // 近端亮芯：粗一些、亮一些，形成「头亮尾淡」的流星感
      ctx.beginPath();
      idx = (head + near) % len;
      ctx.moveTo(hx[idx], hy[idx]);
      for (let i = near - 1; i >= 1; i--) {
        idx = (head + i) % len;
        ctx.lineTo(hx[idx], hy[idx]);
      }
      ctx.lineTo(this.x, this.y);
      ctx.strokeStyle = `hsla(${this.hue}, 100%, 76%, ${0.5 * a * tw})`;
      ctx.lineWidth = Math.max(0.9, this.size * 1.45);
      ctx.stroke();

      // 初段白热核心 → 逐渐转为纯色，颜色过渡更像真实燃烧剂
      const hot = Math.max(0, 1 - (1 - this.life) / 0.3);
      if (hot > 0.02) drawGlow(this.x, this.y, 48, this.size * 2.2 * QUALITY.glow, hot * 0.55 * a);
      drawGlow(this.x, this.y, this.hue, this.size * 2.6 * QUALITY.glow, 0.85 * a * tw);
    }
  }

  function pickPattern() {
    const r = Math.random();
    if (state.template === 'love') {
      if (r < 0.4) return 'heart';
      if (r < 0.58) return 'chrysanthemum';
      if (r < 0.74) return 'ring';
      if (r < 0.88) return 'willow';
      return 'peony';
    }
    if (r < 0.3) return 'peony';
    if (r < 0.48) return 'chrysanthemum';
    if (r < 0.62) return 'ring';
    if (r < 0.74) return 'willow';
    if (r < 0.84) return 'crackle';
    if (r < 0.93) return 'double';
    return 'palm';
  }

  function launchFirework(tx, ty, pattern) {
    const palette = getPalette();
    if (pattern === 'double') {
      // 双色双响：两发错时升空、落点相邻，很像大型礼花弹
      const hueA = palette[Math.floor(Math.random() * palette.length)];
      fireworks.push(new Rocket(W * (0.18 + Math.random() * 0.64), H + 8, tx - 28, ty - 16, hueA, 'ring'));
      fireworks.push(new Rocket(W * (0.18 + Math.random() * 0.64), H + 8, tx + 28, ty + 18, (hueA + 150) % 360, 'ring'));
      return;
    }
    const hue = palette[Math.floor(Math.random() * palette.length)];
    const sx = W * (0.18 + Math.random() * 0.64);
    fireworks.push(new Rocket(sx, H + 8, tx, ty, hue, pattern || pickPattern()));
  }

  function explode(x, y, hue, pattern = 'peony') {
    const cap = QUALITY.maxSparks;
    addFlash(x, y, hue, pattern === 'palm' ? 1.3 : pattern === 'crackle' ? 0.8 : 1);
    addPuffs(x, y, hue);
    shake = Math.min(10, shake + (pattern === 'palm' ? 5.5 : 3.2));
    playBoom(pattern === 'palm' ? 0.2 : 0.15);

    const push = (vx, vy, opt) => {
      if (sparks.length >= cap) return;
      const o = opt || {};
      const base = o.hue != null ? o.hue : hue;
      const s = PARTICLE_SCALE;
      sparks.push(new Spark(x, y, vx * s, vy * s, base + (Math.random() * 14 - 7), o));
    };
    const TAU = Math.PI * 2;

    switch (pattern) {
      case 'heart': {
        const n = Math.round(96 * (cap > 1400 ? 1 : 0.8));
        for (let i = 0; i < n; i++) {
          const t = (TAU * i) / n;
          const hx = 16 * Math.pow(Math.sin(t), 3);
          const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
          const sc = 0.3 + Math.random() * 0.06;
          push(hx * sc, hy * sc, {
            hue: 340 + Math.random() * 16,
            size: 1.4 + Math.random() * 1.3,
            decay: 0.0068,
            gravity: 0.038,
            drag: 0.986,
            len: 7,
          });
        }
        break;
      }
      case 'ring': {
        const n = Math.round(84 * (cap > 1400 ? 1 : 0.85));
        const tilt = 0.5 + Math.random() * 0.22;
        for (let i = 0; i < n; i++) {
          const ang = (TAU * i) / n;
          const spd = 5 + Math.random() * 0.6;
          push(Math.cos(ang) * spd, Math.sin(ang) * spd * tilt, {
            size: 1.3 + Math.random(),
            decay: 0.009,
            gravity: 0.05,
            drag: 0.977,
            len: 6,
          });
        }
        break;
      }
      case 'chrysanthemum': {
        const n = Math.round(110 * (cap > 1400 ? 1 : 0.85));
        for (let i = 0; i < n; i++) {
          const ang = (TAU * i) / n + (Math.random() - 0.5) * 0.05;
          const spd = 4.4 + Math.random() * 1.9;
          push(Math.cos(ang) * spd, Math.sin(ang) * spd, {
            size: 1.2 + Math.random() * 1.2,
            decay: 0.0058,
            gravity: 0.052,
            drag: 0.984,
            len: 9,
          });
        }
        break;
      }
      case 'willow': {
        const n = Math.round(78 * (cap > 1400 ? 1 : 0.8));
        for (let i = 0; i < n; i++) {
          const ang = Math.random() * TAU;
          const spd = 2.8 + Math.pow(Math.random(), 0.6) * 2.4;
          push(Math.cos(ang) * spd, Math.sin(ang) * spd, {
            size: 1 + Math.random() * 0.9,
            decay: 0.0042,
            gravity: 0.075,
            drag: 0.972,
            len: 11,
            twinkle: true,
          });
        }
        break;
      }
      case 'crackle': {
        const n = Math.round(120 * (cap > 1400 ? 1 : 0.75));
        for (let i = 0; i < n; i++) {
          const ang = Math.random() * TAU;
          const spd = Math.pow(Math.random(), 0.5) * 6.4;
          push(Math.cos(ang) * spd, Math.sin(ang) * spd, {
            size: 0.9 + Math.random() * 0.8,
            decay: 0.02 + Math.random() * 0.02,
            gravity: 0.06,
            drag: 0.97,
            len: 4,
            twinkle: true,
          });
        }
        break;
      }
      case 'palm': {
        const branches = 14;
        for (let b = 0; b < branches; b++) {
          const ang = (TAU * b) / branches + (Math.random() - 0.5) * 0.12;
          for (let k = 0; k < 4; k++) {
            const spd = 2.4 + k * 1.1 + Math.random() * 0.3;
            push(Math.cos(ang) * spd, Math.sin(ang) * spd - 0.6, {
              hue: 38 + Math.random() * 14,
              size: 1.8 + Math.random() * 1.2,
              decay: 0.0065,
              gravity: 0.06,
              drag: 0.982,
              len: 10,
            });
          }
        }
        break;
      }
      default: {
        // 牡丹：外层大球 + 内层高温金核，层次更足
        const n = Math.round(120 * (cap > 1400 ? 1 : 0.8));
        for (let i = 0; i < n; i++) {
          const ang = Math.random() * TAU;
          const spd = Math.pow(Math.random(), 0.5) * 6.6 + 0.7;
          push(Math.cos(ang) * spd, Math.sin(ang) * spd, {
            size: 1.1 + Math.random() * 1.6,
            decay: 0.0075 + Math.random() * 0.008,
            gravity: 0.055,
            drag: 0.978,
            len: 7,
          });
        }
        for (let i = 0; i < 34; i++) {
          const ang = Math.random() * TAU;
          const spd = Math.pow(Math.random(), 0.7) * 2.6 + 0.3;
          push(Math.cos(ang) * spd, Math.sin(ang) * spd, {
            hue: 44,
            size: 1.4 + Math.random() * 1.2,
            decay: 0.012,
            gravity: 0.04,
            drag: 0.97,
            len: 6,
          });
        }
      }
    }

    // 通用核心余烬：慢速高温小团，让爆心"站得住"，不像空心伞骨
    const cores = Math.round(26 * (cap > 1400 ? 1 : 0.8));
    for (let i = 0; i < cores; i++) {
      const ang = Math.random() * TAU;
      const spd = Math.pow(Math.random(), 1.7) * 2.3;
      push(Math.cos(ang) * spd, Math.sin(ang) * spd, {
        hue: 42 + Math.random() * 10,
        size: 2.1 + Math.random() * 1.5,
        decay: 0.015 + Math.random() * 0.012,
        gravity: 0.05,
        drag: 0.974,
        len: 5,
        twinkle: true,
      });
    }
  }

  function launchFinale() {
    const shots = 9;
    for (let i = 0; i < shots; i++) {
      setTimeout(() => {
        const tx = W * (0.1 + (i / (shots - 1)) * 0.8) + (Math.random() * 46 - 23);
        const ty = H * (0.14 + Math.random() * 0.32);
        const p = i % 3 === 0 ? 'palm' : i % 3 === 1 ? (state.template === 'love' ? 'heart' : 'chrysanthemum') : 'peony';
        launchFirework(tx, ty, p);
      }, i * 150);
    }
    setTimeout(() => {
      launchFirework(W * 0.5, H * 0.24, state.template === 'love' ? 'heart' : 'double');
    }, 980);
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
    const step = W < 600 ? 4 : 5;
    const centerY = W > H ? H * 0.36 : H * 0.44;
    for (let y = 0; y < oh; y += step) {
      for (let x = 0; x < ow; x += step) {
        if (img[(y * ow + x) * 4 + 3] > 120) {
          pts.push({
            tx: W / 2 - ow / 2 + x,
            ty: centerY - oh / 2 + y,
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
    // 主字用「暖金 → 玫金」横向渐变取色：整块字牌有色温变化，但仍是一体暖调
    const coolHue = state.template === 'love' ? 330 : state.template === 'photos' ? 46 : 45;
    const warmHue = state.template === 'love' ? 358 : state.template === 'photos' ? 8 : 14;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.tx < minX) minX = p.tx;
      if (p.tx > maxX) maxX = p.tx;
      if (p.ty < minY) minY = p.ty;
      if (p.ty > maxY) maxY = p.ty;
    }
    const span = Math.max(1, maxX - minX);

    morphParticles = pts.map((p) => {
      const startAngle = Math.random() * Math.PI * 2;
      const startRadius = Math.max(W, H) * (0.22 + Math.random() * 0.3);
      const t = (p.tx - minX) / span;
      const useGradient = Math.random() < 0.78;
      const hue = useGradient
        ? coolHue + (warmHue - coolHue) * t + (Math.random() * 10 - 5)
        : palette[Math.floor(Math.random() * palette.length)];
      return {
        x: W / 2 + Math.cos(startAngle) * startRadius,
        y: (minY + maxY) / 2 + Math.sin(startAngle) * startRadius,
        tx: p.tx,
        ty: p.ty,
        hue,
        size: 1.9 + Math.random() * 1.7,
        k: 0.1 + Math.random() * 0.05,
        ph: Math.random() * Math.PI * 2,
        sw: 0.5 + Math.random() * 1.4,
      };
    });
    morphActiveUntil = Date.now() + durationMs;
    // 字牌背后压一层暗色柔光，保证"2027"在亮城市上依然读得清
    morphScrim = {
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      rx: (maxX - minX) * 0.62,
      ry: (maxY - minY) * 0.78,
      start: Date.now(),
      until: morphActiveUntil,
    };
    playBoom(0.12);
    // 起燃：沿字身撒一圈火屑，文字像被“点亮”而不是硬贴上去
    for (let i = 0; i < pts.length; i += 7) {
      const p = pts[i];
      if (sparks.length >= QUALITY.maxSparks) break;
      sparks.push(
        new Spark(p.tx, p.ty, (Math.random() - 0.5) * 1.7, -0.2 + Math.random() * 1.4, warmHue + (Math.random() * 16 - 8), {
          size: 0.9 + Math.random() * 0.9,
          decay: 0.016,
          gravity: 0.03,
          drag: 0.96,
          len: 5,
          twinkle: true,
        })
      );
    }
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
    buildBackdrop();
    tryLoadTemplateVideo(tpl, 260);
    if (tpl === 'countdown') {
      heroBadge.textContent = '2027 跨年烟火大会';
      heroSubtitle.textContent = state.subText || '点击屏幕放烟花 · 开启手势可隔空控火';
      triggerMorph(state.mainText || '2027', 1e9);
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
      triggerMorph('', 1e9);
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
  // 字牌暗底：椭圆的暗色柔光，只压"2027"身后那一小块，字亮背景不抢
  function drawMorphScrim(now) {
    if (!morphScrim) return;
    const el = now - morphScrim.start;
    const remain = morphScrim.until - now;
    if (remain < -700) {
      morphScrim = null;
      return;
    }
    const fadeIn = Math.min(1, el / 650);
    const fadeOut = remain < 0 ? Math.max(0, 1 + remain / 700) : 1;
    const a = 0.52 * fadeIn * fadeOut;
    if (a <= 0.004) return;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.translate(morphScrim.x, morphScrim.y);
    ctx.scale(1, morphScrim.ry / Math.max(1, morphScrim.rx));
    const r = morphScrim.rx;
    const grd = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    grd.addColorStop(0, `rgba(6, 10, 22, ${a})`);
    grd.addColorStop(0.62, `rgba(6, 10, 22, ${a * 0.72})`);
    grd.addColorStop(1, 'rgba(6, 10, 22, 0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 氛围烟花落点：避开主字所在的中央区域，字是主角，烟花给两侧和远处补光
  function ambientSpot() {
    const r = Math.random();
    if (r < 0.34) return [W * (0.06 + Math.random() * 0.16), H * (0.12 + Math.random() * 0.3)];
    if (r < 0.68) return [W * (0.78 + Math.random() * 0.16), H * (0.12 + Math.random() * 0.3)];
    if (r < 0.84) return [W * (0.3 + Math.random() * 0.4), H * (0.05 + Math.random() * 0.07)];
    return [W * (0.2 + Math.random() * 0.6), H * (0.08 + Math.random() * 0.06)];
  }

  function tick(now) {
    requestAnimationFrame(tick);

    // 若已加载 Flow/实拍背景视频，则直接绘入 Canvas（录屏也能完整带出视频底片）
    const drewVideo = drawBgVideoCover();

    ctx.save();
    // 爆炸镜头震动（幅度极小，只做“体感”不加噪）
    if (shake > 0.25) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }

    if (!drewVideo) {
      // 离屏天空一次性合成，每帧整屏贴回：画面干净、无残影，还能保留上一帧的光迹层
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      if (bgCanvas) ctx.drawImage(bgCanvas, 0, 0, W, H);
      drawTwinkles(now);
    }

    // 字牌暗底（在粒子之下、背景之上）
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    drawMorphScrim(now);

    // 烟尘铺在粒子下层（source-over），给爆点一点空气感又不糊住高光
    ctx.globalCompositeOperation = 'source-over';
    drawPuffs();

    // 烟花高光混合
    ctx.globalCompositeOperation = 'lighter';

    for (let i = fireworks.length - 1; i >= 0; i--) {
      fireworks[i].update();
      fireworks[i].draw();
      if (!fireworks[i].alive) fireworks.splice(i, 1);
    }

    drawFlashes();

    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.update();
      s.draw(now);
      if (s.life <= 0.01 || s.y > H + 60) sparks.splice(i, 1);
    }

    // 凝聚粒子（带呼吸闪烁与轻微漂浮，避免“死板圆点阵”）
    if (morphParticles.length) {
      const fadeOut = Date.now() > morphActiveUntil;
      for (let i = morphParticles.length - 1; i >= 0; i--) {
        const p = morphParticles[i];
        p.x += (p.tx - p.x) * p.k;
        p.y += (p.ty - p.y) * p.k;
        if (fadeOut) {
          p.ty += 1.7;
          p.size *= 0.972;
        }
        const sx = Math.sin(now * 0.0026 + p.ph) * p.sw;
        const sy = Math.cos(now * 0.0022 + p.ph) * p.sw * 0.7;
        const flick = 0.78 + 0.22 * Math.sin(now * 0.004 + p.ph * 2.3);
        drawGlow(p.x + sx, p.y + sy, p.hue, p.size * 3.4, (fadeOut ? 0.5 : 1) * flick);
        drawGlow(p.x + sx, p.y + sy, 46, p.size * 1.15, (fadeOut ? 0.3 : 0.6) * flick);
        if (fadeOut && p.size < 0.3) morphParticles.splice(i, 1);
      }
    }

    ctx.restore();
    if (shake > 0.25) shake *= 0.88;
    else shake = 0;

    // 自动氛围烟花（落点避开主字，保证字永远读得清）
    if (Math.random() < (state.template === 'love' ? 0.035 : 0.05)) {
      const spot = ambientSpot();
      launchFirework(spot[0], spot[1]);
    }

    // 照片墙定时浮现
    if (state.template === 'photos' && state.photos.length && now - state.photoTimer > 2600) {
      state.photoTimer = now;
      spawnPhotoCard();
    }

    drawFloatingCards();
    drawHandCursor();
    drawCanvasWatermark();

    // 照片墙模式没有主字，画面空了就补一轮齐射
    if (state.template === 'photos' && !morphParticles.length && now - lastShowcase > 7000) {
      lastShowcase = now;
      launchFinale();
    }
  }

  // 在主画布上绘制手势实时光环（伸手即可看到跟随光点）
  function drawHandCursor() {
    if (!handCursor || Date.now() - handCursor.updatedAt > 600) return;
    const { x, y, gesture } = handCursor;
    const hue = gesture === 'fist' ? 342 : gesture === 'palm' ? 44 : 196;
    const r = gesture === 'palm' ? 42 : gesture === 'fist' ? 30 : 22;
    const t = Date.now() * 0.0009;
    ctx.globalCompositeOperation = 'lighter';
    drawGlow(x, y, hue, r * 1.35, 0.45);
    drawGlow(x, y, 50, r * 0.32, 0.9);
    ctx.strokeStyle = `hsla(${hue}, 100%, 78%, 1)`;
    for (let i = 0; i < 2; i++) {
      const p = (t + i * 0.5) % 1;
      ctx.globalAlpha = (1 - p) * 0.55;
      ctx.lineWidth = 2 - p;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.55 + p * r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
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
    // 同源本地优先：模型与 wasm 已随站点发布，国内访问不再依赖 jsdelivr/unpkg
    './vendor/hands',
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
      tryLoadTemplateVideo(state.template, 200);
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
  // 调试钩子：便于自动化验收渲染状态（不影响正常使用）
  window.__fwStats = () => ({
    morph: morphParticles.length,
    sparks: sparks.length,
    rockets: fireworks.length,
    flashes: flashes.length,
    puffs: puffs.length,
    scale: PARTICLE_SCALE,
  });
  updateCountdown();
  setInterval(updateCountdown, 1000);
  tryLoadTemplateVideo(state.template, 1200);
  requestAnimationFrame(tick);

  // 开场编排：落到"两侧点亮 + 主字常驻"，主字不跟齐射抢同一块天空
  function sideBurst() {
    const left = Math.random() < 0.5;
    launchFirework(W * (left ? 0.13 + Math.random() * 0.07 : 0.8 + Math.random() * 0.07), H * (0.16 + Math.random() * 0.12));
  }
  window.__fwSideBurst = sideBurst;
  setTimeout(() => triggerMorph('2027', 1e9), 240);
  setTimeout(sideBurst, 60);
  setTimeout(sideBurst, 620);
  setTimeout(sideBurst, 1280);
})();
