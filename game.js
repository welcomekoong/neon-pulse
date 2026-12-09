(() => {
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const ui = {
    hud: document.getElementById('hud'),
    overlay: document.getElementById('overlay'),
    playBtn: document.getElementById('playBtn'),
    pauseBtn: document.getElementById('pauseBtn'),
    soundBtn: document.getElementById('soundBtn'),
    mobileNova: document.getElementById('mobileNova'),
    scoreVal: document.getElementById('scoreVal'),
    comboVal: document.getElementById('comboVal'),
    waveVal: document.getElementById('waveVal'),
    novaFill: document.getElementById('novaFill'),
    novaHint: document.getElementById('novaHint'),
    subtitle: document.getElementById('subtitle'),
    finalStats: document.getElementById('finalStats'),
    finalScore: document.getElementById('finalScore'),
    bestScore: document.getElementById('bestScore'),
    finalCombo: document.getElementById('finalCombo'),
    finalRank: document.getElementById('finalRank'),
  };

  let W = 0, H = 0, DPR = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = Math.floor(W * DPR);
    canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  // --- Procedural Web Audio Synth Engine ---
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.beatTimer = 0;
      this.beatStep = 0;
      this.bassNotes = [55, 55, 65.41, 73.42, 55, 55, 82.41, 73.42];
    }
    init() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) this.ctx = new AC();
      }
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    }
    tone(freq, dur, type = 'sine', vol = 0.12, slideTo = null) {
      if (this.muted || !this.ctx) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + dur);
    }
    orb(combo) {
      const f = 440 * Math.pow(1.06, Math.min(combo, 18));
      this.tone(f, 0.14, 'triangle', 0.13, f * 1.25);
    }
    graze(combo) {
      const f = 660 + Math.min(combo * 32, 600);
      this.tone(f, 0.08, 'sine', 0.08, f * 1.4);
    }
    dash() {
      this.tone(240, 0.16, 'sawtooth', 0.1, 680);
    }
    nova() {
      this.tone(180, 0.55, 'sawtooth', 0.2, 36);
      this.tone(520, 0.45, 'triangle', 0.15, 110);
    }
    hit() {
      this.tone(150, 0.4, 'sawtooth', 0.22, 32);
    }
    tickBeat(dt, intensity) {
      if (this.muted || !this.ctx) return;
      const interval = Math.max(0.18, 0.28 - intensity * 0.015);
      this.beatTimer += dt;
      if (this.beatTimer >= interval) {
        this.beatTimer -= interval;
        const note = this.bassNotes[this.beatStep % this.bassNotes.length];
        this.tone(note, 0.14, 'triangle', 0.075, note * 0.96);
        this.beatStep++;
      }
    }
  }
  const sfx = new SoundEngine();

  ui.soundBtn.addEventListener('click', () => {
    sfx.muted = !sfx.muted;
    ui.soundBtn.textContent = sfx.muted ? '🔇' : '🔊';
  });

  // --- Game State ---
  const BEST_KEY = 'neon_pulse_best_v1';
  let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);

  const state = {
    running: false,
    paused: false,
    time: 0,
    score: 0,
    combo: 1,
    maxCombo: 1,
    comboTimer: 0,
    wave: 1,
    nova: 35,
    shake: 0,
    slowMo: 0,
    gridOffset: 0,
    spawnTimer: 0,
    orbTimer: 0,
    pointer: { x: W / 2, y: H / 2 },
    player: {
      x: W / 2, y: H / 2, r: 12,
      dashTime: 0, dashCd: 0, vx: 0, vy: 0,
      trail: [],
    },
    hazards: [],
    orbs: [],
    particles: [],
    popups: [],
    shockwaves: [],
  };

  function getRank(score) {
    if (score >= 12000) return 'S+';
    if (score >= 7000) return 'S';
    if (score >= 3800) return 'A';
    if (score >= 1800) return 'B';
    return 'C';
  }

  function spawnParticles(x, y, color, count = 14, speed = 220) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (0.3 + Math.random() * 0.9) * speed;
      state.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        r: 1.5 + Math.random() * 3,
        life: 0.35 + Math.random() * 0.45,
        maxLife: 0.8,
        color,
      });
    }
  }

  function addPopup(x, y, text, color = '#22d3ee') {
    state.popups.push({ x, y, text, color, life: 0.75, maxLife: 0.75 });
  }

  function spawnOrb() {
    const pad = 60;
    state.orbs.push({
      x: pad + Math.random() * (W - pad * 2),
      y: pad + Math.random() * (H - pad * 2),
      r: 9,
      pulse: Math.random() * Math.PI * 2,
    });
  }

  function spawnHazard() {
    const side = Math.floor(Math.random() * 4);
    let x, y;
    const margin = 36;
    if (side === 0) { x = Math.random() * W; y = -margin; }
    else if (side === 1) { x = W + margin; y = Math.random() * H; }
    else if (side === 2) { x = Math.random() * W; y = H + margin; }
    else { x = -margin; y = Math.random() * H; }

    const p = state.player;
    const baseSpeed = 165 + state.wave * 22 + Math.random() * 65;
    const angle = Math.atan2(p.y - y, p.x - x) + (Math.random() - 0.5) * 0.38;
    const roll = Math.random();

    if (roll < 0.24 && state.wave >= 2) {
      // Homing diamond
      state.hazards.push({
        type: 'seeker', x, y,
        vx: Math.cos(angle) * baseSpeed * 0.75,
        vy: Math.sin(angle) * baseSpeed * 0.75,
        speed: baseSpeed * 0.85,
        r: 13, color: '#a855f7', life: 6.5, grazed: false,
      });
    } else if (roll < 0.45 && state.wave >= 3) {
      // Fast laser shard
      state.hazards.push({
        type: 'shard', x, y,
        vx: Math.cos(angle) * baseSpeed * 1.45,
        vy: Math.sin(angle) * baseSpeed * 1.45,
        r: 10, color: '#fbbf24', life: 5, grazed: false,
      });
    } else {
      // Neon pulse orb
      state.hazards.push({
        type: 'drone', x, y,
        vx: Math.cos(angle) * baseSpeed,
        vy: Math.sin(angle) * baseSpeed,
        r: 14 + Math.random() * 6, color: '#f43f8e', life: 7, grazed: false,
      });
    }
  }

  function triggerDash() {
    if (!state.running || state.paused) return;
    const p = state.player;
    if (p.dashCd > 0) return;
    const dx = state.pointer.x - p.x;
    const dy = state.pointer.y - p.y;
    const dist = Math.hypot(dx, dy) || 1;
    const dashSpeed = 880;
    p.vx = (dx / dist) * dashSpeed;
    p.vy = (dy / dist) * dashSpeed;
    p.dashTime = 0.16;
    p.dashCd = 0.65;
    state.shake = Math.max(state.shake, 5);
    sfx.dash();
    spawnParticles(p.x, p.y, '#22d3ee', 16, 260);
  }

  function triggerNova() {
    if (!state.running || state.nova < 100) return;
    state.nova = 0;
    state.shake = 18;
    state.slowMo = 0.35;
    sfx.nova();
    const p = state.player;
    state.shockwaves.push({ x: p.x, y: p.y, r: 10, maxR: Math.hypot(W, H) * 0.65, life: 0.55 });

    let cleared = 0;
    for (const h of state.hazards) {
      spawnParticles(h.x, h.y, h.color, 10, 280);
      cleared++;
    }
    state.hazards.length = 0;
    const bonus = cleared * 120 * state.combo;
    state.score += bonus;
    addPopup(p.x, p.y - 26, `PULSE NOVA! +${bonus}`, '#fbbf24');
  }

  function startGame() {
    sfx.init();
    state.running = true;
    state.paused = false;
    ui.pauseBtn.textContent = '⏸';
    state.time = 0;
    state.score = 0;
    state.combo = 1;
    state.maxCombo = 1;
    state.comboTimer = 0;
    state.wave = 1;
    state.nova = 35;
    state.shake = 0;
    state.slowMo = 0;
    state.spawnTimer = 0.4;
    state.orbTimer = 0.5;
    state.hazards = [];
    state.orbs = [];
    state.particles = [];
    state.popups = [];
    state.shockwaves = [];
    state.player.x = W / 2;
    state.player.y = H / 2;
    state.player.vx = 0;
    state.player.vy = 0;
    state.player.dashTime = 0;
    state.player.dashCd = 0;
    state.player.trail = [];
    state.pointer.x = W / 2;
    state.pointer.y = H / 2;

    spawnOrb();
    spawnOrb();

    ui.overlay.classList.add('hidden');
    ui.hud.classList.add('visible');
    ui.hud.setAttribute('aria-hidden', 'false');
    syncHud();
  }

  function gameOver() {
    state.running = false;
    state.shake = 22;
    sfx.hit();
    spawnParticles(state.player.x, state.player.y, '#22d3ee', 32, 340);
    spawnParticles(state.player.x, state.player.y, '#f43f8e', 28, 300);

    const final = Math.floor(state.score);
    if (final > bestScore) {
      bestScore = final;
      localStorage.setItem(BEST_KEY, String(bestScore));
    }

    ui.finalScore.textContent = final.toLocaleString();
    ui.bestScore.textContent = bestScore.toLocaleString();
    ui.finalCombo.textContent = `x${state.maxCombo}`;
    ui.finalRank.textContent = getRank(final);
    ui.finalStats.hidden = false;
    ui.subtitle.textContent = `Reached Wave ${state.wave}. Ready to beat your record?`;
    ui.playBtn.textContent = 'PLAY AGAIN';
    ui.mobileNova.hidden = true;

    setTimeout(() => {
      ui.overlay.classList.remove('hidden');
      ui.hud.classList.remove('visible');
    }, 360);
  }

  function syncHud() {
    ui.scoreVal.textContent = Math.floor(state.score).toLocaleString();
    ui.comboVal.textContent = `x${state.combo}`;
    ui.waveVal.textContent = String(state.wave);
    ui.novaFill.style.width = `${Math.min(100, state.nova)}%`;
    const ready = state.nova >= 100;
    ui.novaFill.classList.toggle('ready', ready);
    ui.novaHint.textContent = ready ? 'READY! SHIFT / R-CLICK' : `${Math.floor(state.nova)}%`;
    const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    ui.mobileNova.hidden = !(state.running && ready && isTouch);
  }

  // --- Input ---
  window.addEventListener('pointermove', (e) => {
    state.pointer.x = e.clientX;
    state.pointer.y = e.clientY;
  });
  window.addEventListener('pointerdown', (e) => {
    if (!state.running || state.paused) return;
    if (e.target.closest('button')) return;
    state.pointer.x = e.clientX;
    state.pointer.y = e.clientY;
    if (e.button === 2) triggerNova();
    else triggerDash();
  });
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  function setPaused(paused) {
    if (!state.running || state.paused === paused) return;
    state.paused = paused;
    ui.pauseBtn.textContent = paused ? '▶' : '⏸';
    if (sfx.ctx) {
      if (paused && sfx.ctx.state === 'running') sfx.ctx.suspend().catch(() => {});
      else if (!paused && sfx.ctx.state === 'suspended') sfx.ctx.resume().catch(() => {});
    }
    if (!paused) last = performance.now();
  }

  ui.pauseBtn.addEventListener('click', () => setPaused(!state.paused));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.running) setPaused(true);
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      if (!state.running) startGame();
      else if (state.paused) setPaused(false);
      else triggerDash();
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state.running) setPaused(!state.paused);
    } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyE') {
      if (!state.paused) triggerNova();
    }
  });
  ui.playBtn.addEventListener('click', startGame);
  ui.mobileNova.addEventListener('click', triggerNova);

  // --- Main Loop ---
  let last = performance.now();
  function update(dt) {
    state.gridOffset = (state.gridOffset + dt * 42) % 48;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 42);

    // Update ambient particles & shockwaves even when idle
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.96;
      pt.vy *= 0.96;
      pt.life -= dt;
      if (pt.life <= 0) state.particles.splice(i, 1);
    }
    for (let i = state.shockwaves.length - 1; i >= 0; i--) {
      const sw = state.shockwaves[i];
      sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 9);
      sw.life -= dt;
      if (sw.life <= 0) state.shockwaves.splice(i, 1);
    }
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const pop = state.popups[i];
      pop.y -= dt * 36;
      pop.life -= dt;
      if (pop.life <= 0) state.popups.splice(i, 1);
    }

    if (!state.running || state.paused) return;

    if (state.slowMo > 0) {
      state.slowMo = Math.max(0, state.slowMo - dt);
      dt *= 0.45;
    }

    state.time += dt;
    state.wave = 1 + Math.floor(state.time / 12);
    state.score += dt * 40 * state.combo;
    sfx.tickBeat(dt, state.wave);

    if (state.combo > 1) {
      state.comboTimer -= dt;
      if (state.comboTimer <= 0) state.combo = 1;
    }

    // Player movement
    const p = state.player;
    p.dashCd = Math.max(0, p.dashCd - dt);
    if (p.dashTime > 0) {
      p.dashTime = Math.max(0, p.dashTime - dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.9;
      p.vy *= 0.9;
    } else {
      const ease = Math.min(1, dt * 13);
      p.x += (state.pointer.x - p.x) * ease;
      p.y += (state.pointer.y - p.y) * ease;
    }
    p.x = Math.max(p.r, Math.min(W - p.r, p.x));
    p.y = Math.max(p.r, Math.min(H - p.r, p.y));

    p.trail.push({ x: p.x, y: p.y, dash: p.dashTime > 0 });
    if (p.trail.length > 16) p.trail.shift();

    // Spawners
    state.spawnTimer -= dt;
    if (state.spawnTimer <= 0) {
      spawnHazard();
      if (state.wave >= 4 && Math.random() < 0.35) spawnHazard();
      state.spawnTimer = Math.max(0.24, 0.85 - state.wave * 0.065);
    }

    state.orbTimer -= dt;
    if (state.orbTimer <= 0 && state.orbs.length < 4) {
      spawnOrb();
      state.orbTimer = 2.6;
    }

    // Collect orbs
    for (let i = state.orbs.length - 1; i >= 0; i--) {
      const o = state.orbs[i];
      o.pulse += dt * 5;
      if (Math.hypot(p.x - o.x, p.y - o.y) < p.r + o.r + 6) {
        state.orbs.splice(i, 1);
        state.combo = Math.min(25, state.combo + 1);
        state.maxCombo = Math.max(state.maxCombo, state.combo);
        state.comboTimer = 4.2;
        const pts = 150 * state.combo;
        state.score += pts;
        state.nova = Math.min(100, state.nova + 18);
        sfx.orb(state.combo);
        spawnParticles(o.x, o.y, '#22d3ee', 14, 210);
        addPopup(o.x, o.y - 10, `+${pts}`, '#22d3ee');
      }
    }

    // Hazards & collisions
    for (let i = state.hazards.length - 1; i >= 0; i--) {
      const h = state.hazards[i];
      if (h.type === 'seeker') {
        const desired = Math.atan2(p.y - h.y, p.x - h.x);
        const cur = Math.atan2(h.vy, h.vx);
        let diff = desired - cur;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const next = cur + Math.max(-2.1 * dt, Math.min(2.1 * dt, diff));
        h.vx = Math.cos(next) * h.speed;
        h.vy = Math.sin(next) * h.speed;
      }
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.life -= dt;

      const d = Math.hypot(p.x - h.x, p.y - h.y);
      const hitDist = p.r + h.r - 3;
      const grazeDist = hitDist + 28;

      if (d < hitDist && p.dashTime <= 0) {
        gameOver();
        return;
      }

      if (!h.grazed && d < grazeDist) {
        h.grazed = true;
        state.combo = Math.min(25, state.combo + 1);
        state.maxCombo = Math.max(state.maxCombo, state.combo);
        state.comboTimer = 4.2;
        const pts = 80 * state.combo;
        state.score += pts;
        state.nova = Math.min(100, state.nova + 8);
        sfx.graze(state.combo);
        addPopup(p.x, p.y - 22, `GRAZE +${pts}`, '#f43f8e');
      }

      if (h.life <= 0 || h.x < -120 || h.x > W + 120 || h.y < -120 || h.y > H + 120) {
        state.hazards.splice(i, 1);
      }
    }

    syncHud();
  }

  function draw() {
    ctx.save();
    if (state.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
    }

    // Background
    ctx.fillStyle = '#050712';
    ctx.fillRect(0, 0, W, H);

    // Subtle synth grid
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.065)';
    ctx.lineWidth = 1;
    const step = 48;
    ctx.beginPath();
    for (let x = state.gridOffset; x < W; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
    }
    for (let y = state.gridOffset; y < H; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
    }
    ctx.stroke();

    // Shockwaves
    for (const sw of state.shockwaves) {
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(251, 191, 36, ${Math.max(0, sw.life * 1.5)})`;
      ctx.lineWidth = 5;
      ctx.stroke();
    }

    // Energy orbs
    for (const o of state.orbs) {
      const r = o.r + Math.sin(o.pulse) * 2.2;
      ctx.save();
      ctx.shadowBlur = 18;
      ctx.shadowColor = '#22d3ee';
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(o.x, o.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(o.x, o.y, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Hazards
    for (const h of state.hazards) {
      ctx.save();
      ctx.translate(h.x, h.y);
      ctx.shadowBlur = 18;
      ctx.shadowColor = h.color;
      ctx.fillStyle = h.color;

      if (h.type === 'seeker') {
        ctx.rotate(Math.atan2(h.vy, h.vx));
        ctx.beginPath();
        ctx.moveTo(h.r * 1.35, 0);
        ctx.lineTo(0, h.r * 0.9);
        ctx.lineTo(-h.r * 1.1, 0);
        ctx.lineTo(0, -h.r * 0.9);
        ctx.closePath();
        ctx.fill();
      } else if (h.type === 'shard') {
        ctx.rotate(Math.atan2(h.vy, h.vx));
        ctx.beginPath();
        ctx.moveTo(h.r * 1.8, 0);
        ctx.lineTo(-h.r, h.r * 0.75);
        ctx.lineTo(-h.r * 0.5, 0);
        ctx.lineTo(-h.r, -h.r * 0.75);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, h.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.beginPath();
        ctx.arc(0, 0, h.r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Player & trail
    if (state.running) {
      const p = state.player;
      for (let i = 0; i < p.trail.length; i++) {
        const t = p.trail[i];
        const ratio = (i + 1) / p.trail.length;
        ctx.fillStyle = t.dash
          ? `rgba(251, 191, 36, ${ratio * 0.55})`
          : `rgba(34, 211, 238, ${ratio * 0.38})`;
        ctx.beginPath();
        ctx.arc(t.x, t.y, p.r * ratio * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.shadowBlur = p.dashTime > 0 ? 30 : 20;
      ctx.shadowColor = p.dashTime > 0 ? '#fbbf24' : '#22d3ee';
      ctx.fillStyle = p.dashTime > 0 ? '#fef08a' : '#22d3ee';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Particles
    for (const pt of state.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Popups
    ctx.font = '800 13px Inter, sans-serif';
    ctx.textAlign = 'center';
    for (const pop of state.popups) {
      ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;
    // Paused banner
    if (state.running && state.paused) {
      ctx.fillStyle = 'rgba(5, 7, 18, 0.55)';
      ctx.fillRect(0, 0, W, H);
      ctx.font = '800 32px Inter, sans-serif';
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'center';
      ctx.fillText('PAUSED', W / 2, H / 2 - 6);
      ctx.font = '600 13px Inter, sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('Press P or Space to resume', W / 2, H / 2 + 22);
    }
    ctx.restore();
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
