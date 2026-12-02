/* ============================================================
   PROTOCOLO DOOMSDAY — motor de la invitación
   ============================================================ */
(() => {
  'use strict';

  const C = window.CONFIG;
  const SOUND = !!C.efectos; // solo efectos sintéticos; la música y los audios tienen su propia configuración
  const qs = new URLSearchParams(location.search);
  const GIVEN = (qs.get('n') || C.nombre || '').trim();   // nombre del link (?n=) o de config
  const NAME = GIVEN || 'Tú';
  const FROM = (qs.get('de') || C.deParte || '').trim();
  const START_SCENE = Math.max(0, Math.min(6, parseInt(qs.get('escena') || '0', 10) || 0));

  const $ = (s) => document.querySelector(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const easeIn = (k) => k * k * k;
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);
  const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* iOS no vibra */ } };
  const restartClass = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

  const app = $('#app');
  const rotor = $('#rotor');

  /* ============================================================
     MODO HORIZONTAL
     Si el celular está vertical (iPhone o rotación bloqueada),
     giramos el escenario 90° para que se vea en horizontal igual.
     ============================================================ */
  let ROT = false, LW = 0, LH = 0;
  function applyLayout() {
    const w = window.innerWidth, h = window.innerHeight;
    ROT = h > w;
    document.documentElement.classList.toggle('rot', ROT);
    LW = ROT ? h : w;
    LH = ROT ? w : h;
    rotor.style.width = LW + 'px';
    rotor.style.height = LH + 'px';
  }
  applyLayout();
  window.addEventListener('resize', applyLayout);
  window.addEventListener('orientationchange', () => setTimeout(applyLayout, 250));

  function toLocal(x, y) { return ROT ? { x: y, y: LH - x } : { x, y }; }
  function rectLocal(el) {
    const r = el.getBoundingClientRect();
    const a = toLocal(r.left, r.top), b = toLocal(r.right, r.bottom);
    const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y);
    const width = Math.abs(b.x - a.x), height = Math.abs(b.y - a.y);
    return { left, top, width, height, right: left + width, bottom: top + height };
  }

  /* ============================================================
     MEDIOS
     ============================================================ */
  const vCaida = $('#vCaida');
  const vMano = $('#vMano');
  const vBoton = $('#vBoton');
  const vCiclope = $('#vCiclope');
  const imgDoom = $('#imgDoom');
  const exposureEl = $('#exposure');
  const blackout = $('#blackout');
  if (C.imagenDoom) imgDoom.src = C.imagenDoom;

  function makeAudio(src, loop = false) {
    const a = new Audio();
    if (src) { a.src = src; a.preload = 'auto'; a.loop = loop; }
    else a.dataset.failed = '1';
    a.addEventListener('error', () => { a.dataset.failed = '1'; });
    return a;
  }
  const musica = makeAudio(C.musica, true);              // parte de Doom: habla → decisión → Cíclope
  const musicaBoleto = makeAudio(C.musicaBoleto, true);  // boleto → contador (no se detiene)
  const entrada = makeAudio(C.musicaEntrada);
  const voz = makeAudio(C.vozDoom);
  if (!C.sonidoVideos) [vCaida, vMano, vCiclope].forEach((v) => { v.muted = true; v.defaultMuted = true; });

  // bucles sin cortes (motor de audio del navegador): se usa para el sonido original del contador
  let actx = null;
  function audioCtx() {
    if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); }
    if (actx && actx.state === 'suspended') actx.resume();
    return actx;
  }
  async function playLoop(url, vol = 1, fadeMs = 2000) {
    const c = audioCtx();
    if (!c || !url) return null;
    try {
      const data = await fetch(url).then((r) => r.arrayBuffer());
      const buf = await new Promise((res, rej) => c.decodeAudioData(data, res, rej));
      const src = c.createBufferSource();
      src.buffer = buf; src.loop = true;
      src.loopStart = 0.03; src.loopEnd = buf.duration - 0.03; // evita el relleno del códec en los bordes
      const g = c.createGain();
      g.gain.setValueAtTime(0, c.currentTime);
      g.gain.linearRampToValueAtTime(vol, c.currentTime + fadeMs / 1000);
      src.connect(g); g.connect(c.destination);
      src.start(0, 0.03);
      return { src, gain: g };
    } catch (e) { return null; }
  }

  let musicStarted = false;
  let musicRaised = false; // Lana Del Rey ya subió a volumen pleno
  function startMusic(fadeMs = 3500, vol = C.volumenMusica ?? 0.45) {
    if (musicStarted || musica.dataset.failed) return;
    musicStarted = true;
    musica.volume = 0;
    const p = musica.play();
    if (p) p.then(() => fadeAudio(musica, vol, fadeMs)).catch(() => { musicStarted = false; });
  }

  // música del boleto y del contador: entra con el boleto y sigue sin detenerse
  let boletoStarted = false;
  function startBoletoMusic(fadeMs = 3000) {
    if (boletoStarted) return;
    // sin música aparte para el boleto: Lana Del Rey sigue y vuelve a su volumen completo
    if (!C.musicaBoleto || musicaBoleto.dataset.failed) {
      boletoStarted = true;
      if (!musicStarted) startMusic(fadeMs);
      else {
        if (musica.paused) musica.play().catch(() => {});
        fadeAudio(musica, C.volumenMusica ?? 0.85, fadeMs);
      }
      return;
    }
    boletoStarted = true;
    // la música de la parte de Doom se retira
    if (!musica.paused) {
      fadeAudio(musica, 0, 1500);
      setTimeout(() => { if (musica.volume < 0.02) musica.pause(); }, 1700);
    }
    musicaBoleto.volume = 0;
    const p = musicaBoleto.play();
    if (p) p.then(() => fadeAudio(musicaBoleto, C.volumenBoleto ?? 0.85, fadeMs)).catch(() => { boletoStarted = false; });
  }

  // audio propio de Cíclope (independiente del interruptor general de sonido)
  const audCiclope = new Audio();
  if (C.audioCiclope) { audCiclope.src = C.audioCiclope; audCiclope.preload = 'auto'; }
  else audCiclope.dataset.failed = '1';
  audCiclope.addEventListener('error', () => { audCiclope.dataset.failed = '1'; });
  function playCiclopeAudio(from = 0) {
    if (audCiclope.dataset.failed) return;
    try { audCiclope.currentTime = from; } catch (e) { /* nada */ }
    audCiclope.volume = 1;
    const p = audCiclope.play(); if (p) p.catch(() => {});
  }

  // punto (% del cuadro de un video/imagen) → px dentro del elemento, respetando object-fit: cover
  function mediaPoint(el, pt) {
    const W = el.clientWidth, H = el.clientHeight;
    const vw = el.videoWidth || el.naturalWidth || 1920, vh = el.videoHeight || el.naturalHeight || 800;
    const s = Math.max(W / vw, H / vh);
    return { x: (W - vw * s) / 2 + (pt.x / 100) * vw * s, y: (H - vh * s) / 2 + (pt.y / 100) * vh * s };
  }

  function unlock(m) {
    try {
      const p = m.play();
      if (p) p.then(() => { m.pause(); m.currentTime = 0; })
        .catch((err) => { if (err && err.name === 'NotSupportedError') m.dataset.failed = '1'; });
    } catch (e) { /* nada */ }
  }
  function mediaOk(m, timeout = 8000) {
    return new Promise((res) => {
      if (m.dataset.failed || m.error || m.networkState === 3) return res(false);
      if (m.readyState >= 1) return res(true);
      let t;
      const done = (ok) => { clearTimeout(t); m.removeEventListener('loadedmetadata', onOk); m.removeEventListener('error', onErr); res(ok); };
      const onOk = () => done(true);
      const onErr = () => { m.dataset.failed = '1'; done(false); };
      m.addEventListener('loadedmetadata', onOk);
      m.addEventListener('error', onErr);
      t = setTimeout(() => done(m.readyState >= 1), timeout);
      if (m.networkState === 0) m.load();
    });
  }
  function imgOk(img) {
    return new Promise((res) => {
      if (!img.getAttribute('src')) return res(false);
      if (img.complete) return res(img.naturalWidth > 0);
      img.addEventListener('load', () => res(true), { once: true });
      img.addEventListener('error', () => res(false), { once: true });
    });
  }
  function ended(v) {
    return new Promise((res) => {
      if (v.ended) return res();
      const safety = setTimeout(res, ((v.duration || 10) + 2) * 1000);
      v.addEventListener('ended', () => { clearTimeout(safety); res(); }, { once: true });
    });
  }
  async function playVideo(v) {
    try { await v.play(); return true; }
    catch (e) {
      v.muted = true;
      try { await v.play(); return true; } catch (e2) { return false; }
    }
  }
  function playAudio(a, volume = 1) {
    if (a.dataset.failed) return;
    a.volume = volume;
    const p = a.play(); if (p) p.catch(() => {});
  }
  function fadeAudio(a, to, ms = 800) {
    if (a.dataset.failed || a.paused) return;
    const from = a.volume, t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      a.volume = clamp(from + (to - from) * k, 0, 1);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ============================================================
     SONIDO (desactivado mientras config.sonido = false)
     ============================================================ */
  const SFX = {
    ctx: null,
    init() {
      if (!SOUND) return;
      if (this.ctx) { this.ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this.ctx = new AC());
      this.out = ctx.createGain(); this.out.gain.value = 0.85;
      const comp = ctx.createDynamicsCompressor();
      this.out.connect(comp); comp.connect(ctx.destination);
      const sr = ctx.sampleRate, len = sr * 2;
      this.brown = ctx.createBuffer(1, len, sr);
      const b = this.brown.getChannelData(0);
      let l = 0;
      for (let i = 0; i < len; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = l * 3.5; }
      ctx.resume();
    },
    impact(v = 1) {
      if (!this.ctx) return;
      const c = this.ctx, t = c.currentTime;
      const s = c.createBufferSource(); s.buffer = this.brown; s.loop = true;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
      const g = c.createGain();
      s.connect(f); f.connect(g); g.connect(this.out);
      g.gain.setValueAtTime(v * 1.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.9);
      s.start(t); s.stop(t + 2);
    },
  };

  /* ============================================================
     CÁMARA Y LUZ (efectos de cine)
     ============================================================ */
  // sacudida de cámara física: suma de senos con caída exponencial (no saltos aleatorios)
  function cameraShake(el, { amp = 10, dur = 900, rot = 0.35, scale = 1.05 } = {}) {
    const t0 = performance.now();
    const s = [rand(0, 50), rand(0, 50), rand(0, 50)];
    return new Promise((res) => {
      const f = (now) => {
        const k = (now - t0) / dur;
        if (k >= 1) { el.style.transform = ''; res(); return; }
        const d = Math.exp(-3.2 * k) * (1 - k);
        const t = (now - t0) / 1000;
        const x = (Math.sin(t * 43 + s[0]) * 0.6 + Math.sin(t * 79 + s[1]) * 0.4) * amp * d;
        const y = (Math.sin(t * 51 + s[1]) * 0.6 + Math.sin(t * 93 + s[2]) * 0.4) * amp * d;
        const r = Math.sin(t * 37 + s[2]) * rot * d;
        el.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${r.toFixed(3)}deg) scale(${scale})`;
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
  }

  // golpe de luz (sobreexposición breve del propio video)
  function exposurePulse(el, peak = 1.8, dur = 550) {
    const t0 = performance.now();
    const f = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const b = 1 + (peak - 1) * Math.pow(1 - k, 2.2);
      const c = 1 + 0.12 * (1 - k);
      el.style.filter = k < 1 ? `brightness(${b.toFixed(3)}) contrast(${c.toFixed(3)})` : '';
      if (k < 1) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }

  function fadeTo(opacity, ms) {
    blackout.style.transition = `opacity ${ms}ms ease`;
    blackout.style.opacity = opacity;
    return sleep(ms);
  }
  const fadeToBlack = (ms = 700) => fadeTo(1, ms);
  const fadeFromBlack = (ms = 900) => fadeTo(0, ms);

  /* ============================================================
     PARTÍCULAS REALISTAS (brasas, humo, polvo)
     ============================================================ */
  // textura de humo con ruido fractal (jirones irregulares, como humo real), generada una vez
  function makeSmoke(rgb) {
    const S = 128;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const x = c.getContext('2d');
    const img = x.createImageData(S, S);
    const octs = [[3, 0.5], [6, 0.26], [12, 0.15], [24, 0.09]].map(([n, w]) => ({
      n, w, g: Array.from({ length: (n + 1) * (n + 1) }, Math.random),
    }));
    const sm = (t) => t * t * (3 - 2 * t);
    const [R, G, B] = rgb.split(',').map(Number);
    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        let v = 0;
        for (const o of octs) {
          const fx = (px / S) * o.n, fy = (py / S) * o.n;
          const ix = fx | 0, iy = fy | 0, tx = sm(fx - ix), ty = sm(fy - iy), row = o.n + 1;
          const a = o.g[iy * row + ix], b = o.g[iy * row + ix + 1], cc = o.g[(iy + 1) * row + ix], d = o.g[(iy + 1) * row + ix + 1];
          const top = a + (b - a) * tx, bot = cc + (d - cc) * tx;
          v += (top + (bot - top) * ty) * o.w;
        }
        const dx = (px - S / 2) / (S / 2), dy = (py - S / 2) / (S / 2);
        const fall = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy));
        const al = clamp((v - 0.32) * 2.1, 0, 1) * fall * fall;
        const i = (py * S + px) * 4;
        img.data[i] = R; img.data[i + 1] = G; img.data[i + 2] = B; img.data[i + 3] = al * 200;
      }
    }
    x.putImageData(img, 0, 0);
    return c;
  }
  const SMOKE_WARM = makeSmoke('92,78,66');
  const SMOKE_DARK = makeSmoke('44,40,38');
  const SMOKE_LIGHT = makeSmoke('138,136,130');
  const SMOKE_GREEN = makeSmoke('64,140,84');
  const SMOKE_LIT = makeSmoke('150,185,155');   // humo iluminado por la luz verde (inicio)
  const SMOKE_PALE = makeSmoke('185,195,185');
  const EMBER_COLORS = ['255,176,80', '255,128,40', '255,208,130', '255,96,30'];
  const GREEN_SPARKS = ['120,255,160', '60,255,130', '190,255,210'];

  function FX(canvas) {
    const ctx = canvas.getContext('2d');
    const parts = [];
    let running = false, last = 0;
    const api = { parts, ctx, extra: null, W: 0, H: 0 };
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    api.resize = () => {
      api.W = canvas.clientWidth; api.H = canvas.clientHeight;
      canvas.width = Math.max(1, Math.round(api.W * dpr));
      canvas.height = Math.max(1, Math.round(api.H * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    api.resize();
    window.addEventListener('resize', api.resize);

    function step(p, dt) {
      if (p.delay > 0) { p.delay -= dt; p.life += dt; return false; }
      if (p.turb) p.vx += Math.sin(p.life * 2.7 + p.ph) * p.turb * dt;
      p.vy += (p.g || 0) * dt;
      if (p.drag) { const d = Math.pow(p.drag, dt * 60); p.vx *= d; p.vy *= d; }
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.t === 'smoke') { p.s += (p.gr || 0) * dt; p.rot += (p.vr || 0) * dt; }
      if (p.t === 'petal' || p.t === 'heart') p.rot += (p.vr || 0) * dt;
      return true;
    }

    function draw(p) {
      const k = p.life / p.max; // 1 → 0
      switch (p.t) {
        case 'ember': {
          // brasa: punto incandescente diminuto con estela de movimiento y brillo difuso
          const flick = 0.55 + 0.45 * Math.abs(Math.sin(p.life * 19 + p.ph) * Math.sin(p.life * 5.3 + p.ph * 2));
          const a = Math.min(1, k * 2.5) * flick * (p.b || 1);
          ctx.globalCompositeOperation = 'lighter';
          const hr = p.s * 3.2;
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, hr);
          g.addColorStop(0, `rgba(${p.c},${0.28 * a})`);
          g.addColorStop(1, `rgba(${p.c},0)`);
          ctx.globalAlpha = 1;
          ctx.fillStyle = g;
          ctx.fillRect(p.x - hr, p.y - hr, hr * 2, hr * 2);
          ctx.globalAlpha = a;
          ctx.strokeStyle = `rgb(${p.c})`;
          ctx.lineWidth = p.s * 0.65; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.stroke();
          break;
        }
        case 'smoke': {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = p.a * Math.sin(Math.PI * Math.min(1, (1 - k) * 1.4 + 0.05)) * Math.min(1, k * 3);
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.drawImage(p.sprite, -p.s / 2, -p.s / 2, p.s, p.s);
          ctx.restore();
          break;
        }
        case 'grain': {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = Math.min(1, k * 1.6);
          ctx.fillStyle = `rgb(${p.c})`;
          ctx.fillRect(p.x, p.y, p.s, p.s);
          break;
        }
        case 'petal': {
          // pétalo de rosa que gira al caer (se vuelve ceniza cuando Doom intercepta)
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = Math.min(1, k * 3) * (p.a || 0.9);
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.scale(1, 0.4 + 0.6 * Math.abs(Math.cos(p.rot * 1.3)));
          const s = p.s;
          const gr = ctx.createRadialGradient(-s * 0.2, -s * 0.3, 0, 0, 0, s * 1.1);
          gr.addColorStop(0, p.ash ? '#4a4a46' : '#fff0f5');
          gr.addColorStop(1, p.ash ? '#1c1c1a' : p.c);
          ctx.fillStyle = gr;
          ctx.beginPath();
          ctx.moveTo(0, -s);
          ctx.bezierCurveTo(s * 0.95, -s * 0.6, s * 0.7, s * 0.85, 0, s);
          ctx.bezierCurveTo(-s * 0.7, s * 0.85, -s * 0.95, -s * 0.6, 0, -s);
          ctx.fill();
          ctx.restore();
          break;
        }
        case 'heart': {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = Math.min(1, k * 2.5) * (p.a || 0.55);
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot * 0.15);
          const s = p.s;
          ctx.fillStyle = p.ash ? '#2a2a28' : p.c;
          ctx.beginPath();
          ctx.moveTo(0, s * 0.35);
          ctx.bezierCurveTo(-s * 1.1, -s * 0.35, -s * 0.45, -s * 1.05, 0, -s * 0.45);
          ctx.bezierCurveTo(s * 0.45, -s * 1.05, s * 1.1, -s * 0.35, 0, s * 0.35);
          ctx.fill();
          ctx.restore();
          break;
        }
      }
    }

    function frame(now) {
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
      last = now;
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, api.W, api.H);
      if (api.extra) { ctx.save(); api.extra(ctx, now, dt); ctx.restore(); }
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.life -= dt;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        if (step(p, dt)) draw(p);
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      if (parts.length || api.extra) requestAnimationFrame(frame);
      else { running = false; ctx.clearRect(0, 0, api.W, api.H); }
    }
    api.kick = () => { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } };
    api.add = (p) => { p.max = p.life; p.ph = p.ph ?? rand(0, 6.28); parts.push(p); api.kick(); };
    return api;
  }

  function ember(fx, x, y, o = {}) {
    fx.add({
      t: 'ember', x, y,
      vx: rand(...(o.vx || [-40, 40])), vy: rand(...(o.vy || [-120, -30])),
      g: o.g ?? -25, drag: o.drag ?? 0.985, turb: rand(20, 70),
      // la mayoría diminutas y tenues, unas pocas grandes y brillantes (como en una toma real)
      s: Math.random() < 0.85 ? rand(...(o.s || [0.5, 1.3])) : rand(1.4, 2.2),
      b: rand(0.45, 1), c: o.c ? pick(o.c) : pick(EMBER_COLORS), life: rand(...(o.life || [1.4, 3.2])),
    });
  }

  const fxCaida = FX($('#fxCaida'));
  const fxDecision = FX($('#fxDecision'));
  const fxGlass = FX($('#fxGlass'));
  const fxBeam = FX($('#fxBeam'));

  function smokePuff(fx, x, y, o = {}) {
    const n = o.n ?? 6;
    for (let i = 0; i < n; i++) {
      fx.add({
        t: 'smoke', x: x + rand(-(o.spread ?? 14), o.spread ?? 14), y: y + rand(-(o.spread ?? 14) / 2, (o.spread ?? 14) / 2),
        vx: rand(...(o.vx || [-22, 22])), vy: rand(...(o.vy || [-34, -8])), drag: 0.975,
        s: rand(...(o.size || [34, 70])), gr: rand(...(o.grow || [26, 60])), rot: rand(0, 6.28), vr: rand(-0.6, 0.6),
        a: rand(...(o.a || [0.22, 0.4])), sprite: o.sprite || SMOKE_LIGHT, life: rand(...(o.life || [0.9, 1.7])),
      });
    }
  }
  const fxBlast = FX($('#fxBlast'));
  const fxTicket = FX($('#fxTicket'));

  /* ============================================================
     UTILIDADES DE ESCENA
     ============================================================ */
  function show(id) {
    document.querySelectorAll('.scene').forEach((s) => s.classList.toggle('active', s.id === id));
  }

  let lastSyllable = 0;
  async function typeInto(el, html, { speed = 55, cursor = true, speak = false } = {}) {
    const tokens = html.match(/<[^>]+>|&[a-z#0-9]+;|[^<&]|&/gi) || [];
    let out = '';
    for (const tk of tokens) {
      out += tk;
      if (tk[0] === '<') continue;
      // Doom "pronuncia" por sílabas (no por letra): como mucho una apertura cada ~0.3 s,
      // así la boca se mueve pausada; las comas y puntos la cierran
      if (speak) {
        const now = performance.now();
        if (/[.,…¿?¡!]/.test(tk)) speakTarget = 0;
        else if (/[aeiouáéíóú]/i.test(tk) && now - lastSyllable > 300) { speakTarget = rand(0.65, 1); lastSyllable = now; }
      }
      // envuelto en un solo bloque: en una caja flexible se perderían los espacios junto a <b>
      el.innerHTML = '<span>' + out + (cursor ? '<span class="cursor"></span>' : '') + '</span>';
      await sleep(tk === '.' || tk === ',' ? speed * 2.5 : speed);
    }
    el.innerHTML = '<span>' + out + '</span>';
  }
  const dialogLine = (s) => s.replace('{n}', `<b>${esc(NAME)}</b>`);

  async function goFullscreen() {
    if (!matchMedia('(pointer: coarse)').matches) return;
    const el = document.documentElement;
    const fn = el.requestFullscreen || el.webkitRequestFullscreen;
    if (fn) { try { await fn.call(el, { navigationUI: 'hide' }); } catch (e) { /* iPhone no lo permite */ } }
    try { if (screen.orientation && screen.orientation.lock) await screen.orientation.lock('landscape'); } catch (e) { /* no soportado */ }
    applyLayout();
  }
  async function keepAwake() {
    try { if ('wakeLock' in navigator) await navigator.wakeLock.request('screen'); } catch (e) { /* nada */ }
  }

  /* ============================================================
     INICIO · transmisión entrante (emblema 3D, humo, estática, radio)
     ============================================================ */
  const gate = $('#gate');
  // logo oficial en el inicio (si falla, se usa el escudo 3D)
  const useLogo = !!C.logoInicio;
  if (useLogo) {
    const li = $('#gLogoImg');
    li.addEventListener('error', () => { gate.classList.remove('has-logo'); startCrest(); });
    li.src = C.logoInicio;
    gate.classList.add('has-logo');
  }
  const gateMark = () => (gate.classList.contains('has-logo') ? $('#gLogo') : $('#emblem'));
  const radio = makeAudio(C.radio);
  // ruta absoluta: dentro de una variable CSS una ruta relativa se resolvería desde css/
  gate.style.setProperty('--emblem', `url("${new URL(C.logoLatveria || 'assets/img/latveria.svg', location.href).href}")`);

  // grosor del emblema: capas apiladas en profundidad (metal extruido)
  (function buildEmblem() {
    const e3d = $('#emblem3d');
    const n = 14;
    for (let i = 1; i <= n; i++) {
      const l = document.createElement('div');
      l.className = 'em-layer';
      l.style.setProperty('--z', (-i * 0.9).toFixed(1) + 'px');
      const v = Math.round(lerp(40, 10, i / n));
      l.style.setProperty('--c', `rgb(${v},${v + 4},${v})`);
      e3d.insertBefore(l, e3d.firstChild);
    }
  })();

  /* ---------- logo propio (ej. Latveria) → mapa de alturas para el metal 3D ---------- */
  // canal R = altura (relieve), canal A = silueta. Acepta PNG transparente o imagen con fondo liso.
  function logoHeightMap(img, S) {
    const c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d');
    const k = Math.min((S * 0.94) / img.naturalWidth, (S * 0.94) / img.naturalHeight);
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    x.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
    const d = x.getImageData(0, 0, S, S), p = d.data;
    const lum = (i) => (p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114) / 255;
    let transp = 0;
    for (let i = 3; i < p.length; i += 64) if (p[i] < 250) transp++;
    const hasAlpha = transp > p.length / 64 * 0.05;
    // sin transparencia: el fondo es el color de las esquinas
    const bg = hasAlpha ? 0 : (lum(0) + lum((S - 1) * 4) + lum((S * (S - 1)) * 4) + lum((S * S - 1) * 4)) / 4;
    for (let i = 0; i < p.length; i += 4) {
      const L = lum(i);
      const a = hasAlpha ? p[i + 3] / 255 : clamp((Math.abs(L - bg) - 0.08) * 4, 0, 1);
      const hgt = a * (0.55 + 0.45 * (hasAlpha ? L : Math.abs(L - bg)));
      const v = Math.round(hgt * 255);
      p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = Math.round(a * 255);
    }
    x.putImageData(d, 0, 0);
    if ('filter' in CanvasRenderingContext2D.prototype) {
      const b = document.createElement('canvas'); b.width = b.height = S;
      const bx = b.getContext('2d'); bx.filter = 'blur(2.4px)'; bx.drawImage(c, 0, 0);
      return { canvas: b, hasAlpha };
    }
    return { canvas: c, hasAlpha };
  }
  function loadImage(src) {
    return new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  }

  /* ---------- escudo de Doom en metal 3D (relieve + iluminación real en WebGL) ---------- */
  // mapa de alturas del escudo (blanco = alto, negro = bajo): aro con remaches, disco estriado e insignia
  function crestHeightMap(S) {
    const c = document.createElement('canvas'); c.width = c.height = S;
    const x = c.getContext('2d'); const C = S / 2;
    const g = (v) => { const k = Math.round(v * 255); return `rgb(${k},${k},${k})`; };
    const disc = (r, fill) => { x.fillStyle = fill; x.beginPath(); x.arc(C, C, r, 0, 7); x.fill(); };
    x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
    const rim = x.createRadialGradient(C, C, C * 0.8, C, C, C * 0.985);
    rim.addColorStop(0, g(0.55)); rim.addColorStop(0.35, g(0.8)); rim.addColorStop(0.75, g(0.75)); rim.addColorStop(1, g(0.42));
    disc(C * 0.985, rim);
    disc(C * 0.8, g(0.34));                                   // canal entre aro y disco
    x.save(); x.beginPath(); x.arc(C, C, C * 0.765, 0, 7); x.clip();
    x.fillStyle = g(0.52); x.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += S * 0.028) { x.fillStyle = g(0.45); x.fillRect(0, y, S, S * 0.01); }  // estrías
    x.fillStyle = g(0.4); [-0.3, 0.3].forEach((k) => x.fillRect(C + k * C - S * 0.004, 0, S * 0.008, S)); // costuras
    x.restore();
    for (let i = 0; i < 14; i++) {                            // remaches abombados
      const a = (i / 14) * Math.PI * 2 - Math.PI / 2;
      const rx = C + Math.cos(a) * C * 0.89, ry = C + Math.sin(a) * C * 0.89, rr = C * 0.052;
      const rg = x.createRadialGradient(rx - rr * 0.25, ry - rr * 0.25, 0, rx, ry, rr);
      rg.addColorStop(0, g(1)); rg.addColorStop(0.7, g(0.86)); rg.addColorStop(1, g(0.7));
      x.fillStyle = rg; x.beginPath(); x.arc(rx, ry, rr, 0, 7); x.fill();
    }
    // insignia del medallón: placa rectangular con marco y barra vertical que baja
    const fw = C * 0.66, fh = C * 0.42, fy = C - C * 0.5, t = C * 0.08;
    x.fillStyle = g(0.62);                                    // placa hundida dentro del marco
    x.fillRect(C - fw / 2, fy, fw, fh);
    x.fillStyle = g(0.9);                                     // marco en relieve
    x.fillRect(C - fw / 2, fy, fw, t); x.fillRect(C - fw / 2, fy + fh - t, fw, t);
    x.fillRect(C - fw / 2, fy, t, fh); x.fillRect(C + fw / 2 - t, fy, t, fh);
    const bw = C * 0.15;                                      // barra vertical
    x.fillRect(C - bw / 2, fy + fh - t, bw, C * 0.98);
    x.fillStyle = g(0.74);                                    // ranuras horizontales en la placa
    for (let k = 1; k < 4; k++) x.fillRect(C - fw / 2 + t, fy + (fh / 4) * k - C * 0.012, fw - 2 * t, C * 0.024);
    // biselado suave de los bordes
    if ('filter' in CanvasRenderingContext2D.prototype) {
      const b = document.createElement('canvas'); b.width = b.height = S;
      const bx = b.getContext('2d'); bx.filter = 'blur(2.2px)'; bx.drawImage(c, 0, 0);
      return b;
    }
    return c;
  }

  const CREST_FS = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
  uniform sampler2D uH;
  uniform float uTexel, uAngY, uAngX, uTime, uGlitch, uShape;
  varying vec2 vUv;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1.,0.)), u.x), mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), u.x), u.y); }
  float H(vec2 p){ return texture2D(uH, p).r; }
  void main(){
    vec2 p = vUv, c = p - .5;
    float r = length(c) * 2.;
    // silueta: círculo del medallón, o la del logo propio (canal alfa)
    float alpha = uShape > .5 ? smoothstep(.3, .62, texture2D(uH, p).a) : 1. - smoothstep(.972, .99, r);
    if (alpha <= 0.) { gl_FragColor = vec4(0.); return; }
    float e = uTexel * 1.5;
    float hx = H(p + vec2(e, 0.)) - H(p - vec2(e, 0.));
    float hy = H(p + vec2(0., e)) - H(p - vec2(0., e));
    vec3 n = normalize(vec3(-hx * 7., hy * 7., 1.));
    // el escudo gira: sus normales giran con él y los reflejos se mueven
    float cy = cos(uAngY), sy = sin(uAngY), cx = cos(uAngX), sx = sin(uAngX);
    n = vec3(cy*n.x + sy*n.z, n.y, -sy*n.x + cy*n.z);
    n = vec3(n.x, cx*n.y - sx*n.z, sx*n.y + cx*n.z);
    vec3 V = vec3(0., 0., 1.);
    vec3 L1 = normalize(vec3(-.55, .65, .6));   // luz principal cálida (arriba-izquierda)
    vec3 L2 = normalize(vec3(.75, -.25, .35));  // luz verde de contorno
    float h = H(p);
    // metal gastado: mugre, rayones y variación
    float grime = noise(p * 40.) * .55 + noise(p * 140.) * .3 + noise(vec2(p.x * 600., p.y * 8.)) * .15;
    vec3 albedo = vec3(.30, .32, .30) * (.7 + .55 * grime);
    float d1 = max(dot(n, L1), 0.), d2 = max(dot(n, L2), 0.);
    float s1 = pow(max(dot(n, normalize(L1 + V)), 0.), 46.) * (.55 + .6 * grime);
    float s2 = pow(max(dot(n, normalize(L2 + V)), 0.), 22.);
    vec3 R = reflect(-V, n);
    float env = smoothstep(-.3, .9, R.y);
    // la luz verde solo roza los bordes (contorno), no tiñe el metal
    float rimMask = pow(1. - max(n.z, 0.), 1.6);
    vec3 col = albedo * (.1 + d1 * .95) + vec3(1., .96, .88) * s1 * .95
             + vec3(.32, 1., .5) * (d2 * .05 + s2 * .22 + d2 * rimMask * .35) + albedo * env * .3;
    // oclusión: las cavidades quedan oscuras
    float o = uTexel * 7.;
    float blurH = (H(p + vec2(o, 0.)) + H(p - vec2(o, 0.)) + H(p + vec2(0., o)) + H(p - vec2(0., o))) * .25;
    col *= clamp(1. - (blurH - h) * 2.6, .3, 1.);
    // destello que recorre el metal
    float sweep = smoothstep(.07, 0., abs((c.x + c.y * .45) - (fract(uTime * .11) * 3.2 - 1.6)));
    col += vec3(1., .98, .92) * sweep * .22 * (.4 + d1);
    // interferencia de la señal
    col *= 1. - uGlitch * step(.5, hash(vec2(floor(p.y * 40.), floor(uTime * 20.)))) * .6;
    gl_FragColor = vec4(col * alpha, alpha);
  }`;

  let crestGlitch = 0;
  async function startCrest() {
    const cv = $('#emblemGL');
    // logo propio de Latveria (si está configurado y carga); si no, el medallón de Doom
    const logoImg = C.logoLatveria ? await loadImage(C.logoLatveria) : null;
    let gl = null;
    try { gl = cv.getContext('webgl', { premultipliedAlpha: true, antialias: true }); } catch (e) { gl = null; }
    if (!gl) return;                                  // sin WebGL: queda el emblema plano de respaldo
    const sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : (console.warn(gl.getShaderInfoLog(s)), null);
    };
    const vs = sh(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 vUv; void main(){ vUv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p, 0., 1.); }');
    const fs = sh(gl.FRAGMENT_SHADER, CREST_FS);
    if (!vs || !fs) return;
    const pr = gl.createProgram();
    gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const S = 512;
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    let custom = null;
    if (logoImg) { try { custom = logoHeightMap(logoImg, S); } catch (e) { custom = null; } }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, custom ? custom.canvas : crestHeightMap(S));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((w) => gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const U = {};
    ['uH', 'uTexel', 'uAngY', 'uAngX', 'uTime', 'uGlitch', 'uShape'].forEach((n) => { U[n] = gl.getUniformLocation(pr, n); });
    gl.uniform1i(U.uH, 0);
    gl.uniform1f(U.uShape, custom ? 1 : 0);
    if (custom) {
      // el grosor 3D toma la silueta del logo (con PNG transparente); sin transparencia, sin grosor
      $('#emblem').classList.add(custom.hasAlpha ? 'custom' : 'flat');
      gate.style.setProperty('--emblem', `url("${new URL(C.logoLatveria, location.href).href}")`);
    }
    gl.uniform1f(U.uTexel, 1 / S);
    cv.width = cv.height = S;
    gl.viewport(0, 0, S, S);
    $('#emblem').classList.add('gl');
    const e3d = $('#emblem3d');
    const frame = (now) => {
      if (!gateAlive) return;
      const t = now / 1000;
      const ay = Math.sin(t * 0.7) * 0.4, ax = 0.13 + Math.sin(t * 0.45) * 0.05;
      e3d.style.transform = `rotateY(${ay.toFixed(4)}rad) rotateX(${ax.toFixed(4)}rad)`;
      gl.uniform1f(U.uAngY, ay);
      gl.uniform1f(U.uAngX, ax);
      gl.uniform1f(U.uTime, t);
      gl.uniform1f(U.uGlitch, crestGlitch);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
  if (!useLogo) startCrest();

  // humo que sube alrededor del logo/emblema (por detrás y por delante) + niebla baja
  const fxGateBack = FX($('#gateSmokeBack'));
  const fxGateFront = FX($('#gateSmokeFront'));
  let gateAlive = true;
  function gateSmokeParticle(prewarm) {
    const em = gateMark().getBoundingClientRect();
    const cx = em.left + em.width / 2, base = em.top + em.height * 0.9;
    const sz = Math.min(em.width, em.height * 1.4); // tamaño del humo acorde al logo
    const front = Math.random() < 0.4;
    const fx = front ? fxGateFront : fxGateBack;
    const life = rand(3.5, 6);
    const age = prewarm ? rand(0, life * 0.8) : 0;
    const vy = rand(-40, -16);
    fx.add({
      t: 'smoke', x: cx + rand(-em.width * 0.5, em.width * 0.5), y: base + rand(-em.height * 0.15, em.height * 0.15) + vy * age,
      vx: rand(-12, 12), vy, drag: 0.996, s: sz * rand(0.4, 0.85) + age * 28, gr: rand(20, 45),
      rot: rand(0, 6.28), vr: rand(-0.25, 0.25), a: rand(0.3, 0.55) * (front ? (useLogo ? 0.35 : 0.6) : 1),
      sprite: pick([SMOKE_LIT, SMOKE_LIT, SMOKE_PALE, SMOKE_GREEN]), life: life - age,
    });
    if (Math.random() < 0.3) {
      fxGateBack.add({
        t: 'smoke', x: rand(0, innerWidth), y: innerHeight * rand(0.8, 1.05), vx: rand(-10, 10), vy: rand(-10, -2), drag: 1,
        s: innerHeight * rand(0.4, 0.7), gr: rand(5, 15), rot: rand(0, 6.28), vr: rand(-0.1, 0.1),
        a: rand(0.1, 0.2), sprite: pick([SMOKE_GREEN, SMOKE_DARK]), life: rand(6, 9),
      });
    }
  }
  for (let i = 0; i < 34; i++) gateSmokeParticle(true);
  (function smokeLoop() { if (!gateAlive) return; gateSmokeParticle(false); setTimeout(smokeLoop, 110); })();

  // estática analógica (baja resolución, escalada: grano de señal real)
  const stc = $('#gateStatic');
  const sctx = stc.getContext('2d');
  stc.width = 160; stc.height = 90;
  const simg = sctx.createImageData(160, 90);
  let staticLevel = 0.06;
  (function drawStatic() {
    if (!gateAlive) return;
    const d = simg.data;
    for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255; d[i] = v * 0.85; d[i + 1] = v; d[i + 2] = v * 0.85; d[i + 3] = 255; }
    sctx.putImageData(simg, 0, 0);
    if (Math.random() < staticLevel * 1.6) { sctx.fillStyle = 'rgba(255,255,255,.55)'; sctx.fillRect(0, Math.random() * 90, 160, rand(0.4, 2)); }
    stc.style.opacity = (staticLevel * (0.75 + Math.random() * 0.5)).toFixed(3);
    requestAnimationFrame(drawStatic);
  })();

  // interferencia: el emblema salta y parpadea como señal inestable
  function glitchEmblem(ms) {
    const em = gateMark(), end = performance.now() + ms;
    em.classList.add('glitch');
    const tick = () => {
      if (performance.now() > end) { em.style.transform = ''; em.style.opacity = ''; em.classList.remove('glitch'); crestGlitch = 0; return; }
      crestGlitch = Math.random() < 0.45 ? 1 : 0;
      if (Math.random() < 0.35) {
        em.style.transform = `translate(${rand(-8, 8).toFixed(1)}px, ${rand(-2, 2).toFixed(1)}px) skewX(${rand(-4, 4).toFixed(1)}deg)`;
        em.style.opacity = rand(0.35, 1).toFixed(2);
      } else { em.style.transform = ''; em.style.opacity = ''; }
      setTimeout(tick, rand(40, 140));
    };
    tick();
  }

  async function swapText(el, text) {
    el.style.transition = 'opacity .25s ease';
    el.style.opacity = '0';
    await sleep(260);
    el.textContent = text;
    el.style.opacity = '1';
  }

  // activa con el toque todos los audios/videos (iPhone lo exige) + pantalla completa
  let unlocked = false;
  function unlockAll() {
    if (unlocked) return;
    unlocked = true;
    SFX.init();
    [vCaida, vMano, vCiclope, voz, musica, musicaBoleto, entrada, audCiclope, radio, sfxMjolnir].forEach((m) => { if (!m.dataset.failed) unlock(m); });
    audioCtx(); // el motor de audio también necesita activarse con el toque (iPhone)
    keepAwake();
    goFullscreen();
  }

  // la transmisión de Doom: enlace, interferencia y paso a la caída
  let gateUsed = false;
  async function startTransmission(hijacked) {
    if (gateUsed) return;
    gateUsed = true;
    if (START_SCENE === 3 || START_SCENE === 4) startMusic(2000);
    $('#gBottom').style.opacity = '0';
    const title = $('#gTitle'), origin = $('#gOrigin');
    title.style.animation = 'none';
    if (hijacked) {
      title.textContent = 'SEÑAL INTERCEPTADA';
      staticLevel = 0.45;
      glitchEmblem(900);
      await sleep(1300);
    }
    staticLevel = 0.22;
    await swapText(title, 'ESTABLECIENDO ENLACE');
    glitchEmblem(2000);
    await sleep(2000);
    staticLevel = 0.55; vibrate(30);
    await sleep(160);
    staticLevel = 0.07;
    await swapText(title, 'ENLACE ESTABLECIDO');
    origin.textContent = 'DESTINO · ' + NAME.toUpperCase();
    await sleep(1300);

    blackout.style.transition = 'none';
    blackout.style.opacity = '1';
    gate.classList.add('out');
    fadeAudio(radio, 0, 1400);
    await sleep(1000);
    gateAlive = false;
    gate.style.display = 'none';
    run(START_SCENE);
  }

  // sin página cursi: se toca directo la pantalla de transmisión
  gate.addEventListener('click', () => {
    if (C.paginaCursi || gateUsed) return;
    unlockAll();
    vibrate([15, 40, 15]);
    playAudio(radio, 1);
    startTransmission(false);
  });

  /* ============================================================
     PÁGINA INICIAL (la trampa): minimalista y romántica,
     "Tengo algo para ti"… hasta que Doom intercepta la señal
     ============================================================ */
  const cute = $('#cute');
  const romantica = makeAudio(C.musicaRomantica, true);
  let cuteAlive = !!C.paginaCursi;
  if (!C.paginaCursi) cute.classList.add('gone');
  else if (GIVEN) $('#cName').textContent = GIVEN;

  // estática de la intercepción sobre la página cursi
  const cst = $('#cuteStatic'), cctx = cst.getContext('2d');
  cst.width = 160; cst.height = 90;
  const cimg = cctx.createImageData(160, 90);
  let cuteStatic = 0;
  function drawCuteStatic() {
    if (!cuteAlive) return;
    if (cuteStatic > 0) {
      const d = cimg.data;
      for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255; d[i] = v * 0.8; d[i + 1] = v; d[i + 2] = v * 0.8; d[i + 3] = 255; }
      cctx.putImageData(cimg, 0, 0);
      if (Math.random() < 0.5) { cctx.fillStyle = 'rgba(255,255,255,.6)'; cctx.fillRect(0, Math.random() * 90, 160, rand(0.5, 3)); }
    }
    cst.style.opacity = (cuteStatic * (0.75 + Math.random() * 0.5)).toFixed(3);
    requestAnimationFrame(drawCuteStatic);
  }
  requestAnimationFrame(drawCuteStatic);

  // la música se frena como una cinta que se detiene
  function tapeStop(a, ms) {
    if (a.dataset.failed || a.paused) return;
    try { a.preservesPitch = false; a.webkitPreservesPitch = false; a.mozPreservesPitch = false; } catch (e) { /* nada */ }
    const t0 = performance.now(), v0 = a.volume;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      try { a.playbackRate = Math.max(0.25, 1 - 0.75 * easeIn(k)); } catch (e) { /* nada */ }
      a.volume = clamp(v0 * (1 - easeIn(k)), 0, 1);
      if (k < 1) requestAnimationFrame(step); else a.pause();
    };
    requestAnimationFrame(step);
  }

  // el texto se corrompe con la señal de Doom
  function corrupt(text, amount) {
    const glyphs = '█▓▒░#%&@$';
    return [...text].map((ch) => (ch !== ' ' && Math.random() < amount ? `<span class="glitchy">${pick([...glyphs])}</span>` : esc(ch))).join('');
  }

  let cuteStarted = false;
  cute.addEventListener('click', async () => {
    if (cuteStarted) return;
    cuteStarted = true;
    unlockAll();
    vibrate(12);
    // la música romántica arranca dentro del toque (para que suene en iPhone)
    if (!romantica.dataset.failed) {
      romantica.volume = 0;
      const p = romantica.play();
      if (p) p.then(() => fadeAudio(romantica, C.volumenRomantica ?? 0.8, 1500)).catch(() => {});
    }
    $('#cBtn').classList.add('hide');
    await sleep(350);
    const line = $('#cLine');
    const frases = C.frasesCursis || [];
    for (let i = 0; i < frases.length - 1; i++) {
      await typeInto(line, esc(frases[i].replace('{n}', NAME)), { speed: 45 });
      await sleep(900);
    }
    // la última frase se interrumpe a la mitad…
    const last = (frases[frases.length - 1] || '').replace('{n}', NAME);
    const cutAt = Math.max(4, Math.floor(last.length * 0.72));
    await typeInto(line, esc(last.slice(0, cutAt)), { speed: 45, cursor: false });
    hijack(last.slice(0, cutAt));
  });

  // DOOM INTERCEPTA: cinta que se frena, radio, estática, color corrupto
  async function hijack(partial) {
    const line = $('#cLine');
    // 1) primer corte de señal
    cuteStatic = 0.35; vibrate(40);
    line.innerHTML = '<span>' + corrupt(partial, 0.25) + '</span>';
    await sleep(140);
    cuteStatic = 0;
    await sleep(380);
    // 2) se pierde la señal
    playAudio(radio, 1);
    tapeStop(romantica, 1100);
    cute.classList.add('hijack');
    const tint = $('#cTint');
    tint.style.transition = 'opacity 1.1s ease-in';
    tint.style.opacity = '0.85';
    vibrate([60, 40, 120, 40, 200]);
    const t0 = performance.now();
    while (performance.now() - t0 < 1100) {
      const k = (performance.now() - t0) / 1100;
      cuteStatic = 0.2 + 0.6 * k * Math.random();
      line.innerHTML = '<span>' + corrupt(partial, 0.2 + 0.7 * k) + '</span>';
      await sleep(rand(50, 110));
    }
    // 3) corte a negro y aparece la transmisión de Doom
    cuteStatic = 1;
    await sleep(120);
    cuteAlive = false;
    $('#gBottom').style.display = 'none';
    cute.classList.add('gone');
    startTransmission(true);
  }

  async function run(n) {
    if (n <= 1) return scene1();
    if (n === 2) { await fadeToBlack(350); return scene2(); }
    if (n === 3) { await fadeToBlack(350); return scene2({ skipToChoice: true }); }
    if (n === 4) { await fadeToBlack(350); return scene4(); }
    if (n === 6) { prepareTicket(); return scene6(); }
    scene5({ direct: true });
    return fadeFromBlack(900);
  }

  /* ============================================================
     ESCENA 1 · Doom desciende
     ============================================================ */
  function impact() {
    const s1 = $('#s1');
    const target = s1.classList.contains('use-fallback') ? $('#fbCaida') : vCaida;
    exposurePulse(target, 1.75, 600);
    cameraShake(target, { amp: 15, dur: 1150, rot: 0.45, scale: 1.06 });
    vibrate([70, 30, 180, 40, 60]);
    SFX.impact(1);

    fxCaida.resize();
    const W = fxCaida.W, H = fxCaida.H;
    // ola de polvo que sale del suelo hacia los lados
    for (let i = 0; i < 18; i++) {
      const x = W * rand(0.12, 0.88);
      fxCaida.add({
        t: 'smoke', x, y: H * rand(0.86, 1.05),
        vx: (x < W / 2 ? -1 : 1) * rand(50, 190), vy: rand(-45, -6), drag: 0.982,
        s: H * rand(0.3, 0.55), gr: H * rand(0.14, 0.32), rot: rand(0, 6.28), vr: rand(-0.25, 0.25),
        a: rand(0.22, 0.38), sprite: pick([SMOKE_WARM, SMOKE_DARK]), life: rand(2.4, 3.8),
      });
    }
    // brasas que saltan del suelo con el impacto (concentradas abajo, donde está el fuego)
    for (let i = 0; i < 46; i++) {
      const side = Math.random() < 0.5 ? rand(0.02, 0.3) : rand(0.7, 0.98);
      ember(fxCaida, W * (Math.random() < 0.7 ? side : rand(0.3, 0.7)), H * rand(0.82, 1.02),
        { vx: [-140, 140], vy: [-260, -50], g: 70, life: [0.9, 2.4] });
    }
    // algunas siguen flotando con el calor
    let n = 0;
    const iv = setInterval(() => {
      ember(fxCaida, W * (Math.random() < 0.5 ? rand(0, 0.3) : rand(0.7, 1)), H * rand(0.88, 1.02), { vy: [-70, -20], life: [2, 3.6] });
      if (++n > 28) clearInterval(iv);
    }, 120);
  }

  async function scene1() {
    const s1 = $('#s1');
    show('s1');
    fadeFromBlack(450);
    const ok = await playVideo(vCaida);
    // la canción de Doom arranca con su entrada y sigue hasta Cíclope
    // Lana Del Rey arranca suave con la caída; sube al terminar el video de Doom volteando
    startMusic(1500, C.volumenMusicaInicio ?? 0.3);
    // música de entrada, sincronizada con el aterrizaje
    if (ok && !entrada.dataset.failed) {
      try { entrada.currentTime = (C.entradaInicio || 0) + vCaida.currentTime; } catch (e) { /* nada */ }
      playAudio(entrada, 1);
    }
    if (ok) {
      let hit = false;
      if (C.caidaImpacto != null) {
        const onT = () => {
          if (!hit && vCaida.currentTime >= C.caidaImpacto) { hit = true; impact(); vCaida.removeEventListener('timeupdate', onT); }
        };
        vCaida.addEventListener('timeupdate', onT);
      }
      // fundido a negro justo antes de que termine el clip
      const lead = Math.max(0, (vCaida.duration || 3.9) - 0.75) * 1000;
      await Promise.race([ended(vCaida), sleep(lead)]);
      if (!hit) impact();
    } else {
      s1.classList.add('use-fallback');
      void s1.offsetWidth;
      s1.classList.add('falling');
      await sleep(2380);
      impact();
      await sleep(1600);
    }
    await fadeToBlack(750);
    await sleep(350);
    scene2();
  }

  /* ============================================================
     DOOM VIVO (WebGL): humo que se mueve, capa que ondea, respiración,
     cabeza y máscara que reaccionan al hablar, niebla delante y grano de película
     ============================================================ */
  let speakTarget = 0; // lo alimenta el texto que se escribe (sílabas)
  let speakHold = null; // solo para pruebas (?debug): fija la apertura de la boca
  if (qs.has('debug')) window.__doomSpeak = (v) => { speakHold = v; };

  // voz real de Doom: se analiza su volumen en tiempo real para mover la boca y los ojos
  let voiceLevel = null; // 0..1 mientras suena la voz
  function playVoice() {
    return new Promise((resolve) => {
      if (voz.dataset.failed) { resolve(false); return; }
      const c = audioCtx();
      if (c && !voz._an) {
        try {
          const src = c.createMediaElementSource(voz);
          voz._an = c.createAnalyser(); voz._an.fftSize = 1024;
          const g = c.createGain(); g.gain.value = C.volumenVoz ?? 1; // refuerzo extra de la voz
          src.connect(voz._an); voz._an.connect(g); g.connect(c.destination);
        } catch (e) { /* sin análisis: la boca usará el texto */ }
      }
      const an = voz._an, data = an ? new Float32Array(an.fftSize) : null;
      try { voz.currentTime = 0; } catch (e) { /* nada */ }
      voz.volume = 1;
      let finished = false;
      const end = () => { if (finished) return; finished = true; voiceLevel = null; resolve(true); };
      voz.addEventListener('ended', end, { once: true });
      const p = voz.play();
      if (p) p.catch(end);
      const tick = () => {
        if (finished) return;
        if (an) {
          an.getFloatTimeDomainData(data);
          let s = 0;
          for (let i = 0; i < data.length; i++) s += data[i] * data[i];
          const db = 20 * Math.log10(Math.sqrt(s / data.length) + 1e-6);
          voiceLevel = clamp((db + 40) / 26, 0, 1); // -40 dB = boca cerrada, -14 dB = abierta
        } else {
          speakTarget = Math.max(speakTarget, 0.5 + 0.3 * Math.sin(performance.now() / 160));
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      setTimeout(end, ((voz.duration || 4) + 1) * 1000); // por seguridad
    });
  }

  const DOOM_FS = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
  uniform sampler2D uTex;
  uniform vec2 uRes, uImg, uHead, uEyeL, uEyeR, uMouth;
  uniform float uTime, uSpeak, uZoom;
  varying vec2 vUv;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1.,0.)), u.x), mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), u.x), u.y); }
  float fbm(vec2 p){ float v = 0., a = .5; for(int i = 0; i < 4; i++){ v += a*noise(p); p *= 2.03; a *= .5; } return v; }
  void main(){
    float sa = uRes.x/uRes.y, ia = uImg.x/uImg.y;
    vec2 uv = vUv;
    vec2 sc = sa > ia ? vec2(1., ia/sa) : vec2(sa/ia, 1.);
    uv = (uv - .5) * sc + .5;
    vec2 focus = vec2(uHead.x, uHead.y - .05);
    uv = focus + (uv - focus) / uZoom;
    float t = uTime, sp = uSpeak;

    // zonas aproximadas de la figura
    vec2 dh = (uv - uHead) / vec2(.16, .3);
    float head = 1. - smoothstep(.55, 1., length(dh));
    float bodyX = smoothstep(.19, .26, uv.x) * (1. - smoothstep(.74, .81, uv.x));
    float body = max(head, bodyX * smoothstep(.42, .56, uv.y));
    float bg = 1. - body;
    float capeL = smoothstep(.17, .23, uv.x) * (1. - smoothstep(.27, .34, uv.x));
    float capeR = smoothstep(.66, .73, uv.x) * (1. - smoothstep(.80, .87, uv.x));
    float cape = (capeL + capeR) * smoothstep(.5, .78, uv.y);

    // 1) el humo del fondo se mueve lentamente
    vec2 q = vec2(fbm(uv*2.6 + vec2(t*.045, t*.018)), fbm(uv*2.6 + vec2(-t*.035, t*.026) + 5.2));
    vec2 off = (q - .5) * .045 * bg;
    // 2) la capa ondea
    off.x += (noise(vec2(uv.y*7. - t*1.25, t*.35)) - .5) * .014 * cape;
    off.y += (noise(vec2(uv.x*6. + t*.8, t*.3)) - .5) * .006 * cape;
    // 3) respiración: el pecho sube y baja
    float breath = sin(t*1.2)*.5 + .5;
    off.y += breath * .0032 * bodyX * smoothstep(.52, .66, uv.y) * (1. - head);
    // 4) la cabeza acompaña lo que dice
    off += vec2(sin(t*.7)*.0014 + (noise(vec2(t*3.1, 1.)) - .5)*.007*sp, -.004*sp + breath*.0016) * head;
    // 5) la mandíbula de la máscara baja al hablar
    vec2 dj = (uv - (uMouth + vec2(0., .045))) / vec2(.06, .045);
    off.y -= sp * .011 * exp(-dot(dj, dj));

    vec3 col = texture2D(uTex, uv + off).rgb;

    // la ranura de la boca se abre (sombra) y deja ver la energía verde de adentro
    vec2 dm = (uv - uMouth) / vec2(.028, .0075);
    float mouth = exp(-dot(dm, dm));
    col = mix(col, col*.25, mouth*sp*.8);
    col += vec3(.32, .8, .45) * mouth * sp * .26;          // luz que se escapa por la ranura
    vec2 dmg = (uv - uMouth) / vec2(.06, .03);             // resplandor suave sobre el metal
    col += vec3(.18, .5, .28) * exp(-dot(dmg, dmg)) * sp * .07;
    // ojos: brasa verde tenue que se aviva un poco al hablar
    vec2 e1 = (uv - uEyeL)/vec2(.014, .0055), e2 = (uv - uEyeR)/vec2(.014, .0055);
    float eyes = exp(-dot(e1, e1)) + exp(-dot(e2, e2));
    vec2 eg1 = (uv - uEyeL)/vec2(.03, .018), eg2 = (uv - uEyeR)/vec2(.03, .018);
    float eyeGlow = exp(-dot(eg1, eg1)) + exp(-dot(eg2, eg2));
    float flick = .88 + .12*noise(vec2(t*6., 3.));
    col += vec3(.35, .9, .55) * (eyes*.22 + eyeGlow*.05) * (.35 + .65*sp) * flick;

    // 5b) humo verde vivo detrás de Doom: volutas que se arrastran y se enroscan despacio,
    //     con el mismo verde oliva del humo del póster (claras que suben, oscuras que pasan)
    float smokeMask = smoothstep(.12, .85, bg);
    vec2 w = vec2(fbm(uv*1.6 + vec2(t*.05, -t*.02)), fbm(uv*1.6 + vec2(3.1 - t*.04, 7.7 + t*.03)));
    float puffL = fbm(uv*vec2(2.0, 2.6) + (w - .5)*1.8 + vec2(-t*.075, t*.03));
    float puffD = fbm(uv*vec2(3.2, 3.8) + (w - .5)*2.4 + vec2(t*.06, t*.045) + 11.3);
    float lightS = smoothstep(.46, .8, puffL);
    float darkS = smoothstep(.52, .86, puffD);
    float lum = dot(col, vec3(.299, .587, .114));
    vec3 smokeLight = vec3(.47, .55, .33) * (.75 + .5*lum);         // humo iluminado (tono del póster)
    col = mix(col, max(col, smokeLight), lightS * .42 * smokeMask);
    col = mix(col, col*.5 + vec3(.012, .03, .012), darkS * .38 * smokeMask);

    // 6) niebla que pasa por delante (abajo y a los lados)
    float fog = fbm(vec2(uv.x*2.1 - t*.035, uv.y*2.8 + t*.012));
    float fogMask = smoothstep(.55, 1., uv.y)*.7 + (1. - bodyX)*.28;
    col = mix(col, vec3(.30, .37, .26), clamp((fog - .36)*1.5, 0., 1.) * fogMask * .55);

    // 7) luz que respira, grano de película y viñeta
    col *= .96 + .045*sin(t*.6) + .03*noise(vec2(t*1.7, 2.));
    col += (hash(vUv*uRes + fract(t*7.)*91.) - .5) * .045;
    vec2 v = vUv - .5;
    col *= 1. - dot(v, v)*.85;
    gl_FragColor = vec4(col, 1.);
  }`;

  function DoomStage(canvas, img) {
    let gl = null;
    try { gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false }); } catch (e) { gl = null; }
    if (!gl) return null;
    const sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(s)); return null; }
      return s;
    };
    const vs = sh(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 vUv; void main(){ vUv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p, 0., 1.); }');
    const fs = sh(gl.FRAGMENT_SHADER, DOOM_FS);
    if (!vs || !fs) return null;
    const pr = gl.createProgram();
    gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); } catch (e) { return null; }
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((w) => gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const U = {};
    ['uTex', 'uRes', 'uImg', 'uHead', 'uEyeL', 'uEyeR', 'uMouth', 'uTime', 'uSpeak', 'uZoom'].forEach((n) => { U[n] = gl.getUniformLocation(pr, n); });
    const f = C.doomCara;
    const pt = (o) => [o.x / 100, o.y / 100];
    gl.uniform1i(U.uTex, 0);
    gl.uniform2f(U.uImg, img.naturalWidth, img.naturalHeight);
    gl.uniform2f(U.uHead, ...pt(f.cabeza));
    gl.uniform2f(U.uEyeL, ...pt(f.ojoIzq));
    gl.uniform2f(U.uEyeR, ...pt(f.ojoDer));
    gl.uniform2f(U.uMouth, ...pt(f.boca));

    let raf = 0, t0 = 0, speak = 0;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const frame = (now) => {
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      // la boca se abre rápido y se cierra más lento, como al hablar
      // la boca se abre y se cierra con suavidad (más lento que antes)
      speak += (speakTarget - speak) * (speakTarget > speak ? 0.18 : 0.07);
      speakTarget *= 0.96;
      // con voz real, la boca sigue el volumen de la voz (con suavizado)
      if (voiceLevel != null) speak += (voiceLevel - speak) * 0.3;
      if (speakHold != null) speak = speakHold;
      if (speakHold !== null || window.__doomSpeak) window.__speakNow = speak; // solo ?debug
      const t = (now - t0) / 1000;
      gl.uniform2f(U.uRes, w, h);
      gl.uniform1f(U.uTime, t);
      gl.uniform1f(U.uSpeak, speak);
      gl.uniform1f(U.uZoom, 1 + 0.09 * easeOut(Math.min(1, t / 26)));
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      raf = requestAnimationFrame(frame);
    };
    return {
      start() { t0 = performance.now(); raf = requestAnimationFrame(frame); },
      stop() { cancelAnimationFrame(raf); },
    };
  }
  let doomStage = null;

  /* ============================================================
     ESCENA 2 · Doom habla
     ============================================================ */
  function placeHandGlow(visual) {
    if (!C.mano) return;
    const glow = $('#handGlow');
    const p = mediaPoint(visual, C.mano);
    glow.style.left = p.x + 'px';
    glow.style.top = p.y + 'px';
    glow.classList.add('on');
  }

  async function scene2({ skipToChoice = false } = {}) {
    const s2 = $('#s2');
    show('s2');
    const [ok, hasImg] = await Promise.all([mediaOk(vMano, 6000), imgOk(imgDoom)]);
    if (!ok && !hasImg) s2.classList.add('use-fallback');

    if (ok && !skipToChoice) {
      vMano.currentTime = 0;
      await playVideo(vMano);
      fadeFromBlack(900);
      // fundido a negro al terminar el giro de Doom
      const lead = Math.max(0, (vMano.duration || 5.4) - 0.8) * 1000;
      await Promise.race([ended(vMano), sleep(lead)]);
      // Lana Del Rey sube ya, mientras termina el video (antes del fundido a negro)
      fadeAudio(musica, C.volumenMusica ?? 0.85, 2500);
      musicRaised = true;
      await fadeToBlack(800);
      await sleep(400);
    } else if (ok) {
      vMano.currentTime = Math.max(0, (vMano.duration || 0.1) - 0.05);
    }

    // la imagen de Doom "viva" (WebGL); si no se puede, imagen con zoom lento;
    // si no hay imagen, el último cuadro del video
    const visual = hasImg ? imgDoom : vMano;
    if (hasImg) {
      s2.classList.add('still');
      doomStage = DoomStage($('#doomGL'), imgDoom);
      if (doomStage) { s2.classList.add('live'); doomStage.start(); }
      else visual.classList.add('kenburns');
    } else {
      visual.classList.add('kenburns');
    }
    // la música de entrada se apaga y entra la música de fondo
    fadeAudio(entrada, 0, 2500);
    startMusic(3500);
    // si no hubo video, Lana Del Rey sube al aparecer la imagen de Doom
    if (!skipToChoice && !musicRaised) fadeAudio(musica, C.volumenMusica ?? 0.85, 2500);
    await fadeFromBlack(skipToChoice ? 500 : 1400);
    placeHandGlow(visual);

    if (!skipToChoice) {
      await sleep(500);
      const subs = $('#subs');
      const hasVoice = !voz.dataset.failed && (await mediaOk(voz, 4000));
      for (let i = 0; i < C.dialogo.length; i++) {
        subs.classList.remove('out');
        if (hasVoice && i === C.vozLinea) {
          // la línea con voz real: el texto se escribe al ritmo de la voz y la boca sigue su volumen
          fadeAudio(musica, C.volumenMusicaVoz ?? 0.55, 500); // baja solo un poco mientras habla
          const plain = C.dialogo[i].replace(/<[^>]+>/g, '').length;
          const voiceDone = playVoice();
          await typeInto(subs, dialogLine(C.dialogo[i]), { speed: Math.max(45, ((voz.duration || 3) * 1000 * 0.72) / plain) });
          await voiceDone;
          fadeAudio(musica, C.volumenMusica ?? 0.45, 1800);
          await sleep(900);
        } else {
          await typeInto(subs, dialogLine(C.dialogo[i]), { speed: 62, speak: true });
          await sleep(i === C.dialogo.length - 1 ? 1500 : 1100);
        }
        subs.classList.add('out');
        await sleep(600);
      }
    }
    scene3();
  }

  /* ============================================================
     ESCENA 3 · la decisión
     ============================================================ */
  const si = $('#btnSi');
  const no = $('#btnNo');
  const toastEl = $('#toast');

  /* ---------- vidrio que se agrieta (telaraña procedural) ---------- */
  let glass = null, crackP = 0;

  function pointAt(pts, d) {
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].d >= d) {
        const a = pts[i - 1], b = pts[i], k = (d - a.d) / (b.d - a.d || 1);
        return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
      }
    }
    const l = pts[pts.length - 1];
    return { x: l.x, y: l.y };
  }

  function buildGlass(cx, cy, W, H) {
    const D = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) + 40;
    const N = 13, a0 = rand(0, 6.28);
    const radials = [];
    for (let i = 0; i < N; i++) {
      let a = a0 + (i * 2 * Math.PI) / N + rand(-0.18, 0.18);
      let x = cx, y = cy, d = 0;
      const pts = [{ x, y, d }];
      while (d < D) {
        const seg = rand(14, 34);
        a += rand(-0.13, 0.13);
        x += Math.cos(a) * seg; y += Math.sin(a) * seg; d += seg;
        pts.push({ x, y, d });
      }
      // no todas las grietas cruzan la pantalla: unas se detienen antes
      pts.len = i % 3 === 0 ? D : D * rand(0.35, 0.95);
      radials.push(pts);
    }
    const ringR = [];
    for (let r = rand(22, 30); r < D; r = r * rand(1.6, 2.1) + rand(10, 30)) ringR.push(r);
    const rings = [];
    ringR.forEach((R, k) => {
      const prob = k === 0 ? 0.85 : k === 1 ? 0.55 : 0.25; // anillos cada vez más escasos hacia afuera
      for (let i = 0; i < N; i++) {
        if (Math.random() > prob) continue;
        const ra = radials[i], rb = radials[(i + 1) % N];
        if (R > ra.len || R > rb.len) continue;
        const A = pointAt(ra, R * rand(0.85, 1.15));
        const B = pointAt(rb, R * rand(0.85, 1.15));
        // trazo quebrado (no curva perfecta)
        const pts2 = [A];
        for (let j = 1; j < 4; j++) {
          const t = j / 4;
          pts2.push({ x: A.x + (B.x - A.x) * t + rand(-5, 5), y: A.y + (B.y - A.y) * t + rand(-5, 5) });
        }
        pts2.push(B);
        rings.push({ R, pts: pts2 });
      }
    });
    const branches = [];
    radials.forEach((pts) => {
      for (let j = 2; j < pts.length; j += 2 + ((Math.random() * 3) | 0)) {
        if (Math.random() > 0.38 || pts[j].d > pts.len) continue;
        const p = pts[j], prev = pts[j - 1];
        const ang = Math.atan2(p.y - prev.y, p.x - prev.x) + (Math.random() < 0.5 ? -1 : 1) * rand(0.4, 0.9);
        const len = rand(12, 46);
        branches.push({ p, d: p.d, q: { x: p.x + Math.cos(ang) * len, y: p.y + Math.sin(ang) * len } });
      }
    });
    const crush = [];
    for (let i = 0; i < 46; i++) {
      const a = rand(0, 6.28), rr = rand(0, 22), l = rand(2, 9);
      const p = { x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr };
      crush.push({ p, q: { x: p.x + Math.cos(a + rand(-1, 1)) * l, y: p.y + Math.sin(a + rand(-1, 1)) * l } });
    }
    // granos de luz a lo largo de cada grieta: dan el brillo moteado de la energía de Doom
    const grains = [];
    const sample = (a, b, dA, dB, lim) => {
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
      const n = Math.max(1, Math.round(len / 2.2));
      for (let k = 0; k < n; k++) {
        const t = k / n, d = dA + (dB - dA) * t;
        if (lim != null && d > lim) return;
        const thick = 1 + 1.3 * Math.max(0, 1 - d / (D * 0.45)); // más gruesas cerca del impacto
        const j = rand(-1.3, 1.3) * thick;
        grains.push({ x: a.x + (b.x - a.x) * t + nx * j, y: a.y + (b.y - a.y) * t + ny * j, d,
          r: rand(0.5, 1.5) * thick * (Math.random() < 0.08 ? 1.6 : 1), b: rand(0.25, 1) });
      }
    };
    radials.forEach((pts) => { for (let i = 1; i < pts.length; i++) sample(pts[i - 1], pts[i], pts[i - 1].d, pts[i].d, pts.len); });
    rings.forEach((r) => { for (let i = 1; i < r.pts.length; i++) sample(r.pts[i - 1], r.pts[i], r.R, r.R); });
    branches.forEach((b) => sample(b.p, b.q, b.d, b.d + 30));
    return { cx, cy, D, N, radials, ringR, rings, branches, crush, grains };
  }

  // trazo de todas las grietas visibles (radiales, anillos y ramas)
  function tracePaths(ctx, g, reach) {
    ctx.beginPath();
    for (const pts of g.radials) {
      const lim = Math.min(reach, pts.len);
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        if (pts[i].d > lim) { const e = pointAt(pts, lim); ctx.lineTo(e.x, e.y); break; }
        ctx.lineTo(pts[i].x, pts[i].y);
      }
    }
    for (const r of g.rings) {
      if (r.R >= reach * 0.92) continue;
      r.pts.forEach((q, j) => (j ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    }
    for (const b of g.branches) if (b.d < reach * 0.95) { ctx.moveTo(b.p.x, b.p.y); ctx.lineTo(b.q.x, b.q.y); }
  }

  // grietas con la energía verde de Doom: surco oscuro, resplandor, luz moteada y pulsos
  function drawGlass(ctx, g, p, now = performance.now()) {
    if (!g || p <= 0) return;
    const reach = g.D * Math.pow(p, 1.15);
    const t = now / 1000;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // surco oscuro (la superficie se abre)
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 4;
    tracePaths(ctx, g, reach); ctx.stroke();
    ctx.globalCompositeOperation = 'lighter';
    // resplandor verde que se derrama sobre la imagen
    const breathe = 0.85 + 0.15 * Math.sin(t * 2.3);
    ctx.strokeStyle = `rgba(40,220,105,${(0.07 * breathe).toFixed(3)})`; ctx.lineWidth = 15;
    tracePaths(ctx, g, reach); ctx.stroke();
    ctx.strokeStyle = `rgba(55,230,120,${(0.13 * breathe).toFixed(3)})`; ctx.lineWidth = 6;
    ctx.stroke();
    // banda de luz continua (la grieta encendida por dentro)
    ctx.strokeStyle = `rgba(70,235,130,${(0.3 * breathe).toFixed(3)})`; ctx.lineWidth = 2.4;
    ctx.stroke();
    // textura moteada dentro de la banda, con pulsos que viajan desde el impacto
    for (const q of g.grains) {
      if (q.d > reach) continue;
      const pulse = 0.6 + 0.4 * Math.sin(q.d * 0.045 - t * 5.5 + q.b * 3);
      const fade = Math.min(1, (reach - q.d) / 40); // la punta de la grieta aparece suave
      const a = (q.b * pulse * fade * 0.5).toFixed(3);
      ctx.fillStyle = q.b > 0.85 ? `rgba(185,250,200,${a})` : `rgba(70,225,125,${a})`;
      ctx.fillRect(q.x - q.r, q.y - q.r, q.r * 2, q.r * 2);
    }
    // núcleo fino incandescente
    ctx.strokeStyle = 'rgba(175,245,190,.32)'; ctx.lineWidth = 0.9;
    tracePaths(ctx, g, reach); ctx.stroke();
    // punto de impacto: la energía brota con más fuerza
    const cr = Math.min(1, p * 3) * breathe;
    const hg = ctx.createRadialGradient(g.cx, g.cy, 0, g.cx, g.cy, 55);
    hg.addColorStop(0, `rgba(150,245,175,${(0.32 * cr).toFixed(3)})`);
    hg.addColorStop(0.35, `rgba(55,220,115,${(0.16 * cr).toFixed(3)})`);
    hg.addColorStop(1, 'rgba(40,200,100,0)');
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(g.cx, g.cy, 60, 0, 6.283); ctx.fill();
    ctx.strokeStyle = `rgba(170,255,190,${(0.6 * cr).toFixed(3)})`; ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (const c of g.crush) { ctx.moveTo(c.p.x, c.p.y); ctx.lineTo(c.q.x, c.q.y); }
    ctx.stroke();
    ctx.restore();
  }

  function ensureGlass() {
    if (glass) return;
    fxGlass.resize();
    const s2r = rectLocal($('#s2')), r = rectLocal(si);
    glass = buildGlass(r.left + r.width / 2 - s2r.left, r.top + r.height / 2 - s2r.top, fxGlass.W, fxGlass.H);
    fxGlass.extra = (ctx, now) => drawGlass(ctx, glass, crackP, now);
    fxGlass.kick();
  }

  // dibuja una imagen/video como object-fit: cover (respetando el zoom lento actual)
  function drawCover(ctx, el, W, H) {
    const vw = el.videoWidth || el.naturalWidth, vh = el.videoHeight || el.naturalHeight;
    if (!vw || !vh) return;
    let k = 1;
    const m = getComputedStyle(el).transform;
    if (m && m.startsWith('matrix(')) k = parseFloat(m.slice(7).split(',')[0]) || 1;
    const s = Math.max(W / vw, H / vh);
    ctx.save();
    ctx.translate(W * 0.5, H * 0.32); ctx.scale(k, k); ctx.translate(-W * 0.5, -H * 0.32);
    ctx.drawImage(el, (W - vw * s) / 2, (H - vh * s) / 2, vw * s, vh * s);
    ctx.restore();
  }

  // la pantalla estalla: los fragmentos de vidrio (con la imagen de Doom) caen
  function shatter({ slow = false } = {}) {
    const s2 = $('#s2');
    fxGlass.resize();
    const W = fxGlass.W, H = fxGlass.H, g = glass;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const snap = document.createElement('canvas');
    snap.width = Math.round(W * dpr); snap.height = Math.round(H * dpr);
    const sc = snap.getContext('2d');
    sc.scale(dpr, dpr);
    sc.fillStyle = '#000'; sc.fillRect(0, 0, W, H);
    if (s2.classList.contains('live')) {
      try { sc.drawImage($('#doomGL'), 0, 0, W, H); } catch (e) { /* nada */ }
      if (doomStage) doomStage.stop();
    } else {
      const vis = s2.classList.contains('still') ? imgDoom : vMano;
      try { drawCover(sc, vis, W, H); } catch (e) { /* nada */ }
    }
    const vg = sc.createRadialGradient(W * 0.45, H * 0.45, H * 0.3, W * 0.45, H * 0.45, W * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.6)');
    sc.fillStyle = vg; sc.fillRect(0, 0, W, H);
    drawGlass(sc, g, 1);

    // celdas entre grietas radiales y anillos
    const R = [0, ...g.ringR.filter((r) => r < g.D), g.D];
    const cells = [];
    for (let k = 0; k < R.length - 1; k++) {
      for (let i = 0; i < g.N; i++) {
        const a = g.radials[i], b = g.radials[(i + 1) % g.N];
        const r0 = R[k], r1 = R[k + 1], rm = (r0 + r1) / 2;
        const poly = [pointAt(a, r0), pointAt(a, rm), pointAt(a, r1), pointAt(b, r1), pointAt(b, rm), pointAt(b, r0)];
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, cx = 0, cy = 0;
        poly.forEach((p) => { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); cx += p.x; cy += p.y; });
        cx /= poly.length; cy /= poly.length;
        const bx = clamp(Math.floor(x0) - 2, 0, W), by = clamp(Math.floor(y0) - 2, 0, H);
        const bw = clamp(Math.ceil(x1) + 2, 0, W) - bx, bh = clamp(Math.ceil(y1) + 2, 0, H) - by;
        if (bw < 1 || bh < 1) continue;
        cells.push({
          poly, cx, cy, bx, by, bw, bh,
          vx: (cx - g.cx) * rand(0.35, 1) + rand(-40, 40), vy: (cy - g.cy) * rand(0.15, 0.5) + rand(-140, -20),
          vr: rand(-2.6, 2.6), vs: rand(0.15, 0.45), delay: k * 0.045 + rand(0, 0.06),
        });
      }
    }
    s2.classList.add('shattered');
    // reloj del estallido: en cámara lenta empieza al 25 % de velocidad y acelera a normal
    let simT = 0, lastNow = performance.now();
    const t0 = lastNow;
    fxGlass.extra = (ctx, now) => {
      const real = (now - t0) / 1000;
      const dt = Math.min(0.05, (now - lastNow) / 1000); lastNow = now;
      simT += dt * (slow ? 0.25 + 0.75 * clamp((real - 0.45) / 0.7, 0, 1) : 1);
      const t = simT;
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      // la energía de Doom estalla desde abajo de la pantalla y se apaga
      const fl = Math.max(0, 1 - t / 1.1);
      if (fl > 0) {
        const rg = ctx.createRadialGradient(g.cx, g.cy, 0, g.cx, g.cy, Math.max(W, H) * (0.5 + t));
        rg.addColorStop(0, `rgba(200,255,215,${(0.9 * fl).toFixed(3)})`);
        rg.addColorStop(0.25, `rgba(60,255,130,${(0.45 * fl).toFixed(3)})`);
        rg.addColorStop(1, 'rgba(20,120,50,0)');
        ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
      }
      for (const c of cells) {
        const tt = Math.max(0, t - c.delay);
        const x = c.vx * tt, y = c.vy * tt + 0.5 * 1500 * tt * tt;
        const s = Math.max(0.3, 1 - c.vs * tt);
        ctx.save();
        ctx.translate(c.cx + x, c.cy + y); ctx.rotate(c.vr * tt); ctx.scale(s, s); ctx.translate(-c.cx, -c.cy);
        ctx.beginPath();
        c.poly.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.save(); ctx.clip();
        ctx.drawImage(snap, c.bx * dpr, c.by * dpr, c.bw * dpr, c.bh * dpr, c.bx, c.by, c.bw, c.bh);
        if (tt > 0) { ctx.fillStyle = `rgba(0,0,0,${Math.min(0.75, tt * 0.7)})`; ctx.fillRect(c.bx, c.by, c.bw, c.bh); }
        ctx.restore();
        ctx.strokeStyle = `rgba(120,255,160,${Math.max(0.15, 0.7 - t * 0.5).toFixed(3)})`; ctx.lineWidth = 1.1; ctx.stroke(); // canto encendido
        ctx.restore();
      }
    };
    fxGlass.kick();
    // polvo de la superficie rota + chispas de energía verde
    for (let i = 0; i < 110; i++) {
      const a = rand(0, 6.28), r = rand(0, 60);
      fxGlass.add({ t: 'grain', x: g.cx + Math.cos(a) * r, y: g.cy + Math.sin(a) * r,
        vx: Math.cos(a) * rand(60, 380), vy: Math.sin(a) * rand(60, 300) - 80, g: 1300, drag: 0.99,
        s: rand(0.6, 2), c: pick(['60,64,58', '110,118,104', '200,210,200']), life: rand(0.8, 1.6) });
    }
    for (let i = 0; i < 90; i++) {
      const a = rand(0, 6.28), r = rand(0, 40);
      ember(fxGlass, g.cx + Math.cos(a) * r, g.cy + Math.sin(a) * r, {
        vx: [Math.cos(a) * 80 - 40, Math.cos(a) * 420 + 40], vy: [Math.sin(a) * 80 - 160, Math.sin(a) * 320 - 40],
        g: 160, life: [0.7, 1.8], s: [0.7, 2], c: GREEN_SPARKS });
    }
  }
  let decisionOn = false, decisionDone = false;
  let noCount = 0, siGrow = 1;
  let toastTimer;

  function toast(msg, ms = 2200) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), ms);
  }

  async function scene3() {
    $('#choices').classList.add('on');
    startMusic(2000);
    mediaOk(vBoton, 6000).then((ok) => {
      if (ok) { si.classList.add('has-video'); vBoton.play().catch(() => {}); }
      else vBoton.remove();
    });
    await typeInto($('#qA'), esc(C.pregunta), { speed: 50, speak: true });
    const ql = $('#qLogo');
    if (C.preguntaLogo) {
      ql.src = C.preguntaLogo;
      await sleep(250);
      ql.classList.add('on');
      await sleep(900);
    } else ql.remove();
    if (C.preguntaFin) await typeInto($('#qB'), esc(C.preguntaFin), { speed: 50, speak: true });
    decisionOn = true;
  }

  // centro del "No" en coordenadas de la escena
  function noCenter() {
    const s2r = rectLocal($('#s2')), n = rectLocal(no);
    return { x: n.left - s2r.left + n.width / 2, y: n.top - s2r.top + n.height / 2, w: n.width, h: n.height };
  }
  // el "No" se esfuma en humo y reaparece en otro lugar
  function moveNo() {
    fxDecision.resize();
    const c = noCenter();
    smokePuff(fxDecision, c.x, c.y, { n: 7, spread: c.w * 0.35, size: [c.h * 1.6, c.h * 3], a: [0.25, 0.42] });
    no.classList.add('moving');
    setTimeout(() => {
      placeNo();
      setTimeout(() => {
        no.classList.remove('moving');
        const c2 = noCenter();
        smokePuff(fxDecision, c2.x, c2.y, { n: 4, spread: c2.w * 0.3, size: [c2.h * 1.2, c2.h * 2.2], a: [0.15, 0.28], life: [0.7, 1.2] });
      }, 470);
    }, 140);
  }

  function placeNo() {
    const area = rectLocal($('#choices'));
    const sr = rectLocal(si);
    const sx = sr.left + sr.width / 2 - area.left, sy = sr.top + sr.height / 2 - area.top;
    const curX = no.offsetLeft + no.offsetWidth / 2, curY = no.offsetTop + no.offsetHeight / 2;
    const scale = parseFloat(no.style.getPropertyValue('--s')) || 1;
    const half = (no.offsetWidth * scale) / 2 + 12;
    const hh = (no.offsetHeight * scale) / 2 + 8;
    const q = rectLocal($('#question'));
    const avoid = [
      { l: area.width * 0.36, t: 0, r: area.width * 0.66, b: area.height * 0.62 },
      { l: q.left - area.left - 10, t: q.top - area.top - 10, r: q.right - area.left + 10, b: q.bottom - area.top + 10 },
    ];
    const hits = (x, y) => avoid.some((z) => x + half > z.l && x - half < z.r && y + hh > z.t && y - hh < z.b);
    let best = null;
    for (let i = 0; i < 60; i++) {
      const x = rand(half, Math.max(half, area.width - half)), y = rand(area.height * 0.12, area.height * 0.9);
      const dSi = Math.hypot(x - sx, y - sy), dCur = Math.hypot(x - curX, y - curY);
      if (dSi > sr.width / 2 + 60 && dCur > 110 && !hits(x, y)) { best = { x, y }; break; }
    }
    if (!best) best = { x: curX < area.width / 2 ? area.width - half : half, y: area.height * 0.88 };
    no.style.left = best.x + 'px';
    no.style.top = best.y + 'px';
  }

  // el "No" se quema: un borde incandescente lo consume, con humo, brasas y ceniza
  function destroyNo() {
    fxDecision.resize();
    const c = noCenter();
    const bx = c.x - c.w / 2, by = c.y - c.h / 2;
    vibrate([30, 20, 60, 20, 40]);
    no.classList.remove('glitching');
    no.classList.add('burning');
    const dur = 1400, t0 = performance.now();
    const f = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      no.style.setProperty('--burn', k.toFixed(3));
      const ex = bx + c.w * k;
      if (k < 1) {
        if (Math.random() < 0.55) {
          smokePuff(fxDecision, ex, by + rand(0, c.h), { n: 1, spread: 3, size: [c.h * 0.9, c.h * 1.8], grow: [30, 70],
            vy: [-60, -25], vx: [-10, 25], a: [0.18, 0.32], sprite: pick([SMOKE_LIGHT, SMOKE_DARK]), life: [1.2, 2.2] });
        }
        ember(fxDecision, ex + rand(-3, 2), by + rand(0, c.h), { vy: [-130, -30], vx: [-25, 45], life: [0.5, 1.3], s: [0.5, 1.3] });
        fxDecision.add({ t: 'grain', x: ex + rand(-4, 2), y: by + rand(0, c.h), vx: rand(-10, 35), vy: rand(-70, -15),
          turb: 40, g: -12, drag: 0.99, s: rand(0.8, 2.2), c: pick(['40,38,36', '70,66,62', '25,24,23', '110,104,98']), life: rand(1.2, 2.6) });
        requestAnimationFrame(f);
      } else {
        smokePuff(fxDecision, bx + c.w, c.y, { n: 4, size: [c.h * 1.4, c.h * 2.6], vy: [-50, -20], life: [1.4, 2.2] });
        setTimeout(() => no.remove(), 150);
      }
    };
    requestAnimationFrame(f);
    toast('Doom ha decidido por ti.', 2800);
    siGrow = 1.4;
    si.style.setProperty('--grow', siGrow);
  }

  // grieta del multiverso: humo verde que se arremolina y deja ver el mensaje
  function multiverseRift() {
    fxDecision.resize();
    const s2r = rectLocal($('#s2')), p = rectLocal($('#portal'));
    const cx = p.left - s2r.left + p.width / 2, cy = p.top - s2r.top + p.height / 2;
    for (let i = 0; i < 24; i++) {
      const a = rand(0, 6.28), r = rand(10, fxDecision.H * 0.22);
      fxDecision.add({
        t: 'smoke', x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r * 0.6,
        vx: -Math.sin(a) * rand(30, 60), vy: Math.cos(a) * rand(15, 35) - 8, drag: 0.985,
        s: fxDecision.H * rand(0.25, 0.45), gr: rand(30, 70), rot: rand(0, 6.28), vr: rand(0.4, 1.1) * (Math.random() < 0.5 ? -1 : 1),
        a: rand(0.4, 0.65), sprite: pick([SMOKE_GREEN, SMOKE_GREEN, SMOKE_DARK]), life: rand(2.4, 3.4),
      });
    }
  }

  no.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!decisionOn || decisionDone || noCount >= 5) return;
    noCount++;
    vibrate(25);
    siGrow = Math.min(1.45, 1 + noCount * 0.1);
    si.style.setProperty('--grow', siGrow);
    restartClass(si, 'nudge');

    if (noCount === 1) {
      moveNo();
    } else if (noCount === 2) {
      no.textContent = '¿Segura?';
      no.style.setProperty('--s', 0.88);
      moveNo();
      toast('Piénsalo bien...');
    } else if (noCount === 3) {
      no.textContent = 'Doom no acepta un no';
      no.style.setProperty('--s', 0.75);
      moveNo();
      toast('Esa respuesta no está permitida.');
    } else if (noCount === 4) {
      no.textContent = 'ERROR_616';
      no.style.setProperty('--s', 0.7);
      no.classList.add('glitching');
      moveNo();
      toast('Esa opción no existe en esta realidad.', 2600);
      const portal = $('#portal');
      multiverseRift();
      portal.classList.remove('off');
      setTimeout(() => portal.classList.add('on'), 350);
      setTimeout(() => { portal.classList.add('off'); }, 2600);
      setTimeout(() => { portal.classList.remove('on', 'off'); }, 3400);
    } else {
      destroyNo();
    }
  });
  no.addEventListener('click', (e) => e.preventDefault());

  // ---- el botón SÍ: mantener presionado ----
  const HOLD_MS = 2000;
  let holding = false, prog = 0, holdRaf = 0, lastT = 0, lastVib = 0, downAt = 0;

  function holdLoop(now) {
    const dt = now - lastT; lastT = now;
    prog = clamp(prog + (holding ? dt / HOLD_MS : -dt / 500), 0, 1);
    si.style.setProperty('--p', prog);
    // el vidrio se agrieta y no "sana" aunque suelte el dedo
    const target = clamp((prog - 0.12) / 0.88, 0, 1);
    if (target > crackP) {
      if (glass && glass.ringR.some((r) => r > glass.D * Math.pow(crackP, 1.15) && r <= glass.D * Math.pow(target, 1.15))) vibrate(18);
      crackP = target;
    }
    // temblor creciente y suave (senos, no saltos)
    const a = prog * prog * 5, t = now / 1000;
    app.style.transform = prog > 0.02
      ? `translate(${(Math.sin(t * 61) + Math.sin(t * 97)) * a * 0.5}px, ${(Math.sin(t * 73) + Math.sin(t * 89)) * a * 0.5}px)`
      : '';
    // chispas de energía verde que se escapan de las grietas
    if (holding && glass && crackP > 0.05 && Math.random() < 0.35 + crackP * 0.5) {
      const reach = glass.D * Math.pow(crackP, 1.15);
      for (let k = 0; k < 4; k++) {
        const q = glass.grains[(Math.random() * glass.grains.length) | 0];
        if (q && q.d < reach) {
          ember(fxGlass, q.x, q.y, { vy: [-90, -20], vx: [-25, 25], g: -20, life: [0.6, 1.6], s: [0.5, 1.5], c: GREEN_SPARKS });
          break;
        }
      }
    }
    if (holding && now - lastVib > 160) { vibrate(Math.round(12 + prog * 60)); lastVib = now; }

    if (prog >= 1) { holdRaf = 0; sealed(); return; }
    if (prog <= 0 && !holding) { holdRaf = 0; app.style.transform = ''; return; }
    holdRaf = requestAnimationFrame(holdLoop);
  }

  si.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (!decisionOn || decisionDone) return;
    try { si.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
    holding = true; downAt = performance.now();
    ensureGlass();
    if (!holdRaf) { lastT = performance.now(); holdRaf = requestAnimationFrame(holdLoop); }
  });
  const release = () => {
    if (!holding) return;
    holding = false;
    if (!decisionDone && performance.now() - downAt < 450 && prog < 0.3) {
      toast('Mantén presionado para sellar el pacto');
      restartClass(si, 'nudge');
    }
  };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => si.addEventListener(ev, release));
  si.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  /* ============================================================
     EL MJOLNIR: sale del fondo de la imagen de Doom en cámara lenta,
     envuelto en rayos, y rompe el vidrio (modelo 3D con Three.js)
     ============================================================ */
  const MJ_IMPACT = 1.35;   // segundo del impacto (coincide con el trueno de mjolnir.m4a)
  const sfxMjolnir = makeAudio(C.sonidoMjolnir);
  const fxLight = FX($('#fxLightning'));

  function canvasTexture(T, w, h, paint, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    paint(c.getContext('2d'), w, h);
    const tx = new T.CanvasTexture(c);
    tx.wrapS = tx.wrapT = T.RepeatWrapping;
    if (repeat) tx.repeat.set(repeat[0], repeat[1]);
    return tx;
  }

  // reflejos para el metal: cielo de tormenta (arriba oscuro, horizonte claro)
  function stormEnv(T) {
    const faces = [0, 1, 2, 3, 4, 5].map((i) => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const x = c.getContext('2d');
      const g = x.createLinearGradient(0, 0, 0, 64);
      if (i === 2) { g.addColorStop(0, '#141a24'); g.addColorStop(1, '#222a36'); }        // arriba
      else if (i === 3) { g.addColorStop(0, '#08090b'); g.addColorStop(1, '#040505'); }   // abajo
      else { g.addColorStop(0, '#07090c'); g.addColorStop(0.47, '#0b0e12'); g.addColorStop(0.53, i === 0 ? '#b9c6d4' : '#55606e'); g.addColorStop(0.6, '#0a0c10'); g.addColorStop(1, '#030405'); }
      x.fillStyle = g; x.fillRect(0, 0, 64, 64);
      return c;
    });
    const tex = new T.CubeTexture(faces);
    tex.needsUpdate = true;
    return tex;
  }

  function buildMjolnir(T) {
    const env = stormEnv(T);
    // grabado celta en relieve para la cabeza
    const engrave = canvasTexture(T, 512, 512, (x, w, h) => {
      x.fillStyle = '#888'; x.fillRect(0, 0, w, h);
      x.strokeStyle = '#2c2c2c'; x.lineCap = 'round';
      x.lineWidth = 10; x.strokeRect(26, 26, w - 52, h - 52);
      x.lineWidth = 5; x.strokeRect(48, 48, w - 96, h - 96);
      x.lineWidth = 7;
      for (let k = 0; k < 3; k++) {                       // nudos entrelazados
        const cx = w / 2, cy = h / 2, r = 60 + k * 44;
        x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
      }
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        x.beginPath(); x.moveTo(w / 2 + Math.cos(ang) * 60, h / 2 + Math.sin(ang) * 60);
        x.quadraticCurveTo(w / 2 + Math.cos(ang + 0.5) * 170, h / 2 + Math.sin(ang + 0.5) * 170, w / 2 + Math.cos(ang + 1) * 148, h / 2 + Math.sin(ang + 1) * 148);
        x.stroke();
      }
      for (let i = 0; i < 4000; i++) {                    // desgaste y rayones
        x.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.06)';
        x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1);
      }
    }, [1.6, 1.6]);
    const leather = canvasTexture(T, 128, 256, (x, w, h) => {
      x.fillStyle = '#777'; x.fillRect(0, 0, w, h);
      x.strokeStyle = '#2a2a2a'; x.lineWidth = 7;
      for (let y = -w; y < h + w; y += 22) { x.beginPath(); x.moveTo(0, y); x.lineTo(w, y + w * 0.45); x.stroke(); }
    }, [1, 3]);
    // rugosidad irregular: zonas pulidas por el uso y zonas mates
    const rough = canvasTexture(T, 256, 256, (x, w, h) => {
      x.fillStyle = '#7a7a7a'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 260; i++) {
        const r = 6 + Math.random() * 30;
        const gg = x.createRadialGradient(0, 0, 0, 0, 0, r);
        const v = Math.random() < 0.5 ? 40 : 200;
        gg.addColorStop(0, `rgba(${v},${v},${v},.35)`); gg.addColorStop(1, `rgba(${v},${v},${v},0)`);
        x.save(); x.translate(Math.random() * w, Math.random() * h); x.fillStyle = gg; x.fillRect(-r, -r, r * 2, r * 2); x.restore();
      }
    }, [2, 2]);
    // uru oscuro: metal casi negro, reflejos duros y grabado profundo (pesa, no parece cartón)
    const metal = new T.MeshStandardMaterial({ color: 0x3a3e44, metalness: 0.96, roughness: 0.34, roughnessMap: rough, bumpMap: engrave, bumpScale: 0.09, envMap: env, envMapIntensity: 1.25 });
    const darkMetal = new T.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.95, roughness: 0.3, envMap: env, envMapIntensity: 1.2 });
    const leatherMat = new T.MeshStandardMaterial({ color: 0x3a2417, metalness: 0.05, roughness: 0.82, bumpMap: leather, bumpScale: 0.03 });

    const g = new T.Group();
    // cabeza: bloque con aristas biseladas; la cara superior (grabada) mira a la cámara al volar
    const W = 1.05, Dz = 0.66, R = 0.07;
    const sh = new T.Shape();
    sh.moveTo(-W / 2 + R, -Dz / 2); sh.lineTo(W / 2 - R, -Dz / 2); sh.quadraticCurveTo(W / 2, -Dz / 2, W / 2, -Dz / 2 + R);
    sh.lineTo(W / 2, Dz / 2 - R); sh.quadraticCurveTo(W / 2, Dz / 2, W / 2 - R, Dz / 2);
    sh.lineTo(-W / 2 + R, Dz / 2); sh.quadraticCurveTo(-W / 2, Dz / 2, -W / 2, Dz / 2 - R);
    sh.lineTo(-W / 2, -Dz / 2 + R); sh.quadraticCurveTo(-W / 2, -Dz / 2, -W / 2 + R, -Dz / 2);
    const headGeo = new T.ExtrudeGeometry(sh, { depth: 0.6, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 4, curveSegments: 6 });
    headGeo.center();
    headGeo.rotateX(Math.PI / 2);                           // la cara grabada queda arriba (+Y)
    g.add(new T.Mesh(headGeo, metal));
    // mango de cuero, collar, pomo y correa
    const handle = new T.Mesh(new T.CylinderGeometry(0.072, 0.082, 1.05, 24), leatherMat);
    handle.position.y = -0.3 - 0.52; g.add(handle);
    const collar = new T.Mesh(new T.CylinderGeometry(0.1, 0.1, 0.1, 24), darkMetal);
    collar.position.y = -0.33; g.add(collar);
    const pommel = new T.Mesh(new T.CylinderGeometry(0.11, 0.095, 0.14, 24), darkMetal);
    pommel.position.y = -1.4; g.add(pommel);
    const strap = new T.Mesh(new T.TorusGeometry(0.13, 0.022, 10, 28), leatherMat);
    strap.position.set(0, -1.6, 0); strap.rotation.y = Math.PI / 2; g.add(strap);
    return g;
  }

  let MJ = null;
  function initMjolnir() {
    if (MJ !== null) return MJ;
    MJ = false;
    const T = window.THREE;
    if (!T) return MJ;                                     // sin Three.js: rayos y sonido igual
    try {
      const cv = $('#mjolnirGL');
      const renderer = new T.WebGLRenderer({ canvas: cv, alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
      renderer.setClearColor(0x000000, 0);
      renderer.outputEncoding = T.sRGBEncoding;
      renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(38, 1, 0.05, 300);
      camera.position.set(0, 0, 6);
      scene.add(new T.AmbientLight(0x1a222c, 0.25));
      const key = new T.DirectionalLight(0xe8f4ff, 1.3); key.position.set(-3, 4, 5); scene.add(key);
      const rim = new T.DirectionalLight(0x4fe3ff, 2.6); rim.position.set(3, 2, -4); scene.add(rim);
      const rim2 = new T.DirectionalLight(0x2fc8e6, 1.4); rim2.position.set(-4, -1, -3); scene.add(rim2);
      const boltLight = new T.PointLight(0x5ff0ff, 0, 8); scene.add(boltLight);
      // pivot: posición y orientación de vuelo · spin: el martillo gira sobre su mango
      const pivot = new T.Group(); scene.add(pivot);
      const spin = new T.Group(); pivot.add(spin);
      spin.add(buildMjolnir(T));
      pivot.rotation.set(0.95, -0.35, 0.25);              // vista de tres cuartos: cabeza, costado y mango visibles
      // el metal brilla con energía turquesa
      const glowMats = [];
      spin.traverse((o) => {
        if (o.isMesh && o.material.metalness > 0.5 && glowMats.indexOf(o.material) < 0) {
          o.material.emissive = new T.Color(0x0a3b45);
          o.material.emissiveIntensity = 0.12;
          glowMats.push(o.material);
        }
      });
      MJ = { T, cv, renderer, scene, camera, pivot, spin, boltLight, glowMats };
    } catch (e) { MJ = false; }
    return MJ;
  }

  // punto de la pantalla (px) → punto 3D a la profundidad z dada
  function screenToWorld(mj, x, y, W, H, z) {
    const T = mj.T;
    const v = new T.Vector3((x / W) * 2 - 1, -(y / H) * 2 + 1, 0.5).unproject(mj.camera);
    const dir = v.sub(mj.camera.position).normalize();
    const t = (z - mj.camera.position.z) / dir.z;
    return mj.camera.position.clone().add(dir.multiplyScalar(t));
  }

  // rayo quebrado con ramas, dibujado con resplandor
  function boltPath(a, b, disp, depth, out) {
    if (depth === 0) { out.push(b); return; }
    const m = { x: (a.x + b.x) / 2 + rand(-disp, disp), y: (a.y + b.y) / 2 + rand(-disp, disp) };
    boltPath(a, m, disp / 2, depth - 1, out);
    boltPath(m, b, disp / 2, depth - 1, out);
  }
  function drawBolt(ctx, a, b, intensity) {
    const pts = [a];
    boltPath(a, b, Math.hypot(b.x - a.x, b.y - a.y) * 0.22, 6, pts);
    [[13, `rgba(40,210,240,${0.17 * intensity})`], [5, `rgba(110,240,255,${0.58 * intensity})`], [1.7, `rgba(235,255,255,${0.97 * intensity})`]].forEach(([w, c]) => {
      ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    });
    // una rama corta
    if (pts.length > 8 && Math.random() < 0.7) {
      const s = pts[(pts.length * rand(0.3, 0.7)) | 0];
      const ang = Math.atan2(b.y - a.y, b.x - a.x) + rand(-1, 1);
      const len = Math.hypot(b.x - a.x, b.y - a.y) * rand(0.2, 0.45);
      const br = [s];
      boltPath(s, { x: s.x + Math.cos(ang) * len, y: s.y + Math.sin(ang) * len }, len * 0.25, 4, br);
      ctx.strokeStyle = `rgba(150,245,255,${0.6 * intensity})`; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(br[0].x, br[0].y);
      for (let i = 1; i < br.length; i++) ctx.lineTo(br[i].x, br[i].y);
      ctx.stroke();
    }
  }

  // vuelo del martillo: resuelve en el instante del impacto; luego sigue de frente hasta perderse en la cámara
  const TURQ_SPARKS = ['120,240,255', '60,220,240', '200,255,255', '255,255,255'];
  function mjolnirStrike(target) {
    return new Promise((resolve) => {
      const s2 = $('#s2');
      const storm = $('#stormLight');
      const tint = $('#stormTint');
      fxLight.resize();
      const W = fxLight.W, H = fxLight.H;
      const mj = initMjolnir();
      const start = { x: W * 0.36, y: H * 0.2 };            // nace en la niebla, detrás de Doom
      const THROUGH = 0.4;                                   // del impacto hasta pasar la cámara (sin frenar)
      if (mj) {
        mj.cv.style.display = 'block';
        mj.cv.style.opacity = '1';
        mj.cv.style.filter = '';
        mj.renderer.setSize(W, H, false);
        mj.camera.aspect = W / H; mj.camera.updateProjectionMatrix();
        mj.camera.updateMatrixWorld(); // sin esto, los puntos se calculan antes de ubicar la cámara
        mj.pivot.visible = false;
      }
      const t0 = performance.now();
      const FLY_FROM = 0.75;                                 // aparece tarde y cruza rápido (0.6 s hasta el vidrio)
      // distancia a la cámara: se acorta cada vez más rápido, de forma continua antes y después del impacto
      // ln(d) = ln(32) - (0.1·τ + 5.89·τ²) → d = 32 al aparecer, 3.6 en el vidrio, ~0.08 al pasar la cámara
      const camDist = (tau) => 32 * Math.exp(-(0.1 * tau + 5.89 * tau * tau));
      // relámpagos en el cielo, al ritmo de los truenos del sonido (0.12 s lejano, 0.78 s cercano)
      const flashAt = [0.08, 0.18, 0.76, 0.84, 1.08, 1.2];
      let impacted = false, bolts = [], lastBolt = 0, done = false, skyBolts = [], skyUntil = 0, lastSky = -1;
      const frame = (now) => {
        const t = (now - t0) / 1000;
        let sky = 0;
        flashAt.forEach((f) => { if (t > f && t < f + 0.1) sky = Math.max(sky, 0.85 * (1 - (t - f) / 0.1)); });
        let sx = start.x, sy = start.y, size = 4, visible = false, k = 0;
        if (mj && t >= FLY_FROM) {
          const T = mj.T;
          const u = Math.min(1, (t - FLY_FROM) / (MJ_IMPACT - FLY_FROM));
          const z = mj.camera.position.z - camDist(Math.min(t, MJ_IMPACT + THROUGH) - FLY_FROM);
          let pos;
          if (u < 1) {
            // en pantalla llega rápido a la grieta (sin frenar); la profundidad acelera hacia la cámara
            const e = 1 - Math.pow(1 - u, 1.6);
            const px = lerp(start.x, target.x, e), py = lerp(start.y, target.y, e) - Math.sin(u * Math.PI) * H * 0.06;
            pos = screenToWorld(mj, px, py, W, H, z);
          } else {
            // atraviesa el vidrio y sigue DE FRENTE a la cámara, agrandándose hasta perderse
            k = Math.min(1, (t - MJ_IMPACT) / THROUGH);
            const e = k * k * (3 - 2 * k);
            const px = lerp(target.x, W * 0.52, e), py = lerp(target.y, H * 0.5, e);
            pos = screenToWorld(mj, px, py, W, H, z);
            mj.cv.style.filter = `blur(${(k * k * 9).toFixed(1)}px)`;   // desenfoque de velocidad al rozar la cámara
            mj.cv.style.opacity = (k < 0.65 ? 1 : Math.max(0, 1 - (k - 0.65) / 0.35)).toFixed(3);
          }
          mj.pivot.position.copy(pos);
          mj.spin.rotation.y = t * 4.2;                      // gira sobre su mango
          mj.pivot.rotation.x = 0.95 + Math.sin(t * 2.2) * 0.08;
          mj.pivot.visible = t < MJ_IMPACT + THROUGH;
          visible = mj.pivot.visible;
          mj.boltLight.position.copy(pos).add(new T.Vector3(0.4, 0.6, 1.2));
          mj.boltLight.intensity = visible ? rand(2.5, 6.5) : 0;
          mj.glowMats.forEach((m) => { m.emissiveIntensity = rand(0.05, 0.28); });   // el metal vibra de energía
          mj.renderer.render(mj.scene, mj.camera);
          const pr = pos.clone().project(mj.camera);
          sx = (pr.x + 1) / 2 * W; sy = (1 - pr.y) / 2 * H;
          size = Math.max(6, 260 / Math.max(0.6, mj.camera.position.z - pos.z));
          if (qs.has('debug')) (window.__mjlog = window.__mjlog || []).push([+t.toFixed(2), sx | 0, sy | 0, size | 0, +pos.z.toFixed(2)]);
        } else if (!mj && t >= FLY_FROM) {                    // sin 3D: solo la bola de rayos que se acerca
          const u = Math.min(1, (t - FLY_FROM) / (MJ_IMPACT - FLY_FROM));
          sx = lerp(start.x, target.x, Math.pow(u, 2.4)); sy = lerp(start.y, target.y, Math.pow(u, 2.4));
          size = lerp(6, 160, Math.pow(u, 2.4)); visible = t < MJ_IMPACT;
        }
        // rayos turquesa alrededor del martillo (más y más largos, cambian cada ~55 ms)
        if (visible && now - lastBolt > 55) {
          lastBolt = now;
          bolts = [];
          const n = 5 + ((Math.random() * 5) | 0);
          for (let i = 0; i < n; i++) {
            const ang = rand(0, Math.PI * 2), len = size * rand(1, 2.8);
            bolts.push({ a: { x: sx + rand(-size * 0.2, size * 0.2), y: sy + rand(-size * 0.2, size * 0.2) }, b: { x: sx + Math.cos(ang) * len, y: sy + Math.sin(ang) * len } });
          }
          if (Math.random() < 0.5) bolts.push({ a: { x: sx, y: sy }, b: { x: rand(0, W), y: Math.random() < 0.5 ? 0 : rand(0, H) } });
        }
        // relámpagos que cruzan el cielo detrás de Doom en cada destello
        const flashIdx = flashAt.findIndex((f) => t > f && t < f + 0.03);
        if (flashIdx >= 0 && flashIdx !== lastSky) {
          lastSky = flashIdx;
          skyUntil = t + 0.12;
          skyBolts = Array.from({ length: 1 + (Math.random() < 0.5 ? 1 : 0) }, () => ({ a: { x: rand(W * 0.05, W * 0.95), y: -10 }, b: { x: rand(W * 0.1, W * 0.9), y: rand(H * 0.35, H * 0.75) } }));
        }
        fxLight.extra = (ctx) => {
          ctx.globalCompositeOperation = 'lighter';
          if (t < skyUntil) skyBolts.forEach((bo) => drawBolt(ctx, bo.a, bo.b, rand(0.7, 1)));
          if (visible) bolts.forEach((bo) => drawBolt(ctx, bo.a, bo.b, rand(0.6, 1)));
        };
        fxLight.kick();
        // chispas turquesa que va soltando el martillo
        if (visible && size > 8) {
          for (let i = 0; i < 2; i++) {
            ember(fxLight, sx + rand(-size * 0.35, size * 0.35), sy + rand(-size * 0.35, size * 0.35),
              { vx: [-140, 140], vy: [-90, 170], g: 140, life: [0.35, 1], s: [0.5, 1.7], c: TURQ_SPARKS });
          }
        }
        // la página se tiñe de turquesa poco a poco mientras se acerca
        const approach = t < FLY_FROM ? 0 : Math.min(1, (t - FLY_FROM) / (MJ_IMPACT - FLY_FROM));
        let tintV = 0.58 * Math.pow(approach, 1.5) + sky * 0.18;
        if (impacted) tintV = 0.65 + 0.3 * k;
        if (t > MJ_IMPACT + THROUGH) tintV = Math.max(0, 0.95 - (t - MJ_IMPACT - THROUGH) * 0.8);
        tint.style.opacity = clamp(tintV, 0, 1).toFixed(3);
        // halo de luz que sigue al martillo + destello final al pasar la cámara
        const glow = visible ? clamp(size / 170, 0.18, 1) * rand(0.6, 1) : 0;
        const passFlash = impacted && k > 0.75 ? (k - 0.75) / 0.25 : 0;
        const afterFlash = t > MJ_IMPACT + THROUGH ? Math.max(0, 1 - (t - MJ_IMPACT - THROUGH) / 0.6) : 0;
        storm.style.setProperty('--lx', (sx / W) * 100 + '%');
        storm.style.setProperty('--ly', (sy / H) * 100 + '%');
        storm.style.opacity = Math.max(sky, glow, passFlash, afterFlash).toFixed(3);
        if (!impacted && t >= MJ_IMPACT) {
          impacted = true;
          s2.classList.add('mj-through');                    // atraviesa el vidrio hacia la cámara
          resolve({ x: sx, y: sy });
          for (let i = 0; i < 70; i++) ember(fxLight, sx, sy, { vx: [-560, 560], vy: [-460, 340], g: 300, life: [0.4, 1.3], s: [0.6, 2], c: TURQ_SPARKS });
        }
        if (t < MJ_IMPACT + THROUGH + 1.3) requestAnimationFrame(frame);
        else if (!done) {
          done = true;
          fxLight.extra = null;
          storm.style.opacity = '0';
          tint.style.opacity = '0';
          if (mj) { mj.cv.style.display = 'none'; mj.cv.style.filter = ''; mj.renderer.dispose(); }
        }
      };
      requestAnimationFrame(frame);
    });
  }

  async function sealed() {
    decisionDone = true; holding = false;
    app.style.transform = '';
    crackP = 1;
    vibrate([30, 40, 30, 40, 30, 40, 60]);
    SFX.impact(1);
    fadeAudio(musica, 0.25, 900);
    playAudio(sfxMjolnir, 1);  // electricidad que crece → trueno + vidrio en el impacto
    const ch = $('#choices');
    ch.style.transition = 'opacity .35s ease';
    ch.style.opacity = '0';
    toastEl.classList.remove('on');
    // el Mjolnir sale del fondo en cámara lenta y golpea justo donde está la grieta
    await mjolnirStrike({ x: glass.cx, y: glass.cy });
    vibrate([200, 40, 120, 40, 300]);
    shatter({ slow: true });   // el vidrio estalla en cámara lenta y luego a velocidad normal
    await sleep(2100);
    await fadeToBlack(600);
    fxGlass.extra = null;
    scene4();
  }

  /* ============================================================
     ESCENA 4 · Cíclope · ráfaga óptica
     ============================================================ */
  let ciclopeOk = false;

  function eyePoint() {
    const s4r = rectLocal($('#s4'));
    const hb = rectLocal($('.holo-img'));
    let box = hb, ex = C.ojosCiclope.x / 100, ey = C.ojosCiclope.y / 100;
    if (ciclopeOk) {
      const img = $('#imgCiclope');
      const sc = Math.min(hb.width / img.naturalWidth, hb.height / img.naturalHeight);
      const dw = img.naturalWidth * sc, dh = img.naturalHeight * sc;
      box = { left: hb.left + (hb.width - dw) / 2, top: hb.top + hb.height - dh, width: dw, height: dh };
    } else {
      ex = 0.5; ey = 76 / 260;
    }
    return { x: box.left + box.width * ex - s4r.left, y: box.top + box.height * ey - s4r.top };
  }

  function fan(ctx, O, th, al, L) {
    ctx.beginPath(); ctx.moveTo(O.x, O.y);
    const n = 28;
    for (let i = 0; i <= n; i++) {
      const a = th - al + (2 * al * i) / n;
      ctx.lineTo(O.x + Math.cos(a) * L, O.y + Math.sin(a) * L);
    }
    ctx.closePath();
  }

  // 14 capas del abanico, de la neblina roja exterior (ancha, tenue) al núcleo blanco (estrecho, intenso)
  const BLAST_LAYERS = Array.from({ length: 14 }, (_, i) => {
    const q = i / 13;
    return {
      k: 1.75 * Math.pow(0.74, i),
      a: 0.04 + 0.7 * Math.pow(q, 2.2),
      c: `255,${Math.round(lerp(22, 248, Math.pow(q, 1.4)))},${Math.round(lerp(8, 240, Math.pow(q, 1.6)))}`,
    };
  });

  // cuerpo del rayo → se dibuja en la capa con desenfoque óptico (bordes de luz difusos)
  function drawBlastBody(ctx, O, th, al, L, I) {
    if (I <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const { k, a, c } of BLAST_LAYERS) {
      const A = Math.min(Math.PI * 0.985, al * k);
      const aa = Math.min(1, a * I);
      const g = ctx.createRadialGradient(O.x, O.y, 0, O.x, O.y, L);
      g.addColorStop(0, `rgba(${c},${aa})`);
      g.addColorStop(0.15, `rgba(${c},${aa * 0.92})`);
      g.addColorStop(0.55, `rgba(${c},${aa * 0.55})`);
      g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g;
      fan(ctx, O, th, A, L);
      ctx.fill();
    }
    ctx.restore();
  }

  // estelas de energía que corren hacia afuera (como en la toma de la película):
  // versión ancha en la capa difusa + núcleo fino en la capa nítida
  function drawStreaks(sharp, soft, O, th, al, L, I, streaks, dt) {
    if (I <= 0) return;
    [sharp, soft].forEach((c) => { c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'; });
    for (const s of streaks) {
      s.d += s.sp * dt;
      if (s.d > L) newStreak(s, L, false);
      const a = th + s.off * al * 0.9;
      const cx = Math.cos(a), sy = Math.sin(a);
      const x1 = O.x + cx * s.d, y1 = O.y + sy * s.d;
      const x2 = O.x + cx * (s.d + s.len), y2 = O.y + sy * (s.d + s.len);
      const aa = s.a * Math.min(1, I) * Math.pow(1 - s.d / L, 1.5);
      const w = s.w * (1 + (s.d / L) * 3);
      [[soft, w * 5, aa * 0.5], [sharp, w, aa]].forEach(([c, lw, al2]) => {
        const g = c.createLinearGradient(x1, y1, x2, y2);
        g.addColorStop(0, 'rgba(255,235,220,0)');
        g.addColorStop(0.5, `rgba(255,222,200,${al2})`);
        g.addColorStop(1, 'rgba(255,100,70,0)');
        c.strokeStyle = g; c.lineWidth = lw;
        c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
      });
    }
    [sharp, soft].forEach((c) => c.restore());
  }

  function newStreak(s, L, init) {
    s.off = (Math.random() + Math.random() - 1);       // más estelas al centro del rayo
    s.d = init ? rand(0, L) : rand(0, L * 0.06);
    s.len = rand(0.08, 0.3) * L;
    s.w = rand(0.5, 1.8);
    s.sp = rand(1.4, 3.2) * L;
    s.a = rand(0.12, 0.42);
    return s;
  }

  // destello anamórfico del visor (franja horizontal de luz, como en cine)
  function drawFlare(ctx, O, f, W, H) {
    if (f <= 0) return;
    const ff = Math.min(1, f);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    let r = H * 0.2 * f;
    let g = ctx.createRadialGradient(O.x, O.y, 0, O.x, O.y, r);
    g.addColorStop(0, `rgba(255,255,255,${0.95 * ff})`);
    g.addColorStop(0.14, `rgba(255,190,170,${0.8 * ff})`);
    g.addColorStop(0.45, `rgba(255,45,25,${0.32 * ff})`);
    g.addColorStop(1, 'rgba(255,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(O.x, O.y, r, 0, 7); ctx.fill();

    ctx.translate(O.x, O.y); ctx.scale(11, 0.32);
    r = H * 0.085 * f;
    g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(255,245,240,${0.9 * ff})`);
    g.addColorStop(0.35, `rgba(255,70,45,${0.4 * ff})`);
    g.addColorStop(1, 'rgba(255,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
    ctx.restore();
  }

  // la ráfaga: sale hacia arriba como en el video, luego gira hacia la cámara y la llena de luz
  function opticBlast(eye, scene) {
    fxBeam.resize();
    fxBlast.resize();
    const W = fxBeam.W, H = fxBeam.H;
    const bctx = fxBlast.ctx;
    const L = Math.hypot(W, H) * 1.15;
    const streaks = Array.from({ length: 60 }, () => newStreak({}, L, true));
    // versión corta (~1.6 s menos): el boleto aparece antes
    const T = { charge: 250, up: 500, turn: 650, white: 300 };
    const t0 = performance.now();
    exposureEl.style.setProperty('--ex', (eye.x / W) * 100 + '%');
    exposureEl.style.setProperty('--ey', (eye.y / H) * 100 + '%');
    exposureEl.style.transition = 'none';
    vibrate([30, 60, 30, 40, 60, 30, 120, 30, 200, 30, 300, 30, 400]);
    scene.classList.add('blasting');

    return new Promise((resolve) => {
      let done = false;
      fxBeam.extra = (ctx, now, dt) => {
        const t = now - t0;
        let flare = 0, I = 0, th = -Math.PI / 2, al = 0.14, exp = 0, shake = 0;
        if (t < T.charge) {
          const k = t / T.charge;
          flare = easeIn(k) * 0.9; shake = 2 * k;
        } else if (t < T.charge + T.up) {
          const k = (t - T.charge) / T.up;
          flare = 1; I = easeOut(k); al = lerp(0.14, 0.66, easeOut(k)); shake = 3 + 2 * k;
        } else if (t < T.charge + T.up + T.turn) {
          // Cíclope baja la cabeza hacia la cámara: el rayo gira y se abre
          const k = (t - T.charge - T.up) / T.turn, e = easeInOut(k);
          flare = 1 + e * 0.8; I = 1 + e * 0.9;
          th = lerp(-Math.PI / 2, -0.3, e); al = lerp(0.66, 1.7, e);
          exp = e * 0.4; shake = 5 + 8 * e;
        } else {
          // el rayo apunta directo a la cámara: la luz lo envuelve todo
          const k = Math.min(1, (t - T.charge - T.up - T.turn) / T.white);
          flare = 1.8 + k; I = 1.9; th = -0.3; al = 1.7 + k * 1.4;
          exp = 0.4 + 0.6 * easeIn(k); shake = 13;
          if (k >= 1 && !done) { done = true; resolve(); }
        }
        // parpadeo orgánico de la energía
        const fl = 0.9 + 0.08 * Math.sin(t * 0.083) * Math.sin(t * 0.029 + 1.3) + rand(-0.04, 0.04);
        bctx.clearRect(0, 0, W, H);
        drawBlastBody(bctx, eye, th, al, L, I * fl);
        drawStreaks(ctx, bctx, eye, th, al, L, I * fl, streaks, dt);
        drawFlare(ctx, eye, flare * fl, W, H);
        if (I > 0) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.fillStyle = `rgba(255,40,18,${0.07 * I})`;
          ctx.fillRect(0, 0, W, H);
          // chispas/brasas desprendidas del rayo
          if (Math.random() < 0.8) {
            const d = rand(0.08, 0.55) * L, a = th + rand(-al, al) * 0.7;
            ember(fxBeam, eye.x + Math.cos(a) * d, eye.y + Math.sin(a) * d, {
              vx: [Math.cos(a) * 120 - 60, Math.cos(a) * 320 + 60], vy: [Math.sin(a) * 120 - 60, Math.sin(a) * 320 + 60],
              g: 60, life: [0.6, 1.6], s: [0.8, 2.2],
            });
          }
        }
        exposureEl.style.opacity = exp.toFixed(3);
        const ts = t / 1000;
        scene.style.transform = `translate(${((Math.sin(ts * 47) + Math.sin(ts * 83 + 1)) * shake * 0.5).toFixed(2)}px, ${((Math.sin(ts * 57 + 2) + Math.sin(ts * 91)) * shake * 0.5).toFixed(2)}px) scale(1.04)`;
      };
      fxBeam.kick();
    });
  }

  async function scene4() {
    const s4 = $('#s4');
    show('s4');
    app.style.transform = '';
    const log = $('#hudLog');
    const videoOk = await mediaOk(vCiclope, 5000);
    let eye;

    if (videoOk) {
      s4.classList.add('has-video');
      log.textContent = 'SEÑAL X DETECTADA · OBJETIVO: ' + NAME.toUpperCase();
      // se salta el giro inicial (0.4 s) en video y audio a la vez, para que sigan sincronizados
      const SKIP = Math.min(C.ciclopeSaltar ?? 0.4, Math.max(0, (vCiclope.duration || 0) - 1));
      vCiclope.currentTime = SKIP;
      playCiclopeAudio(SKIP);       // el grito cae justo en el disparo
      await playVideo(vCiclope);
      fadeFromBlack(400);
      await ended(vCiclope);
      eye = mediaPoint(vCiclope, C.ojosCiclopeVideo);
    } else {
      const ic = $('#imgCiclope');
      ic.src = ic.dataset.src; // la imagen de respaldo solo se carga si no hay video
      ciclopeOk = await imgOk(ic);
      if (!ciclopeOk) s4.classList.add('no-ciclope');
      await fadeFromBlack(600);
      $('#holo').classList.add('on');
      log.textContent = 'ENLACE HOLOGRÁFICO ESTABLE';
      await sleep(1300);
      log.textContent = 'OBJETIVO: ' + NAME.toUpperCase();
      playCiclopeAudio();           // sin video: el grito coincide con la salida del rayo
      await sleep(1100);
      eye = eyePoint();
    }

    await opticBlast(eye, s4);

    // pantalla en blanco por la luz del rayo → aparece el boleto "enfriándose"
    fxBeam.extra = null;
    fxBlast.ctx.clearRect(0, 0, fxBlast.W, fxBlast.H);
    s4.style.transform = '';
    prepareTicket();
    const s5 = $('#s5');
    s5.style.transition = 'none';
    s4.style.transition = 'none';
    s5.classList.add('active', 'heat');
    s4.classList.remove('active');
    void s5.offsetWidth;
    s5.style.transition = '';
    s4.style.transition = '';
    s5.classList.add('go');
    scene5();
    requestAnimationFrame(() => requestAnimationFrame(() => s5.classList.remove('heat')));
    exposureEl.style.transition = 'opacity 1.8s cubic-bezier(.2,.6,.2,1)';
    exposureEl.style.opacity = '0';
    ashAndEmbers();
  }

  // ceniza y brasas que caen sobre el boleto después del rayo
  function ashAndEmbers() {
    fxTicket.resize();
    const W = fxTicket.W, H = fxTicket.H;
    let n = 0;
    const iv = setInterval(() => {
      ember(fxTicket, rand(0, W), rand(H * 0.4, H * 1.05), { vy: [-70, -20], vx: [-30, 30], life: [2, 4], s: [0.7, 1.8] });
      fxTicket.add({ t: 'grain', x: rand(0, W), y: rand(-20, H * 0.3), vx: rand(-15, 15), vy: rand(15, 45), turb: rand(10, 30), drag: 1,
        s: rand(1, 2.2), c: pick(['120,112,106', '80,74,70', '160,150,140']), life: rand(3, 5) });
      if (++n > 50) clearInterval(iv);
    }, 90);
  }

  /* ============================================================
     ESCENA 5 · el boleto
     ============================================================ */
  function fmtDate(d) {
    return d.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').toUpperCase();
  }
  function fmtTime(d) {
    return d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  let ticketReady = false;
  function prepareTicket() {
    if (ticketReady) return;
    ticketReady = true;
    const d = new Date(C.fecha);
    const valid = !isNaN(d);
    $('#tTitle').textContent = C.pelicula;
    $('#tName').textContent = NAME.toUpperCase();
    $('#tFecha').textContent = valid ? fmtDate(d) : '—';
    $('#tHora').textContent = valid ? fmtTime(d) : '—';
    $('#tCine').textContent = C.cine;
    $('#tSala').textContent = C.sala;
    $('#tAsiento').textContent = C.asiento;
    $('#tFrom').textContent = FROM ? 'DE: ' + FROM.toUpperCase() : 'TIERRA-616';
    const msg = C.mensajeWhatsapp;
    $('#btnWa').href = C.whatsapp
      ? `https://wa.me/${String(C.whatsapp).replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    initScratch();
  }

  /* ============================================================
     ESCENA 6 · cuenta regresiva final
     ============================================================ */
  function addMonths(d, m) {
    const x = new Date(d.getTime());
    const day = x.getDate();
    x.setDate(1);
    x.setMonth(x.getMonth() + m);
    const last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
    x.setDate(Math.min(day, last));
    return x;
  }
  // meses de calendario reales + días/horas/minutos/segundos restantes
  function countdownParts(now, target) {
    if (target <= now) return [0, 0, 0, 0, 0];
    let m = (target.getFullYear() - now.getFullYear()) * 12 + (target.getMonth() - now.getMonth());
    let anchor = addMonths(now, m);
    while (m > 0 && anchor > target) { m--; anchor = addMonths(now, m); }
    const s = Math.floor((target - anchor) / 1000);
    return [m, Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60];
  }

  function startFinalCountdown() {
    const target = new Date(C.fecha);
    const els = ['#fMo', '#fD', '#fH', '#fM', '#fS'].map((s) => $(s));
    const pad = (n) => String(n).padStart(2, '0');
    const tick = () => {
      const p = isNaN(target) ? [0, 0, 0, 0, 0] : countdownParts(new Date(), target);
      els.forEach((el, i) => {
        const v = pad(p[i]);
        if (el.textContent === v) return;
        // el número que cambia entra con un leve desenfoque
        el.classList.add('tick');
        el.textContent = v;
        requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('tick')));
      });
    };
    tick();
    setInterval(tick, 1000);
  }

  let finalStarted = false;
  async function scene6() {
    if (finalStarted) return;
    finalStarted = true;
    const v = $('#vContador');
    v.play().catch(() => {});
    await fadeToBlack(900);
    const d = new Date(C.fecha);
    const when = isNaN(d) ? '' : `${fmtDate(d)} · ${fmtTime(d)}`;
    $('#finalSub').textContent = [NAME.toUpperCase(), when, String(C.cine || '').toUpperCase()].filter(Boolean).join('  ·  ');
    startFinalCountdown();
    show('s6');
    $('#vBoleto').pause();
    // la música del boleto sigue sonando; el sonido original del contador se suma por debajo
    startBoletoMusic(2000);
    if (C.audioContador) playLoop(C.audioContador, C.volumenContador ?? 0.45, 2500);
    await sleep(300);
    await fadeFromBlack(1600);
    $('#final').classList.add('on');
  }

  let gotMotion = false, motionAsked = false;
  const ticket = $('#ticket');
  function applyTilt(rx, ry) {
    ticket.style.setProperty('--rx', rx.toFixed(2) + 'deg');
    ticket.style.setProperty('--ry', ry.toFixed(2) + 'deg');
    ticket.style.setProperty('--fx', (45 + ry * 3).toFixed(1) + '%');
    ticket.style.setProperty('--fa', (120 + rx * 5).toFixed(1) + 'deg');
  }
  window.addEventListener('deviceorientation', (e) => {
    if (e.beta == null) return;
    gotMotion = true;
    let ang = ROT ? 90 : ((screen.orientation && screen.orientation.angle) || window.orientation || 0);
    ang = ((ang % 360) + 360) % 360;
    let lr, fb;
    if (ang === 90) { lr = e.beta; fb = Math.abs(e.gamma) - 45; }
    else if (ang === 270) { lr = -e.beta; fb = Math.abs(e.gamma) - 45; }
    else { lr = e.gamma; fb = e.beta - 45; }
    applyTilt(clamp(fb, -25, 25) * -0.45, clamp(lr, -25, 25) * 0.6);
  });
  function requestMotion() {
    if (motionAsked) return;
    motionAsked = true;
    const DOE = window.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === 'function') DOE.requestPermission().catch(() => {});
  }
  function idleSway(t) {
    if (!gotMotion) applyTilt(Math.sin(t / 1400) * 4, Math.sin(t / 1100) * 7);
    requestAnimationFrame(idleSway);
  }

  function initScratch() {
    const cv = $('#scratch');
    const ctx = cv.getContext('2d');
    const w = cv.offsetWidth, h = cv.offsetHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    ctx.scale(dpr, dpr);
    const grd = ctx.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#26352b'); grd.addColorStop(0.3, '#8d9c91'); grd.addColorStop(0.5, '#34443a');
    grd.addColorStop(0.72, '#aab8ae'); grd.addColorStop(1, '#26352b');
    ctx.fillStyle = grd; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 600; i++) { ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.18})`; ctx.fillRect(Math.random() * w, Math.random() * h, 1, 1); }
    ctx.textAlign = 'center';
    ctx.fillStyle = '#07100a';
    ctx.font = '700 18px Rajdhani, sans-serif';
    ctx.fillText('◆ CLASIFICADO ◆', w / 2, h / 2 - 8);
    ctx.font = '600 13px Rajdhani, sans-serif';
    ctx.fillText('RASPA CON TU DEDO PARA REVELAR', w / 2, h / 2 + 16);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineWidth = 46; ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    let down = false, last = null, moves = 0, revealed = false;
    const pos = (e) => {
      const b = rectLocal(cv);
      const p = toLocal(e.clientX, e.clientY);
      return { x: (p.x - b.left) * (w / b.width), y: (p.y - b.top) * (h / b.height) };
    };
    const scratchSeg = (a, b) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x + 0.01, b.y); ctx.stroke(); };
    const check = () => {
      if (revealed) return;
      const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
      let clear = 0, tot = 0;
      for (let i = 3; i < d.length; i += 64) { tot++; if (d[i] < 40) clear++; }
      if (clear / tot > 0.5) reveal();
    };
    const reveal = () => {
      revealed = true;
      cv.classList.add('done');
      vibrate([40, 30, 90]);
      // chispas doradas que suben desde el boleto
      fxTicket.resize();
      const tr = rectLocal(ticket), sr = rectLocal($('#s5'));
      for (let i = 0; i < 90; i++) {
        ember(fxTicket, tr.left - sr.left + rand(0, tr.width), tr.top - sr.top + rand(tr.height * 0.3, tr.height),
          { vy: [-220, -50], vx: [-60, 60], life: [1.2, 2.8], s: [0.8, 2] });
      }
    };
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      down = true; last = pos(e);
      try { cv.setPointerCapture(e.pointerId); } catch (err) { /* nada */ }
      scratchSeg(last, last);
    });
    cv.addEventListener('pointermove', (e) => {
      if (!down) return;
      const p = pos(e);
      scratchSeg(last, p); last = p;
      moves++;
      if (moves % 10 === 0) { vibrate(8); check(); }
    });
    const up = () => { if (!down) return; down = false; check(); requestMotion(); };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
  }

  function downloadICS() {
    const d = new Date(C.fecha);
    if (isNaN(d)) return;
    const pad = (n) => String(n).padStart(2, '0');
    const fmt = (x) => `${x.getFullYear()}${pad(x.getMonth() + 1)}${pad(x.getDate())}T${pad(x.getHours())}${pad(x.getMinutes())}00`;
    const icsEsc = (s) => String(s).replace(/([,;\\])/g, '\\$1');
    const end = new Date(d.getTime() + 3 * 3600e3);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Protocolo Doomsday//ES', 'BEGIN:VEVENT',
      `UID:doomsday-${Date.now()}@invitacion`, `DTSTAMP:${stamp}`,
      `DTSTART:${fmt(d)}`, `DTEND:${fmt(end)}`,
      `SUMMARY:🎬 ${icsEsc(C.pelicula)}`,
      `LOCATION:${icsEsc(C.cine)}`,
      `DESCRIPTION:${icsEsc(`Sala ${C.sala} · Asiento ${C.asiento}. Misión aceptada.`)}`,
      'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Hoy es Doomsday', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR',
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'avengers-doomsday.ics';
    document.body.appendChild(a); a.click(); a.remove();
  }

  $('#btnCal').addEventListener('click', downloadICS);
  $('#btnAgain').addEventListener('click', () => {
    const u = new URL(location.href);
    u.searchParams.delete('escena');
    location.href = u.toString();
  });
  // al confirmar por WhatsApp, la cuenta regresiva queda esperando cuando ella vuelva
  $('#btnWa').addEventListener('click', () => { vibrate(30); setTimeout(scene6, 1500); });
  $('#btnNext').addEventListener('click', () => { vibrate(20); scene6(); });

  let s5Started = false;
  function scene5({ direct = false } = {}) {
    if (s5Started) return;
    s5Started = true;
    prepareTicket();
    if (direct) { show('s5'); $('#s5').classList.add('go'); }
    const vb = $('#vBoleto');
    mediaOk(vb, 6000).then((ok) => { if (ok) vb.play().catch(() => {}); else vb.style.display = 'none'; });
    // con el boleto entra la otra música (cuando se apaga el rugido de Cíclope)
    if (direct) startBoletoMusic(2000);
    else setTimeout(() => startBoletoMusic(3000), 1800);
    requestAnimationFrame(idleSway);
  }
})();
