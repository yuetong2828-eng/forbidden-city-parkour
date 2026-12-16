(() => {
  'use strict';

  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  // UI elements
  const scoreValueEl = document.getElementById('scoreValue');
  const bestScoreValueEl = document.getElementById('bestScoreValue');
  const startBestScoreEl = document.getElementById('startBestScore');
  const startOverlay = document.getElementById('startOverlay');
  const gameOverOverlay = document.getElementById('gameOverOverlay');
  const finalScoreEl = document.getElementById('finalScore');
  const finalBestScoreEl = document.getElementById('finalBestScore');
  const newRecordTag = document.getElementById('newRecordTag');
  const failReasonBadge = document.getElementById('failReasonBadge');
  const failReasonText = document.getElementById('failReasonText');
  const startBtn = document.getElementById('startBtn');
  const restartBtn = document.getElementById('restartBtn');
  const soundToggleBtn = document.getElementById('soundToggle');
  const soundIcon = document.getElementById('soundIcon');
  const btnJump = document.getElementById('btnJump');
  const btnSlide = document.getElementById('btnSlide');
  const btnAttack = document.getElementById('btnAttack');

  const STORAGE_KEY = 'forbidden_city_parkour_best_v1';

  // Logical coordinate system (height fixed, width adapts to aspect ratio)
  const WORLD_H = 640;
  let worldW = 1120;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  // Physics constants
  const GRAVITY = 1950;
  const JUMP_VEL = -705;
  const FAST_FALL_VEL = 520;
  const COYOTE_TIME = 0.11;
  const JUMP_BUFFER_TIME = 0.13;
  const MIN_SLIDE_TIME = 0.44;
  const BASE_SPEED = 365;
  const MAX_SPEED = 620;
  const SPEED_ACCEL = 5.5;
  const ATTACK_COOLDOWN = 0.34;
  const DART_SPEED = 860;
  const DART_KILL_BONUS = 50;

  // Web Audio sound synthesizer: Guqin & Bamboo Flute Pentatonic BGM + Action SFX
  const SoundFX = {
    enabled: true,
    ctx: null,
    masterGain: null,
    bgmGain: null,
    sfxGain: null,
    noiseBuffer: null,
    bgmTimer: null,
    bgmPlaying: false,
    bgmStep: 0,
    nextNoteTime: 0,

    FLUTE_MELODY: [
      587.33, null, 659.25, 739.99, 880.00, null, 739.99, 659.25,
      587.33, 659.25, 880.00, null, 987.77, 880.00, 739.99, 659.25,
      880.00, null, 987.77, 1174.66, 987.77, 880.00, 739.99, null,
      659.25, 739.99, 880.00, 739.99, 659.25, 587.33, null, null
    ],
    GUQIN_NOTES: {
      0:  { freq: 146.83, slideFrom: 130.81, dur: 0.95 },
      4:  { freq: 220.00, slideFrom: null,   dur: 0.80 },
      8:  { freq: 196.00, slideFrom: 185.00, dur: 0.90 },
      11: { freq: 440.00, slideFrom: null,   dur: 0.55 },
      12: { freq: 146.83, slideFrom: null,   dur: 0.95 },
      16: { freq: 220.00, slideFrom: 196.00, dur: 0.85 },
      20: { freq: 293.66, slideFrom: null,   dur: 0.75 },
      23: { freq: 587.33, slideFrom: null,   dur: 0.50 },
      24: { freq: 220.00, slideFrom: null,   dur: 0.85 },
      28: { freq: 146.83, slideFrom: 164.81, dur: 1.05 }
    },

    initContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.enabled ? 1 : 0;
        this.masterGain.connect(this.ctx.destination);

        this.bgmGain = this.ctx.createGain();
        this.bgmGain.gain.value = 0.34;
        this.bgmGain.connect(this.masterGain);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.65;
        this.sfxGain.connect(this.masterGain);

        const len = Math.floor(this.ctx.sampleRate * 1.0);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          data[i] = Math.random() * 2 - 1;
        }
        this.noiseBuffer = buf;
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },

    ensure() {
      if (!this.enabled) return null;
      const ac = this.initContext();
      if (ac && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(1, ac.currentTime, 0.02);
      }
      return ac;
    },

    setMuted(muted) {
      this.enabled = !muted;
      if (this.ctx && this.masterGain) {
        const now = this.ctx.currentTime;
        this.masterGain.gain.setTargetAtTime(this.enabled ? 1 : 0, now, 0.025);
      }
      if (!this.enabled) {
        this.stopBgm();
      } else if (gameState === STATE.PLAYING) {
        this.startBgm();
      }
    },

    scheduleFlute(freq, time, duration, volume) {
      const ac = this.ctx;
      const oscMain = ac.createOscillator();
      const oscOver = ac.createOscillator();
      const vibrato = ac.createOscillator();
      const vibGain = ac.createGain();
      const env = ac.createGain();
      const filter = ac.createBiquadFilter();

      oscMain.type = 'sine';
      oscMain.frequency.setValueAtTime(freq * 0.985, time);
      oscMain.frequency.exponentialRampToValueAtTime(freq, time + 0.045);

      oscOver.type = 'triangle';
      oscOver.frequency.setValueAtTime(freq * 2, time);
      const overGain = ac.createGain();
      overGain.gain.value = 0.09;

      vibrato.type = 'sine';
      vibrato.frequency.setValueAtTime(5.4, time);
      vibGain.gain.setValueAtTime(0, time);
      vibGain.gain.linearRampToValueAtTime(freq * 0.011, time + duration * 0.45);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(3200, time);

      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(volume, time + 0.055);
      env.gain.setValueAtTime(volume * 0.88, time + Math.max(0.06, duration - 0.07));
      env.gain.exponentialRampToValueAtTime(0.0008, time + duration + 0.04);

      vibrato.connect(vibGain);
      vibGain.connect(oscMain.frequency);
      vibGain.connect(oscOver.frequency);

      oscMain.connect(filter);
      oscOver.connect(overGain).connect(filter);
      filter.connect(env).connect(this.bgmGain);

      if (this.noiseBuffer) {
        const breath = ac.createBufferSource();
        breath.buffer = this.noiseBuffer;
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(freq * 1.5, time);
        bp.Q.value = 4.0;
        const bGain = ac.createGain();
        bGain.gain.setValueAtTime(0.0001, time);
        bGain.gain.linearRampToValueAtTime(volume * 0.14, time + 0.03);
        bGain.gain.exponentialRampToValueAtTime(0.0005, time + Math.min(0.18, duration));
        breath.connect(bp).connect(bGain).connect(this.bgmGain);
        breath.start(time);
        breath.stop(time + Math.min(0.2, duration));
      }

      oscMain.start(time);
      oscOver.start(time);
      vibrato.start(time);
      oscMain.stop(time + duration + 0.05);
      oscOver.stop(time + duration + 0.05);
      vibrato.stop(time + duration + 0.05);
    },

    scheduleGuqin(noteObj, time, volume) {
      const ac = this.ctx;
      const { freq, slideFrom, dur } = noteObj;

      const oscFund = ac.createOscillator();
      const oscHarm = ac.createOscillator();
      const filter = ac.createBiquadFilter();
      const env = ac.createGain();

      oscFund.type = 'triangle';
      oscHarm.type = 'sine';

      if (slideFrom) {
        oscFund.frequency.setValueAtTime(slideFrom, time);
        oscFund.frequency.exponentialRampToValueAtTime(freq, time + 0.16);
        oscHarm.frequency.setValueAtTime(slideFrom * 2, time);
        oscHarm.frequency.exponentialRampToValueAtTime(freq * 2, time + 0.16);
      } else {
        oscFund.frequency.setValueAtTime(freq, time);
        oscHarm.frequency.setValueAtTime(freq * 2, time);
      }

      const harmGain = ac.createGain();
      harmGain.gain.value = 0.28;

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1900, time);
      filter.frequency.exponentialRampToValueAtTime(420, time + dur);

      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(volume, time + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0008, time + dur);

      oscFund.connect(filter);
      oscHarm.connect(harmGain).connect(filter);
      filter.connect(env).connect(this.bgmGain);

      oscFund.start(time);
      oscHarm.start(time);
      oscFund.stop(time + dur + 0.03);
      oscHarm.stop(time + dur + 0.03);
    },

    schedulePercussion(step, time) {
      const ac = this.ctx;
      if (step % 8 === 0) {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(108, time);
        osc.frequency.exponentialRampToValueAtTime(46, time + 0.11);
        gain.gain.setValueAtTime(0.09, time);
        gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.13);
        osc.connect(gain).connect(this.bgmGain);
        osc.start(time);
        osc.stop(time + 0.14);
      } else if (step % 4 === 2) {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(780, time);
        osc.frequency.exponentialRampToValueAtTime(520, time + 0.035);
        gain.gain.setValueAtTime(0.035, time);
        gain.gain.exponentialRampToValueAtTime(0.0008, time + 0.04);
        osc.connect(gain).connect(this.bgmGain);
        osc.start(time);
        osc.stop(time + 0.045);
      }
    },

    tickBgm() {
      if (!this.bgmPlaying || !this.enabled || !this.ctx) return;
      const ac = this.ctx;
      const stepDur = 0.22;

      if (this.nextNoteTime < ac.currentTime - 0.15) {
        this.nextNoteTime = ac.currentTime + 0.03;
      }

      while (this.nextNoteTime < ac.currentTime + 0.18) {
        const idx = this.bgmStep % this.FLUTE_MELODY.length;
        const fluteNote = this.FLUTE_MELODY[idx];
        const guqinNote = this.GUQIN_NOTES[idx];

        if (fluteNote) {
          const nextIsRest = this.FLUTE_MELODY[(idx + 1) % this.FLUTE_MELODY.length] === null;
          const noteDur = nextIsRest ? stepDur * 1.75 : stepDur * 0.92;
          this.scheduleFlute(fluteNote, this.nextNoteTime, noteDur, 0.11);
        }
        if (guqinNote) {
          this.scheduleGuqin(guqinNote, this.nextNoteTime, 0.22);
        }
        this.schedulePercussion(idx, this.nextNoteTime);

        this.nextNoteTime += stepDur;
        this.bgmStep = (this.bgmStep + 1) % this.FLUTE_MELODY.length;
      }
    },

    startBgm() {
      if (!this.enabled) return;
      const ac = this.ensure();
      if (!ac) return;
      if (this.bgmPlaying) return;
      this.bgmPlaying = true;
      this.bgmStep = 0;
      this.nextNoteTime = ac.currentTime + 0.04;
      this.tickBgm();
      this.bgmTimer = window.setInterval(() => this.tickBgm(), 75);
    },

    stopBgm() {
      this.bgmPlaying = false;
      if (this.bgmTimer !== null) {
        clearInterval(this.bgmTimer);
        this.bgmTimer = null;
      }
    },

    playThrowDart() {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;

      // Crisp metallic dart whiz
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1150, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.09);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.11);

      if (this.noiseBuffer) {
        const noise = ac.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(2800, now);
        bp.Q.value = 3.0;
        const nGain = ac.createGain();
        nGain.gain.setValueAtTime(0.08, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        noise.connect(bp).connect(nGain).connect(this.sfxGain);
        noise.start(now);
        noise.stop(now + 0.09);
      }
    },

    playDartHit() {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;

      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(1320, now + 0.08);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.15);
    },

    playDartDeflect() {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;

      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.07);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.09);
    },

    playJump() {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;

      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(293.66, now);
      osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.12);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.17);

      if (this.noiseBuffer) {
        const noise = ac.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const hp = ac.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(1400, now);
        const nGain = ac.createGain();
        nGain.gain.setValueAtTime(0.06, now);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        noise.connect(hp).connect(nGain).connect(this.sfxGain);
        noise.start(now);
        noise.stop(now + 0.12);
      }
    },

    playSlide() {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;

      if (this.noiseBuffer) {
        const noise = ac.createBufferSource();
        noise.buffer = this.noiseBuffer;
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass';
        bp.Q.setValueAtTime(2.1, now);
        bp.frequency.setValueAtTime(2000, now);
        bp.frequency.exponentialRampToValueAtTime(620, now + 0.25);

        const nGain = ac.createGain();
        nGain.gain.setValueAtTime(0.01, now);
        nGain.gain.linearRampToValueAtTime(0.22, now + 0.03);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.27);
        noise.connect(bp).connect(nGain).connect(this.sfxGain);
        noise.start(now);
        noise.stop(now + 0.28);
      }

      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(185, now);
      osc.frequency.exponentialRampToValueAtTime(82, now + 0.14);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.16);
    },

    playLand() {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.07);
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.09);
    },

    playRoofBonus() {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880.0, now);
      osc.frequency.setValueAtTime(1174.66, now + 0.055);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain).connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.19);
    },

    playHit() {
      const ac = this.ensure();
      if (!ac) return;
      const now = ac.currentTime;

      const osc1 = ac.createOscillator();
      const filter = ac.createBiquadFilter();
      const gain1 = ac.createGain();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(800, now);
      osc1.type = 'sawtooth';
      osc1.frequency.setValueAtTime(195, now);
      osc1.frequency.exponentialRampToValueAtTime(48, now + 0.28);
      gain1.gain.setValueAtTime(0.24, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.30);
      osc1.connect(filter).connect(gain1).connect(this.sfxGain);
      osc1.start(now);
      osc1.stop(now + 0.31);

      const osc2 = ac.createOscillator();
      const gain2 = ac.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(349.23, now + 0.03);
      osc2.frequency.exponentialRampToValueAtTime(146.83, now + 0.36);
      gain2.gain.setValueAtTime(0.16, now + 0.03);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc2.connect(gain2).connect(this.sfxGain);
      osc2.start(now + 0.03);
      osc2.stop(now + 0.39);
    }
  };

  // Game state
  const STATE = {
    READY: 'ready',
    PLAYING: 'playing',
    GAMEOVER: 'gameover'
  };

  let gameState = STATE.READY;
  let bestScore = loadBestScore();
  let score = 0;
  let bonusScore = 0;
  let distancePx = 0;
  let speed = BASE_SPEED;
  let elapsed = 0;
  let lastTime = 0;
  let shakeTimer = 0;
  let roofCount = 0;

  // Input state
  const input = {
    jumpPressed: false,
    slideHeld: false,
    jumpBuffer: 0,
    attackCooldown: 0,
    throwAnimTimer: 0
  };

  // World entities
  let roofs = [];
  let obstacles = [];
  let darts = [];
  let launchedEnemies = [];
  let floatingTexts = [];
  let particles = [];
  let ambientLeaves = [];
  let stars = [];
  let clouds = [];

  // Player entity
  const player = {
    x: 210,
    y: 420,
    vy: 0,
    grounded: true,
    coyoteTimer: 0,
    sliding: false,
    slideTimer: 0,
    pose: 'run',
    runCycle: 0,
    squashX: 1,
    squashY: 1,
    squashVelX: 0,
    squashVelY: 0,
    landDipY: 0,
    landDipVel: 0,
    landTilt: 0,
    standW: 34,
    standH: 80,
    jumpW: 34,
    jumpH: 76,
    slideW: 42,
    slideH: 42,
    currentRoof: null
  };

  const SPRITE_SPECS = {
    run: { src: 'run.png', targetH: 96, hitWRatio: 0.44, hitHRatio: 0.84 },
    jump: { src: 'jump.png', targetH: 102, hitWRatio: 0.42, hitHRatio: 0.74 },
    duck: { src: 'duck.png', targetH: 56, hitWRatio: 0.56, hitHRatio: 0.74 }
  };
  const sprites = {};

  function processSpriteImage(img, spec) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d', { willReadFrequently: true });
    octx.drawImage(img, 0, 0);

    const imgData = octx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const total = w * h;

    const cornerAlpha = data[3];
    const hasTransparentBg = cornerAlpha < 20 && data[((w - 1) * 4) + 3] < 20;

    if (!hasTransparentBg) {
      const bgMask = new Uint8Array(total);
      const queue = new Int32Array(total);
      let head = 0;
      let tail = 0;

      const isBgColor = (idx) => {
        const p = idx * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
        return r >= 224 && g >= 224 && b >= 224 && (maxC - minC) <= 26;
      };

      const trySeed = (x, y) => {
        const idx = y * w + x;
        if (!bgMask[idx] && isBgColor(idx)) {
          bgMask[idx] = 1;
          queue[tail++] = idx;
        }
      };

      for (let x = 0; x < w; x++) {
        trySeed(x, 0);
        trySeed(x, h - 1);
      }
      for (let y = 1; y < h - 1; y++) {
        trySeed(0, y);
        trySeed(w - 1, y);
      }

      while (head < tail) {
        const idx = queue[head++];
        const x = idx % w;
        const y = (idx - x) / w;
        if (x > 0) {
          const n = idx - 1;
          if (!bgMask[n] && isBgColor(n)) { bgMask[n] = 1; queue[tail++] = n; }
        }
        if (x < w - 1) {
          const n = idx + 1;
          if (!bgMask[n] && isBgColor(n)) { bgMask[n] = 1; queue[tail++] = n; }
        }
        if (y > 0) {
          const n = idx - w;
          if (!bgMask[n] && isBgColor(n)) { bgMask[n] = 1; queue[tail++] = n; }
        }
        if (y < h - 1) {
          const n = idx + w;
          if (!bgMask[n] && isBgColor(n)) { bgMask[n] = 1; queue[tail++] = n; }
        }
      }

      for (let idx = 0; idx < total; idx++) {
        const p = idx * 4;
        if (bgMask[idx]) {
          data[p + 3] = 0;
          continue;
        }
        const x = idx % w;
        const y = (idx - x) / w;
        const touchesBg =
          (x > 0 && bgMask[idx - 1]) ||
          (x < w - 1 && bgMask[idx + 1]) ||
          (y > 0 && bgMask[idx - w]) ||
          (y < h - 1 && bgMask[idx + w]);

        if (touchesBg) {
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const lum = (r + g + b) / 3;
          const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
          const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
          if (lum > 185 && (maxC - minC) < 32) {
            const factor = Math.max(0, Math.min(1, (242 - lum) / 57));
            data[p + 3] = Math.round(255 * factor);
            data[p] = Math.round(r * 0.75);
            data[p + 1] = Math.round(g * 0.75);
            data[p + 2] = Math.round(b * 0.75);
          }
        }
      }
      octx.putImageData(imgData, 0, 0);
    }

    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 18) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX <= minX || maxY <= minY) {
      return { canvas: off, w, h, anchorRatioX: 0.5, drawW: spec.targetH * (w / h), drawH: spec.targetH };
    }

    const cw = maxX - minX + 1;
    const ch = maxY - minY + 1;

    const footStartY = minY + Math.floor(ch * 0.68);
    let sumX = 0;
    let countX = 0;
    for (let y = footStartY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (data[(y * w + x) * 4 + 3] > 80) {
          sumX += (x - minX);
          countX += 1;
        }
      }
    }
    const anchorRatioX = countX > 0 ? (sumX / countX) / cw : 0.5;

    const cropped = document.createElement('canvas');
    cropped.width = cw;
    cropped.height = ch;
    const cctx = cropped.getContext('2d');
    cctx.drawImage(off, minX, minY, cw, ch, 0, 0, cw, ch);

    const drawH = spec.targetH;
    const drawW = drawH * (cw / ch);
    const result = {
      canvas: cropped,
      w: cw,
      h: ch,
      anchorRatioX,
      drawW,
      drawH,
      hitW: Math.round(drawW * spec.hitWRatio),
      hitH: Math.round(drawH * spec.hitHRatio)
    };

    if (spec.src === 'run.png') {
      result.parts = buildRunArticulatedParts(cropped, cw, ch);
    }

    return result;
  }

  function buildRunArticulatedParts(cropped, cw, ch) {
    const makeCanvas = () => {
      const cv = document.createElement('canvas');
      cv.width = cw;
      cv.height = ch;
      return cv;
    };

    const srcCtx = cropped.getContext('2d', { willReadFrequently: true });
    const srcData = srcCtx.getImageData(0, 0, cw, ch).data;

    const upper = makeCanvas();
    const uCtx = upper.getContext('2d');
    const uImg = uCtx.createImageData(cw, ch);
    const uData = uImg.data;

    const backLeg = makeCanvas();
    const bCtx = backLeg.getContext('2d');
    const bImg = bCtx.createImageData(cw, ch);
    const bData = bImg.data;

    const frontLeg = makeCanvas();
    const fCtx = frontLeg.getContext('2d');
    const fImg = fCtx.createImageData(cw, ch);
    const fData = fImg.data;

    const splitX = cw * 0.455;
    for (let y = 0; y < ch; y++) {
      const ny = y / ch;
      for (let x = 0; x < cw; x++) {
        const nx = x / cw;
        const p = (y * cw + x) * 4;
        const a = srcData[p + 3];
        if (a === 0) continue;

        const r = srcData[p];
        const g = srcData[p + 1];
        const b = srcData[p + 2];

        const upperCut = x < splitX ? 0.625 : 0.545;
        if (ny <= upperCut + 0.015) {
          const fade = ny <= upperCut ? 1 : Math.max(0, 1 - (ny - upperCut) / 0.015);
          uData[p] = r; uData[p + 1] = g; uData[p + 2] = b; uData[p + 3] = Math.round(a * fade);
        }

        if (nx <= 0.485 && ny >= 0.605) {
          const fadeY = ny >= 0.62 ? 1 : (ny - 0.605) / 0.015;
          const fadeX = nx <= 0.46 ? 1 : (0.485 - nx) / 0.025;
          bData[p] = r; bData[p + 1] = g; bData[p + 2] = b; bData[p + 3] = Math.round(a * fadeY * fadeX);
        }

        if (nx >= 0.435 && ny >= 0.525) {
          const fadeY = ny >= 0.545 ? 1 : (ny - 0.525) / 0.02;
          const fadeX = nx >= 0.46 ? 1 : (nx - 0.435) / 0.025;
          fData[p] = r; fData[p + 1] = g; fData[p + 2] = b; fData[p + 3] = Math.round(a * fadeY * fadeX);
        }
      }
    }

    uCtx.putImageData(uImg, 0, 0);

    bCtx.putImageData(bImg, 0, 0);
    bCtx.globalCompositeOperation = 'destination-over';
    bCtx.fillStyle = '#232838';
    bCtx.beginPath();
    bCtx.ellipse(cw * 0.39, ch * 0.605, cw * 0.075, ch * 0.055, -0.35, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.globalCompositeOperation = 'source-over';

    fCtx.putImageData(fImg, 0, 0);
    fCtx.globalCompositeOperation = 'destination-over';
    fCtx.fillStyle = '#262b3d';
    fCtx.beginPath();
    fCtx.ellipse(cw * 0.51, ch * 0.555, cw * 0.07, ch * 0.045, 0.25, 0, Math.PI * 2);
    fCtx.fill();
    fCtx.globalCompositeOperation = 'source-over';

    return {
      upper,
      backLeg,
      frontLeg,
      hipBackXRatio: 0.41,
      hipBackYRatio: 0.585,
      hipFrontXRatio: 0.505,
      hipFrontYRatio: 0.555
    };
  }

  function loadCharacterSprites() {
    Object.entries(SPRITE_SPECS).forEach(([key, spec]) => {
      const img = new Image();
      img.onload = () => {
        const processed = processSpriteImage(img, spec);
        sprites[key] = processed;
        if (key === 'run') {
          player.standW = processed.hitW;
          player.standH = processed.hitH;
        } else if (key === 'jump') {
          player.jumpW = processed.hitW;
          player.jumpH = processed.hitH;
        } else if (key === 'duck') {
          player.slideW = processed.hitW;
          player.slideH = processed.hitH;
        }
      };
      img.src = spec.src;
    });
  }

  function loadBestScore() {
    try {
      const val = parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10);
      return Number.isFinite(val) && val > 0 ? val : 0;
    } catch {
      return 0;
    }
  }

  function saveBestScore(val) {
    try {
      localStorage.setItem(STORAGE_KEY, String(val));
    } catch {
      // ignore storage failure
    }
  }

  function updateScoreUI() {
    scoreValueEl.textContent = String(score);
    bestScoreValueEl.textContent = String(bestScore);
    startBestScoreEl.textContent = String(bestScore);
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    worldW = Math.max(760, Math.round(WORLD_H * (w / Math.max(h, 1))));
    player.x = Math.round(Math.min(235, Math.max(135, worldW * 0.21)));
  }

  function initScenery() {
    stars = [];
    for (let i = 0; i < 65; i++) {
      stars.push({
        x: Math.random(),
        y: Math.random() * 0.48,
        r: 0.7 + Math.random() * 1.5,
        phase: Math.random() * Math.PI * 2,
        speed: 1.2 + Math.random() * 2.2
      });
    }

    clouds = [];
    for (let i = 0; i < 7; i++) {
      clouds.push({
        x: Math.random() * 1600,
        y: 80 + Math.random() * 185,
        w: 140 + Math.random() * 180,
        h: 26 + Math.random() * 24,
        alpha: 0.14 + Math.random() * 0.16,
        speedFactor: 0.04 + Math.random() * 0.05
      });
    }

    ambientLeaves = [];
    for (let i = 0; i < 18; i++) {
      ambientLeaves.push({
        x: Math.random() * worldW,
        y: Math.random() * WORLD_H,
        vx: -40 - Math.random() * 60,
        vy: 18 + Math.random() * 26,
        size: 3 + Math.random() * 4,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 3,
        hue: Math.random() < 0.7 ? 'gold' : 'petal'
      });
    }
  }

  function initScarfAndHair() {}

  function createRoof(x, y, width, isFirst = false) {
    roofCount += 1;
    const style = isFirst ? 0 : roofCount % 3;
    const lanternCount = width > 560 ? 2 : 1;
    const lanterns = [];
    for (let i = 0; i < lanternCount; i++) {
      lanterns.push({
        offsetX: (i + 1) * (width / (lanternCount + 1)),
        phase: Math.random() * Math.PI * 2
      });
    }
    return {
      id: roofCount,
      x,
      y,
      w: width,
      style,
      scored: isFirst,
      lanterns
    };
  }

  function spawnObstaclesForRoof(roof) {
    const safeStart = 165;
    const safeEnd = 145;
    const usable = roof.w - safeStart - safeEnd;
    if (usable < 110) return;

    const minSpacing = Math.max(300, speed * 0.72);
    let cursor = roof.x + safeStart + Math.random() * 70;

    while (cursor < roof.x + roof.w - safeEnd) {
      const roll = Math.random();
      let type = 'cat';
      if (roll < 0.34) {
        type = 'cat';
      } else if (roll < 0.54) {
        type = 'ridge';
      } else if (roll < 0.84) {
        type = 'bat';
      } else {
        type = 'beam';
      }

      if (type === 'cat') {
        obstacles.push({
          type: 'cat',
          x: cursor,
          y: roof.y,
          w: 44,
          h: 32,
          variant: Math.random() < 0.55 ? 'ginger' : 'tuxedo',
          phase: Math.random() * Math.PI * 2
        });
      } else if (type === 'ridge') {
        obstacles.push({
          type: 'ridge',
          x: cursor,
          y: roof.y,
          w: 42,
          h: 40,
          phase: Math.random() * Math.PI * 2
        });
      } else if (type === 'bat') {
        obstacles.push({
          type: 'bat',
          x: cursor,
          baseY: roof.y - 72,
          y: roof.y - 72,
          w: 50,
          h: 26,
          phase: Math.random() * Math.PI * 2
        });
      } else {
        obstacles.push({
          type: 'beam',
          x: cursor,
          y: roof.y - 56,
          w: 72,
          h: 92,
          phase: Math.random() * Math.PI * 2
        });
      }

      cursor += minSpacing + Math.random() * 140;
    }
  }

  function generateNextRoof() {
    const prev = roofs[roofs.length - 1];
    const prevRight = prev.x + prev.w;

    const minY = 355;
    const maxY = 495;
    const maxStepUp = 66;
    const maxStepDown = 105;

    let nextY = prev.y + (Math.random() * (maxStepDown + maxStepUp) - maxStepUp);
    nextY = Math.max(minY, Math.min(maxY, Math.round(nextY)));

    const dy = nextY - prev.y;
    const disc = Math.max(0, JUMP_VEL * JUMP_VEL + 2 * GRAVITY * dy);
    const flightTime = (-JUMP_VEL + Math.sqrt(disc)) / GRAVITY;
    const maxTheoreticalJump = speed * flightTime;

    const minGap = 92;
    const guaranteedMaxGap = Math.max(minGap + 24, Math.min(245, maxTheoreticalJump * 0.56));
    const gap = Math.round(minGap + Math.random() * (guaranteedMaxGap - minGap));

    const width = Math.round(520 + Math.random() * 520);
    const roof = createRoof(prevRight + gap, nextY, width, false);
    roofs.push(roof);
    spawnObstaclesForRoof(roof);
  }

  function resetWorld() {
    score = 0;
    bonusScore = 0;
    distancePx = 0;
    speed = BASE_SPEED;
    elapsed = 0;
    shakeTimer = 0;
    roofCount = 0;
    roofs = [];
    obstacles = [];
    darts = [];
    launchedEnemies = [];
    floatingTexts = [];
    particles = [];
    input.attackCooldown = 0;
    input.throwAnimTimer = 0;

    const startRoof = createRoof(-60, 445, 1180, true);
    roofs.push(startRoof);
    obstacles.push({
      type: 'cat',
      x: 780,
      y: startRoof.y,
      w: 44,
      h: 32,
      variant: 'ginger',
      phase: 0
    });

    while (roofs[roofs.length - 1].x + roofs[roofs.length - 1].w < worldW + 900) {
      generateNextRoof();
    }

    player.y = startRoof.y;
    player.vy = 0;
    player.grounded = true;
    player.coyoteTimer = COYOTE_TIME;
    player.sliding = false;
    player.slideTimer = 0;
    player.pose = 'run';
    player.squashX = 1;
    player.squashY = 1;
    player.squashVelX = 0;
    player.squashVelY = 0;
    player.landDipY = 0;
    player.landDipVel = 0;
    player.landTilt = 0;
    player.currentRoof = startRoof;
    input.jumpBuffer = 0;
    initScarfAndHair();
    updateScoreUI();
  }

  function startGame() {
    resetWorld();
    gameState = STATE.PLAYING;
    startOverlay.classList.remove('overlay--visible');
    gameOverOverlay.classList.remove('overlay--visible');
    if (SoundFX.enabled) {
      SoundFX.ensure();
      SoundFX.startBgm();
    }
  }

  function triggerGameOver(badge, reasonText) {
    if (gameState === STATE.GAMEOVER) return;
    gameState = STATE.GAMEOVER;
    shakeTimer = 0.28;
    SoundFX.stopBgm();
    SoundFX.playHit();

    const isNewRecord = score > bestScore;
    if (isNewRecord) {
      bestScore = score;
      saveBestScore(bestScore);
    }

    updateScoreUI();
    finalScoreEl.textContent = String(score);
    finalBestScoreEl.textContent = String(bestScore);
    newRecordTag.classList.toggle('hidden', !isNewRecord);
    failReasonBadge.textContent = badge;
    failReasonText.textContent = reasonText;

    spawnBurst(player.x, player.y - 34, '#e6453b', 18);
    spawnBurst(player.x, player.y - 34, '#f0b84b', 12);

    setTimeout(() => {
      if (gameState === STATE.GAMEOVER) {
        gameOverOverlay.classList.add('overlay--visible');
      }
    }, 240);
  }

  function triggerJump() {
    if (gameState !== STATE.PLAYING) return;
    input.jumpBuffer = JUMP_BUFFER_TIME;
  }

  function executeJump() {
    player.vy = JUMP_VEL;
    player.grounded = false;
    player.coyoteTimer = 0;
    player.sliding = false;
    player.slideTimer = 0;
    player.squashX = 0.88;
    player.squashY = 1.15;
    player.squashVelX = 0;
    player.squashVelY = 0;
    player.landDipY = 0;
    player.landDipVel = 0;
    player.landTilt = 0;
    input.jumpBuffer = 0;
    SoundFX.playJump();
    spawnBurst(player.x - 6, player.y, '#f8d46b', 8, -1);
  }

  function triggerSlide(held) {
    input.slideHeld = held;
    if (gameState !== STATE.PLAYING) return;
    if (held) {
      if (!player.grounded && player.vy < FAST_FALL_VEL) {
        player.vy = FAST_FALL_VEL;
      }
      if (!player.sliding) {
        player.sliding = true;
        player.slideTimer = MIN_SLIDE_TIME;
        player.squashX = 1.14;
        player.squashY = 0.84;
        SoundFX.playSlide();
      }
    }
  }

  function triggerAttack() {
    if (gameState !== STATE.PLAYING) return;
    if (input.attackCooldown > 0) return;

    input.attackCooldown = ATTACK_COOLDOWN;
    input.throwAnimTimer = 0.16;

    const handY = player.sliding
      ? player.y - 24
      : (!player.grounded ? player.y - 54 : player.y - 48);

    darts.push({
      x: player.x + 22,
      y: handY,
      vx: DART_SPEED,
      rot: 0,
      life: 1.4
    });

    SoundFX.playThrowDart();
    spawnBurst(player.x + 18, handY, '#fbd98c', 5, 1);
  }

  function spawnBurst(x, y, color, count, dirBias = 0) {
    for (let i = 0; i < count; i++) {
      particles.push({
        x: x + (Math.random() - 0.5) * 16,
        y: y + (Math.random() - 0.5) * 10,
        vx: dirBias * 90 + (Math.random() - 0.5) * 180,
        vy: -40 - Math.random() * 140,
        r: 2 + Math.random() * 3.5,
        life: 0.35 + Math.random() * 0.3,
        maxLife: 0.65,
        color
      });
    }
  }

  function spawnFloatingText(x, y, text, color = '#ffe28a') {
    floatingTexts.push({
      x,
      y,
      vy: -68,
      text,
      color,
      life: 0.72,
      maxLife: 0.72
    });
  }

  function spawnRunStepDust() {
    for (let i = 0; i < 3; i++) {
      particles.push({
        x: player.x - 10 + (Math.random() - 0.5) * 10,
        y: player.y - 2 - Math.random() * 3,
        vx: -speed * (0.38 + Math.random() * 0.22),
        vy: -24 - Math.random() * 44,
        r: 2.2 + Math.random() * 2.6,
        life: 0.28 + Math.random() * 0.14,
        maxLife: 0.42,
        color: i === 0 ? '#fce39c' : 'rgba(235, 198, 138, 0.85)'
      });
    }
    if (Math.random() < 0.7) {
      particles.push({
        kind: 'streak',
        x: player.x - 18,
        y: player.y - 18 - Math.random() * 44,
        vx: -speed * 0.95,
        vy: (Math.random() - 0.5) * 12,
        len: 18 + Math.random() * 22,
        life: 0.20,
        maxLife: 0.20,
        color: 'rgba(255, 224, 168, 0.42)'
      });
    }
  }

  function updateScarfAndHair() {
    const nextPose = player.sliding ? 'duck' : (!player.grounded ? 'jump' : 'run');
    if (nextPose !== player.pose) {
      if (player.pose === 'duck' && nextPose === 'run') {
        player.squashX = 0.94;
        player.squashY = 1.07;
      }
      player.pose = nextPose;
    }
  }

  function getPlayerHitbox() {
    if (player.sliding) {
      const w = player.slideW;
      const h = player.slideH;
      return { x: player.x - w * 0.48, y: player.y - h - 2, w, h };
    }
    if (!player.grounded) {
      const w = player.jumpW;
      const h = player.jumpH;
      return { x: player.x - w * 0.48, y: player.y - h - 6, w, h };
    }
    const w = player.standW;
    const h = player.standH;
    return { x: player.x - w * 0.48, y: player.y - h - 3, w, h };
  }

  function getObstacleHitbox(ob) {
    if (ob.type === 'cat') {
      return { x: ob.x - 13, y: ob.y - 22, w: 26, h: 21 };
    }
    if (ob.type === 'ridge') {
      return { x: ob.x - 12, y: ob.y - 29, w: 24, h: 28 };
    }
    if (ob.type === 'bat') {
      return { x: ob.x - 16, y: ob.y - 11, w: 32, h: 20 };
    }
    return { x: ob.x - 24, y: ob.y - ob.h, w: 48, h: ob.h - 2 };
  }

  function rectsOverlap(a, b) {
    return (
      a.x < b.x + b.w &&
      a.x + a.w > b.x &&
      a.y < b.y + b.h &&
      a.y + a.h > b.y
    );
  }

  function update(dt) {
    elapsed += dt;
    if (shakeTimer > 0) shakeTimer = Math.max(0, shakeTimer - dt);
    if (input.attackCooldown > 0) input.attackCooldown = Math.max(0, input.attackCooldown - dt);
    if (input.throwAnimTimer > 0) input.throwAnimTimer = Math.max(0, input.throwAnimTimer - dt);

    for (const c of clouds) {
      c.x -= (gameState === STATE.PLAYING ? speed : 90) * c.speedFactor * dt;
      if (c.x + c.w < -80) {
        c.x = worldW + 120 + Math.random() * 200;
      }
    }

    for (const lf of ambientLeaves) {
      lf.x += (lf.vx - (gameState === STATE.PLAYING ? speed * 0.16 : 0)) * dt;
      lf.y += lf.vy * dt;
      lf.rot += lf.vrot * dt;
      if (lf.x < -20 || lf.y > WORLD_H + 20) {
        lf.x = worldW + Math.random() * 140;
        lf.y = -15 + Math.random() * (WORLD_H * 0.55);
      }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind !== 'streak') {
        p.vy += 380 * dt;
      }
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
      const ft = floatingTexts[i];
      ft.life -= dt;
      ft.y += ft.vy * dt;
      ft.vy *= Math.pow(0.18, dt);
      if (ft.life <= 0) floatingTexts.splice(i, 1);
    }

    for (let i = launchedEnemies.length - 1; i >= 0; i--) {
      const le = launchedEnemies[i];
      le.life -= dt;
      le.x += le.vx * dt;
      le.y += le.vy * dt;
      le.vy += 1250 * dt;
      le.rot += le.vrot * dt;
      if (le.life <= 0 || le.x > worldW + 180 || le.y > WORLD_H + 140) {
        launchedEnemies.splice(i, 1);
      }
    }

    if (gameState === STATE.READY) {
      const prevCycle = player.runCycle;
      player.runCycle += dt * 11.5;
      if (Math.floor(prevCycle / Math.PI) !== Math.floor(player.runCycle / Math.PI)) {
        spawnRunStepDust();
      }
      updateScarfAndHair();
      return;
    }

    if (gameState !== STATE.PLAYING) {
      updateScarfAndHair(dt);
      return;
    }

    speed = Math.min(MAX_SPEED, speed + SPEED_ACCEL * dt);
    const dx = speed * dt;
    distancePx += dx;

    for (const r of roofs) {
      r.x -= dx;
    }
    for (const ob of obstacles) {
      ob.x -= dx;
      if (ob.type === 'bat') {
        ob.y = ob.baseY + Math.sin(elapsed * 6.5 + ob.phase) * 5;
      }
    }

    // Update darts & check hits against cats and bats
    for (let i = darts.length - 1; i >= 0; i--) {
      const d = darts[i];
      d.life -= dt;
      d.x += d.vx * dt;
      d.rot += dt * 28;

      if (Math.random() < 0.7) {
        particles.push({
          x: d.x - 10,
          y: d.y + (Math.random() - 0.5) * 4,
          vx: -120,
          vy: (Math.random() - 0.5) * 40,
          r: 1.8 + Math.random() * 1.6,
          life: 0.14,
          maxLife: 0.14,
          color: '#ffe08a'
        });
      }

      const dBox = { x: d.x - 12, y: d.y - 12, w: 24, h: 24 };
      let consumed = false;

      for (let j = obstacles.length - 1; j >= 0; j--) {
        const ob = obstacles[j];
        const oBox = getObstacleHitbox(ob);
        if (rectsOverlap(dBox, oBox)) {
          if (ob.type === 'cat' || ob.type === 'bat') {
            obstacles.splice(j, 1);
            bonusScore += DART_KILL_BONUS;
            SoundFX.playDartHit();
            spawnBurst(ob.x, ob.y - 14, '#fbd98c', 14, 1);
            spawnBurst(ob.x, ob.y - 14, '#ff7b54', 8, 1);
            spawnFloatingText(ob.x, ob.y - 34, `+${DART_KILL_BONUS}`);
            launchedEnemies.push({
              type: ob.type,
              variant: ob.variant,
              x: ob.x,
              y: ob.type === 'bat' ? ob.y : ob.y - 16,
              vx: 420 + Math.random() * 140,
              vy: -460 - Math.random() * 120,
              rot: 0,
              vrot: 15 + Math.random() * 6,
              life: 1.1
            });
            consumed = true;
          } else {
            // Deflected off hard ridge or beam
            SoundFX.playDartDeflect();
            spawnBurst(d.x, d.y, '#d6dde8', 6, -1);
            consumed = true;
          }
          break;
        }
      }

      if (consumed || d.life <= 0 || d.x > worldW + 80) {
        darts.splice(i, 1);
      }
    }

    while (roofs.length && roofs[0].x + roofs[0].w < -260) {
      roofs.shift();
    }
    while (obstacles.length && obstacles[0].x < -180) {
      obstacles.shift();
    }
    while (roofs[roofs.length - 1].x + roofs[roofs.length - 1].w < worldW + 900) {
      generateNextRoof();
    }

    if (input.jumpBuffer > 0) input.jumpBuffer -= dt;
    if (player.grounded) {
      player.coyoteTimer = COYOTE_TIME;
    } else if (player.coyoteTimer > 0) {
      player.coyoteTimer -= dt;
    }

    if (input.jumpBuffer > 0 && player.coyoteTimer > 0) {
      executeJump();
    }

    if (player.sliding) {
      player.slideTimer -= dt;
      if (player.grounded && Math.random() < 0.45) {
        particles.push({
          x: player.x - 16,
          y: player.y - 2,
          vx: -speed * 0.35 - Math.random() * 60,
          vy: -15 - Math.random() * 45,
          r: 2 + Math.random() * 2,
          life: 0.25,
          maxLife: 0.25,
          color: '#f7ca65'
        });
      }
      if (!input.slideHeld && player.slideTimer <= 0) {
        player.sliding = false;
      }
    }

    const prevY = player.y;
    player.vy += GRAVITY * dt;
    player.y += player.vy * dt;

    let landedRoof = null;
    const footLeft = player.x - 12;
    const footRight = player.x + 12;

    for (const r of roofs) {
      const withinX = footRight > r.x + 4 && footLeft < r.x + r.w - 4;
      if (!withinX) continue;

      if (player.vy >= 0 && prevY <= r.y + 14 && player.y >= r.y) {
        landedRoof = r;
        break;
      }
    }

    if (landedRoof) {
      if (!player.grounded && player.vy > 150) {
        const impact = Math.min(1.25, Math.max(0.55, player.vy / 640));
        player.squashX = 1 + 0.21 * impact;
        player.squashY = 1 - 0.24 * impact;
        player.squashVelX = 0;
        player.squashVelY = 0;
        player.landDipY = 6.5 * impact;
        player.landDipVel = 0;
        player.landTilt = 0.085 * impact;
        SoundFX.playLand();
        spawnBurst(player.x, landedRoof.y, '#f5c968', 8);
      }
      player.y = landedRoof.y;
      player.vy = 0;
      player.grounded = true;
      player.currentRoof = landedRoof;

      if (!landedRoof.scored) {
        landedRoof.scored = true;
        bonusScore += 25;
        SoundFX.playRoofBonus();
      }
    } else {
      player.grounded = false;
    }

    const springK = 260;
    const springDamp = 17;
    player.squashVelX += ((1 - player.squashX) * springK - player.squashVelX * springDamp) * dt;
    player.squashVelY += ((1 - player.squashY) * springK - player.squashVelY * springDamp) * dt;
    player.squashX += player.squashVelX * dt;
    player.squashY += player.squashVelY * dt;

    player.landDipVel += (-player.landDipY * 240 - player.landDipVel * 16) * dt;
    player.landDipY += player.landDipVel * dt;
    player.landTilt += (0 - player.landTilt) * Math.min(1, dt * 13);

    if (player.grounded && !player.sliding) {
      const prevCycle = player.runCycle;
      player.runCycle += dt * (speed / 28);
      if (Math.floor(prevCycle / Math.PI) !== Math.floor(player.runCycle / Math.PI)) {
        spawnRunStepDust();
      }
    }

    updateScarfAndHair(dt);

    score = Math.floor(distancePx / 12) + bonusScore;
    if (score > bestScore) {
      bestScore = score;
    }
    scoreValueEl.textContent = String(score);
    bestScoreValueEl.textContent = String(bestScore);

    if (player.y - 40 > WORLD_H + 30) {
      triggerGameOver('踏空跌落', '屋檐间距微险，下次起跳再果断些！');
      return;
    }

    const pBox = getPlayerHitbox();
    for (const ob of obstacles) {
      if (Math.abs(ob.x - player.x) > 95) continue;
      const oBox = getObstacleHitbox(ob);
      if (rectsOverlap(pBox, oBox)) {
        if (ob.type === 'cat') {
          triggerGameOver('惊动御猫', '故宫屋檐上的守夜御猫受了惊，跳起或扔飞镖击退它吧！');
        } else if (ob.type === 'bat') {
          triggerGameOver('撞上夜蝠', '一只巡夜蝙蝠迎面掠过，滑行躲避或按 J 用飞镖击飞它！');
        } else if (ob.type === 'ridge') {
          triggerGameOver('碰触脊兽', '被屋脊琉璃吻兽绊住了脚步，起跳越过它！');
        } else {
          triggerGameOver('撞上宫檐横梁', '低悬的朱红宫梁就在眼前，弯腰滑行即可轻松穿过。');
        }
        return;
      }
    }
  }

  // ==================== RENDERING ====================

  function drawSkyAndSun() {
    const skyGrad = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    skyGrad.addColorStop(0, '#0f0921');
    skyGrad.addColorStop(0.32, '#2a1335');
    skyGrad.addColorStop(0.64, '#7a253a');
    skyGrad.addColorStop(0.86, '#d9693b');
    skyGrad.addColorStop(1, '#f4a853');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, worldW, WORLD_H);

    for (const s of stars) {
      const alpha = 0.35 + 0.55 * Math.sin(elapsed * s.speed + s.phase);
      ctx.fillStyle = `rgba(255, 245, 220, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * worldW, s.y * WORLD_H, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    const sunX = worldW * 0.72;
    const sunY = WORLD_H * 0.56;
    const halo = ctx.createRadialGradient(sunX, sunY, 18, sunX, sunY, 210);
    halo.addColorStop(0, 'rgba(255, 232, 168, 0.92)');
    halo.addColorStop(0.28, 'rgba(255, 165, 84, 0.45)');
    halo.addColorStop(0.65, 'rgba(220, 74, 62, 0.14)');
    halo.addColorStop(1, 'rgba(220, 74, 62, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 210, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffe59c';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 46, 0, Math.PI * 2);
    ctx.fill();

    const moonX = worldW * 0.18;
    const moonY = 92;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 244, 214, 0.85)';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#1b0e2a';
    ctx.beginPath();
    ctx.arc(moonX + 6, moonY - 4, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    for (const c of clouds) {
      ctx.save();
      ctx.fillStyle = `rgba(255, 198, 138, ${c.alpha})`;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, c.w * 0.5, c.h * 0.5, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x - c.w * 0.24, c.y + 5, c.w * 0.3, c.h * 0.36, 0, 0, Math.PI * 2);
      ctx.ellipse(c.x + c.w * 0.26, c.y + 4, c.w * 0.28, c.h * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPalaceSilhouette(x, baseY, w, h, color, roofAccent, isTower = false) {
    ctx.save();
    ctx.fillStyle = color;

    ctx.fillRect(x + w * 0.12, baseY - h * 0.52, w * 0.76, h * 0.52);

    ctx.beginPath();
    ctx.moveTo(x - 10, baseY - h * 0.48);
    ctx.quadraticCurveTo(x + w * 0.15, baseY - h * 0.56, x + w * 0.5, baseY - h * 0.68);
    ctx.quadraticCurveTo(x + w * 0.85, baseY - h * 0.56, x + w + 10, baseY - h * 0.48);
    ctx.lineTo(x + w * 0.88, baseY - h * 0.42);
    ctx.lineTo(x + w * 0.12, baseY - h * 0.42);
    ctx.closePath();
    ctx.fill();

    const upperW = isTower ? w * 0.54 : w * 0.64;
    const upperX = x + (w - upperW) * 0.5;
    ctx.fillRect(upperX + upperW * 0.12, baseY - h * 0.78, upperW * 0.76, h * 0.2);

    ctx.beginPath();
    ctx.moveTo(upperX - 12, baseY - h * 0.76);
    ctx.quadraticCurveTo(upperX + upperW * 0.2, baseY - h * 0.88, x + w * 0.5, baseY - h);
    ctx.quadraticCurveTo(upperX + upperW * 0.8, baseY - h * 0.88, upperX + upperW + 12, baseY - h * 0.76);
    ctx.lineTo(upperX + upperW * 0.85, baseY - h * 0.70);
    ctx.lineTo(upperX + upperW * 0.15, baseY - h * 0.70);
    ctx.closePath();
    ctx.fill();

    if (isTower) {
      ctx.fillRect(x + w * 0.5 - 2, baseY - h - 18, 4, 18);
    }

    if (roofAccent) {
      ctx.strokeStyle = roofAccent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(upperX - 10, baseY - h * 0.76);
      ctx.quadraticCurveTo(upperX + upperW * 0.2, baseY - h * 0.88, x + w * 0.5, baseY - h);
      ctx.quadraticCurveTo(upperX + upperW * 0.8, baseY - h * 0.88, upperX + upperW + 10, baseY - h * 0.76);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawParallaxLayers() {
    const farPeriod = 920;
    const farShift = ((distancePx * 0.09) % farPeriod + farPeriod) % farPeriod;

    ctx.fillStyle = '#3c1b37';
    ctx.beginPath();
    ctx.moveTo(0, WORLD_H);
    for (let x = -40; x <= worldW + 80; x += 60) {
      const h = Math.sin((x + farShift) * 0.0055) * 28 + Math.cos((x + farShift) * 0.012) * 14;
      ctx.lineTo(x, 455 + h);
    }
    ctx.lineTo(worldW + 80, WORLD_H);
    ctx.closePath();
    ctx.fill();

    for (let base = -farShift - farPeriod; base < worldW + farPeriod; base += farPeriod) {
      drawPalaceSilhouette(base + 80, 480, 260, 145, '#461d3a', 'rgba(247, 178, 92, 0.32)', false);
      drawPalaceSilhouette(base + 420, 490, 150, 170, '#3e1934', 'rgba(247, 178, 92, 0.36)', true);
      drawPalaceSilhouette(base + 640, 485, 220, 130, '#461d3a', 'rgba(247, 178, 92, 0.28)', false);
    }

    const mist = ctx.createLinearGradient(0, 410, 0, WORLD_H);
    mist.addColorStop(0, 'rgba(235, 134, 78, 0)');
    mist.addColorStop(0.6, 'rgba(217, 102, 66, 0.22)');
    mist.addColorStop(1, 'rgba(30, 12, 24, 0.45)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 410, worldW, WORLD_H - 410);

    const midPeriod = 760;
    const midShift = ((distancePx * 0.28) % midPeriod + midPeriod) % midPeriod;
    for (let base = -midShift - midPeriod; base < worldW + midPeriod; base += midPeriod) {
      ctx.fillStyle = '#531826';
      ctx.fillRect(base, 515, midPeriod, WORLD_H - 515);

      drawPalaceSilhouette(base + 110, 535, 230, 125, '#331223', 'rgba(245, 190, 90, 0.45)', false);
      drawPalaceSilhouette(base + 440, 530, 185, 145, '#2d1020', 'rgba(245, 190, 90, 0.5)', true);

      for (const lx of [base + 145, base + 305, base + 475, base + 590]) {
        const g = ctx.createRadialGradient(lx, 495, 1, lx, 495, 22);
        g.addColorStop(0, 'rgba(255, 200, 95, 0.78)');
        g.addColorStop(1, 'rgba(255, 110, 40, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(lx, 495, 22, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawRoof(r) {
    const x = r.x;
    const y = r.y;
    const w = r.w;
    const h = WORLD_H - y + 40;

    ctx.save();

    const wallGrad = ctx.createLinearGradient(0, y, 0, WORLD_H);
    wallGrad.addColorStop(0, '#5e161d');
    wallGrad.addColorStop(0.25, '#7a1c22');
    wallGrad.addColorStop(1, '#2d0a11');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(x + 14, y + 24, w - 28, h);

    ctx.fillStyle = '#420d14';
    const colSpacing = 140;
    for (let cx = x + 48; cx < x + w - 45; cx += colSpacing) {
      ctx.fillRect(cx - 7, y + 32, 14, h);
    }

    ctx.fillStyle = '#8b1e23';
    ctx.fillRect(x + 6, y + 18, w - 12, 16);
    ctx.fillStyle = '#c88c32';
    ctx.fillRect(x + 8, y + 20, w - 16, 3);

    ctx.fillStyle = '#3b151a';
    for (let bx = x + 22; bx < x + w - 28; bx += 36) {
      ctx.fillRect(bx, y + 24, 16, 9);
      ctx.fillStyle = '#d99c38';
      ctx.fillRect(bx + 2, y + 24, 12, 2);
      ctx.fillStyle = '#3b151a';
    }

    const roofGrad = ctx.createLinearGradient(0, y - 6, 0, y + 22);
    roofGrad.addColorStop(0, '#fce082');
    roofGrad.addColorStop(0.35, '#e29e24');
    roofGrad.addColorStop(1, '#9e5c0a');
    ctx.fillStyle = roofGrad;

    ctx.beginPath();
    ctx.moveTo(x - 16, y - 8);
    ctx.quadraticCurveTo(x + 8, y + 2, x + 28, y);
    ctx.lineTo(x + w - 28, y);
    ctx.quadraticCurveTo(x + w - 8, y + 2, x + w + 16, y - 8);
    ctx.lineTo(x + w + 8, y + 14);
    ctx.quadraticCurveTo(x + w - 10, y + 21, x + w - 28, y + 20);
    ctx.lineTo(x + 28, y + 20);
    ctx.quadraticCurveTo(x + 10, y + 21, x - 8, y + 14);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#fff0a8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x - 14, y - 7);
    ctx.quadraticCurveTo(x + 8, y + 2, x + 28, y + 0.5);
    ctx.lineTo(x + w - 28, y + 0.5);
    ctx.quadraticCurveTo(x + w - 8, y + 2, x + w + 14, y - 7);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(130, 68, 6, 0.48)';
    ctx.lineWidth = 2;
    for (let tx = x + 22; tx < x + w - 20; tx += 18) {
      ctx.beginPath();
      ctx.moveTo(tx, y + 2);
      ctx.lineTo(tx - 3, y + 19);
      ctx.stroke();
    }

    ctx.fillStyle = '#f5c249';
    ctx.beginPath();
    ctx.arc(x - 14, y - 10, 4, 0, Math.PI * 2);
    ctx.arc(x + w + 14, y - 10, 4, 0, Math.PI * 2);
    ctx.fill();

    for (const l of r.lanterns) {
      const lx = x + l.offsetX;
      const sway = Math.sin(elapsed * 2.4 + l.phase) * 3;
      const ly = y + 48;

      const glow = ctx.createRadialGradient(lx + sway, ly, 2, lx + sway, ly, 38);
      glow.addColorStop(0, 'rgba(255, 190, 90, 0.48)');
      glow.addColorStop(1, 'rgba(255, 80, 30, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lx + sway, ly, 38, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#d49a35';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(lx, y + 28);
      ctx.lineTo(lx + sway, ly - 10);
      ctx.stroke();

      ctx.fillStyle = '#d93026';
      ctx.beginPath();
      ctx.ellipse(lx + sway, ly, 10, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f8c352';
      ctx.fillRect(lx + sway - 5, ly - 13, 10, 3);
      ctx.fillRect(lx + sway - 5, ly + 10, 10, 3);
      ctx.strokeStyle = '#e8443a';
      ctx.beginPath();
      ctx.moveTo(lx + sway, ly + 13);
      ctx.lineTo(lx + sway + sway * 0.4, ly + 22);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawObstacle(ob) {
    ctx.save();
    if (ob.type === 'cat') {
      const x = ob.x;
      const y = ob.y;
      const tailWag = Math.sin(elapsed * 6 + ob.phase) * 5;
      const isGinger = ob.variant === 'ginger';
      const bodyColor = isGinger ? '#e68635' : '#242331';
      const accentColor = isGinger ? '#f9cb87' : '#f2ede4';

      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(x, y - 1, 18, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 12, y - 8);
      ctx.quadraticCurveTo(x + 25, y - 18 + tailWag, x + 19, y - 28 + tailWag);
      ctx.stroke();

      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.ellipse(x + 2, y - 12, 14, 11, -0.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = accentColor;
      ctx.beginPath();
      ctx.ellipse(x - 6, y - 10, 5, 7, 0.1, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(x - 8, y - 22, 9.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(x - 15, y - 27);
      ctx.lineTo(x - 14, y - 37);
      ctx.lineTo(x - 8, y - 30);
      ctx.moveTo(x - 7, y - 30);
      ctx.lineTo(x - 2, y - 37);
      ctx.lineTo(x - 1, y - 27);
      ctx.fill();

      ctx.fillStyle = '#ffe169';
      ctx.beginPath();
      ctx.arc(x - 12, y - 22, 1.8, 0, Math.PI * 2);
      ctx.arc(x - 6, y - 22, 1.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#d9382e';
      ctx.fillRect(x - 14, y - 15, 11, 2.5);
      ctx.fillStyle = '#f8d25c';
      ctx.beginPath();
      ctx.arc(x - 11, y - 12.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (ob.type === 'ridge') {
      const x = ob.x;
      const y = ob.y;

      ctx.fillStyle = '#a85d10';
      ctx.fillRect(x - 18, y - 8, 36, 8);
      ctx.fillStyle = '#f2b841';
      ctx.fillRect(x - 16, y - 11, 32, 4);

      const beastGrad = ctx.createLinearGradient(x - 15, y - 40, x + 15, y - 8);
      beastGrad.addColorStop(0, '#44b89d');
      beastGrad.addColorStop(0.5, '#f0b84b');
      beastGrad.addColorStop(1, '#b66914');
      ctx.fillStyle = beastGrad;

      ctx.beginPath();
      ctx.moveTo(x - 14, y - 11);
      ctx.lineTo(x - 16, y - 28);
      ctx.quadraticCurveTo(x - 10, y - 42, x + 2, y - 38);
      ctx.lineTo(x + 14, y - 42);
      ctx.quadraticCurveTo(x + 18, y - 26, x + 13, y - 11);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#fff1b5';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = '#fff5d4';
      ctx.beginPath();
      ctx.arc(x - 7, y - 28, 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (ob.type === 'bat') {
      const x = ob.x;
      const y = ob.y;
      const flap = Math.sin(elapsed * 18 + ob.phase) * 11;

      const aura = ctx.createRadialGradient(x, y, 4, x, y, 30);
      aura.addColorStop(0, 'rgba(180, 95, 255, 0.25)');
      aura.addColorStop(1, 'rgba(180, 95, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(x, y, 30, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#1f1530';
      ctx.strokeStyle = '#7b52ab';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x - 14, y - 15 + flap, x - 26, y - 4 + flap * 1.15);
      ctx.quadraticCurveTo(x - 14, y + 6, x - 4, y + 4);
      ctx.lineTo(x + 4, y + 4);
      ctx.quadraticCurveTo(x + 14, y + 6, x + 26, y - 4 + flap * 1.15);
      ctx.quadraticCurveTo(x + 14, y - 15 + flap, x, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#2d1e42';
      ctx.beginPath();
      ctx.ellipse(x, y + 1, 7, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x - 5, y - 5);
      ctx.lineTo(x - 6, y - 12);
      ctx.lineTo(x - 1, y - 7);
      ctx.moveTo(x + 1, y - 7);
      ctx.lineTo(x + 6, y - 12);
      ctx.lineTo(x + 5, y - 5);
      ctx.fill();

      ctx.fillStyle = '#ff6b57';
      ctx.beginPath();
      ctx.arc(x - 2.5, y - 1, 1.5, 0, Math.PI * 2);
      ctx.arc(x + 2.5, y - 1, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (ob.type === 'beam') {
      const x = ob.x;
      const bottomY = ob.y;
      const topY = bottomY - ob.h;

      ctx.fillStyle = '#4a121b';
      ctx.fillRect(x - 28, topY - 40, 56, ob.h + 40);

      const beamGrad = ctx.createLinearGradient(0, bottomY - 36, 0, bottomY);
      beamGrad.addColorStop(0, '#9c1e24');
      beamGrad.addColorStop(1, '#5c1016');
      ctx.fillStyle = beamGrad;
      ctx.fillRect(x - 34, bottomY - 34, 68, 34);

      ctx.fillStyle = '#f2be4b';
      ctx.fillRect(x - 35, bottomY - 5, 70, 5);
      ctx.fillRect(x - 35, bottomY - 34, 70, 3);

      ctx.strokeStyle = 'rgba(248, 210, 118, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x - 26, bottomY - 26, 52, 16);

      ctx.fillStyle = '#d99522';
      ctx.beginPath();
      ctx.moveTo(x - 40, topY + 26);
      ctx.lineTo(x + 40, topY + 26);
      ctx.lineTo(x + 34, topY + 38);
      ctx.lineTo(x - 34, topY + 38);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawDartsAndLaunchedEnemies() {
    // Spinning golden shuriken darts
    for (const d of darts) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot);

      ctx.fillStyle = '#f8c852';
      ctx.strokeStyle = '#fff5cc';
      ctx.lineWidth = 1.2;

      for (let k = 0; k < 4; k++) {
        ctx.save();
        ctx.rotate((k * Math.PI) / 2);
        ctx.beginPath();
        ctx.moveTo(0, -3.5);
        ctx.lineTo(13, 0);
        ctx.lineTo(0, 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = '#c9332b';
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Knocked-away cats & bats flying off screen
    for (const le of launchedEnemies) {
      ctx.save();
      ctx.translate(le.x, le.y);
      ctx.rotate(le.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, le.life / 0.5));

      if (le.type === 'cat') {
        const bodyColor = le.variant === 'ginger' ? '#e68635' : '#242331';
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.ellipse(0, 0, 15, 11, 0, 0, Math.PI * 2);
        ctx.arc(-10, -8, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffe169';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-13, -10); ctx.lineTo(-9, -6);
        ctx.moveTo(-9, -10); ctx.lineTo(-13, -6);
        ctx.stroke();
      } else {
        ctx.fillStyle = '#2d1e42';
        ctx.beginPath();
        ctx.ellipse(0, 0, 8, 9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1f1530';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-22, -10);
        ctx.lineTo(-6, 5);
        ctx.lineTo(6, 5);
        ctx.lineTo(22, -10);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawScarfWindTrail(px, py, poseKey, bobY) {
    const speedFactor = Math.min(1.5, speed / BASE_SPEED);
    const anchorX = px - (poseKey === 'duck' ? 12 : 14);
    const anchorY = py + bobY - (poseKey === 'duck' ? 35 : poseKey === 'jump' ? 66 : 62);
    const ribbonLen = (poseKey === 'duck' ? 38 : 46) * speedFactor;

    ctx.save();
    ctx.lineCap = 'round';
    for (let r = 0; r < 2; r++) {
      const offsetY = r * 7 - 2;
      const amp = (4.5 + r * 2.5) * speedFactor;
      const freq = 15 + r * 3;
      ctx.strokeStyle = r === 0 ? 'rgba(218, 42, 34, 0.72)' : 'rgba(248, 86, 66, 0.45)';
      ctx.lineWidth = r === 0 ? 5.2 : 3.2;
      ctx.beginPath();
      ctx.moveTo(anchorX, anchorY + offsetY);
      const segs = 5;
      for (let i = 1; i <= segs; i++) {
        const t = i / segs;
        const sx = anchorX - ribbonLen * t;
        const sy = anchorY + offsetY + Math.sin(elapsed * freq - t * 4.2 + r) * amp * t + (player.vy * 0.015 * t);
        ctx.lineTo(sx, sy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawHeroine() {
    ctx.save();
    const px = player.x;
    const py = player.y;

    const poseKey = player.sliding ? 'duck' : (!player.grounded ? 'jump' : 'run');
    const sprite = sprites[poseKey];

    let offsetX = 0;
    let bobY = player.landDipY;
    let tilt = player.landTilt;
    let strideScaleX = 1;
    let strideScaleY = 1;

    if (input.throwAnimTimer > 0) {
      tilt += 0.07;
      offsetX += 4;
    }

    if (poseKey === 'run') {
      const swing = Math.sin(player.runCycle);
      const stepWave = Math.abs(swing);
      bobY += -stepWave * 7.4;
      offsetX += Math.sin(player.runCycle * 2) * 2.8;
      tilt += 0.075 + Math.sin(player.runCycle * 2) * 0.05;
      strideScaleX = 0.955 + stepWave * 0.095;
      strideScaleY = 1.035 - stepWave * 0.065;
    } else if (poseKey === 'jump') {
      tilt += Math.max(-0.11, Math.min(0.15, player.vy * 0.00017));
    } else {
      tilt += -0.03;
    }

    if (player.currentRoof && px > player.currentRoof.x && px < player.currentRoof.x + player.currentRoof.w) {
      const distFromRoof = Math.max(0, player.currentRoof.y - (py + bobY));
      if (distFromRoof < 155) {
        const sScale = Math.max(0.32, 1 - distFromRoof / 160);
        const shadowW = player.sliding ? 25 : (19 + Math.abs(Math.sin(player.runCycle)) * 5);
        ctx.fillStyle = `rgba(0, 0, 0, ${(0.34 * sScale).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(px + offsetX, player.currentRoof.y + 1, shadowW * sScale, 4.8 * sScale, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawScarfWindTrail(px + offsetX, py, poseKey, bobY);

    ctx.translate(px + offsetX, py + bobY);
    ctx.rotate(tilt);
    ctx.scale(player.squashX * strideScaleX, player.squashY * strideScaleY);

    if (sprite) {
      const drawX = -sprite.drawW * sprite.anchorRatioX;
      const drawY = -sprite.drawH + 3;

      if (poseKey === 'run' && sprite.parts) {
        const parts = sprite.parts;
        const swing = Math.sin(player.runCycle);
        const frontAngle = 0.16 + swing * 0.28;
        const backAngle = -0.16 - swing * 0.30;
        const frontLift = -Math.max(0, -swing) * 3.5;
        const backLift = -Math.max(0, swing) * 4.5;

        const hipBX = drawX + sprite.drawW * parts.hipBackXRatio;
        const hipBY = drawY + sprite.drawH * parts.hipBackYRatio;
        const hipFX = drawX + sprite.drawW * parts.hipFrontXRatio;
        const hipFY = drawY + sprite.drawH * parts.hipFrontYRatio;

        ctx.save();
        ctx.translate(hipBX, hipBY + backLift);
        ctx.rotate(backAngle);
        ctx.drawImage(parts.backLeg, -sprite.drawW * parts.hipBackXRatio, -sprite.drawH * parts.hipBackYRatio, sprite.drawW, sprite.drawH);
        ctx.restore();

        ctx.fillStyle = '#232838';
        ctx.beginPath();
        ctx.ellipse((hipBX + hipFX) * 0.5, (hipBY + hipFY) * 0.5, sprite.drawW * 0.11, sprite.drawH * 0.055, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.save();
        ctx.translate(hipFX, hipFY + frontLift);
        ctx.rotate(frontAngle);
        ctx.drawImage(parts.frontLeg, -sprite.drawW * parts.hipFrontXRatio, -sprite.drawH * parts.hipFrontYRatio, sprite.drawW, sprite.drawH);
        ctx.restore();

        ctx.save();
        ctx.translate(0, -Math.abs(Math.cos(player.runCycle)) * 1.4);
        ctx.rotate(Math.sin(player.runCycle * 2) * 0.025);
        ctx.drawImage(parts.upper, drawX, drawY, sprite.drawW, sprite.drawH);
        ctx.restore();
      } else {
        ctx.drawImage(sprite.canvas, drawX, drawY, sprite.drawW, sprite.drawH);
      }
    } else {
      ctx.fillStyle = '#1f2437';
      ctx.beginPath();
      ctx.roundRect(-14, -72, 28, 70, 8);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawParticlesAndLeaves() {
    for (const lf of ambientLeaves) {
      ctx.save();
      ctx.translate(lf.x, lf.y);
      ctx.rotate(lf.rot);
      ctx.fillStyle = lf.hue === 'gold'
        ? 'rgba(248, 198, 92, 0.55)'
        : 'rgba(245, 130, 118, 0.55)';
      ctx.beginPath();
      ctx.ellipse(0, 0, lf.size, lf.size * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const p of particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.kind === 'streak') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.len, p.y);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const ft of floatingTexts) {
      const alpha = Math.max(0, Math.min(1, ft.life / ft.maxLife));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '700 18px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillText(ft.text, ft.x + 1, ft.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  function render() {
    const scale = canvas.height / WORLD_H;
    ctx.save();
    ctx.scale(scale, scale);

    if (shakeTimer > 0) {
      const mag = (shakeTimer / 0.28) * 7;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    drawSkyAndSun();
    drawParallaxLayers();

    for (const r of roofs) {
      drawRoof(r);
    }
    for (const ob of obstacles) {
      drawObstacle(ob);
    }

    drawDartsAndLaunchedEnemies();
    drawHeroine();
    drawParticlesAndLeaves();

    ctx.restore();
  }

  function loop(timestamp) {
    if (!lastTime) lastTime = timestamp;
    const rawDt = (timestamp - lastTime) / 1000;
    lastTime = timestamp;
    const dt = Math.min(rawDt, 0.05);

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // ==================== INPUT HANDLERS ====================

  window.addEventListener('keydown', (e) => {
    const code = e.code;
    if (code === 'Space' || code === 'ArrowUp' || code === 'KeyW') {
      e.preventDefault();
      if (e.repeat) return;
      if (gameState === STATE.READY || gameState === STATE.GAMEOVER) {
        startGame();
      } else {
        triggerJump();
      }
    } else if (code === 'ArrowDown' || code === 'KeyS') {
      e.preventDefault();
      triggerSlide(true);
    } else if (code === 'KeyJ' || code === 'KeyF') {
      e.preventDefault();
      if (e.repeat) return;
      triggerAttack();
    } else if (code === 'Enter') {
      if (gameState !== STATE.PLAYING) {
        e.preventDefault();
        startGame();
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowDown' || e.code === 'KeyS') {
      triggerSlide(false);
    }
  });

  const bindHoldButton = (el, onDown, onUp) => {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.classList.add('is-active');
      onDown();
    });
    const end = (e) => {
      e.preventDefault();
      el.classList.remove('is-active');
      if (onUp) onUp();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', end);
  };

  bindHoldButton(btnJump, () => triggerJump(), null);
  bindHoldButton(btnSlide, () => triggerSlide(true), () => triggerSlide(false));
  bindHoldButton(btnAttack, () => triggerAttack(), null);

  canvas.addEventListener('pointerdown', (e) => {
    if (gameState !== STATE.PLAYING) return;
    const rect = canvas.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(rect.width, 1);
    if (relX < 0.32) {
      triggerSlide(true);
    } else {
      triggerJump();
    }
  });

  canvas.addEventListener('pointerup', () => {
    if (input.slideHeld) triggerSlide(false);
  });

  startBtn.addEventListener('click', startGame);
  restartBtn.addEventListener('click', startGame);

  soundToggleBtn.addEventListener('click', () => {
    const nextMuted = SoundFX.enabled;
    SoundFX.setMuted(nextMuted);
    soundIcon.textContent = SoundFX.enabled ? '🔊' : '🔇';
    soundToggleBtn.classList.toggle('is-muted', !SoundFX.enabled);
    if (SoundFX.enabled) SoundFX.ensure();
    soundToggleBtn.blur();
  });

  document.addEventListener('visibilitychange', () => {
    if (!SoundFX.ctx) return;
    if (document.hidden) {
      SoundFX.ctx.suspend().catch(() => {});
    } else if (SoundFX.enabled && gameState === STATE.PLAYING) {
      SoundFX.ctx.resume().catch(() => {});
    }
  });

  window.addEventListener('resize', resize);

  // Boot
  loadCharacterSprites();
  resize();
  initScenery();
  resetWorld();
  requestAnimationFrame(loop);
})();
