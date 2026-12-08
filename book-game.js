// "Shelf Catch" — Interactive 30-Second Hero Book-Catching Mini-Game for Reader's Paradise
// Pure vanilla JS + Canvas2D + Procedural Web Audio + Zero-GC Particle Pool

import {
  GAME_CONFIG,
  ITEM_TYPES,
  createInitialGameState,
  getComboMultiplier,
  pickPrizeBook,
  startNewRound,
  stepGame,
} from './book-game-logic.js';

const BEST_SCORE_KEY = 'rp_shelf_catch_best_v1';

function loadBestScore() {
  try {
    const val = parseInt(window.localStorage.getItem(BEST_SCORE_KEY) || '0', 10);
    return Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score) {
  try {
    window.localStorage.setItem(BEST_SCORE_KEY, String(Math.floor(score)));
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  unlock() {
    if (this.muted) return;
    if (!this.ctx && (window.AudioContext || window.webkitAudioContext)) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  playTone(freq, duration, type = 'triangle', gainPeak = 0.08, delay = 0) {
    if (this.muted || !this.ctx) return;
    try {
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Ignore audio errors
    }
  }

  playCatch(streak = 1) {
    const semitoneBoost = Math.min(streak - 1, 8);
    const base = 440 * Math.pow(2, semitoneBoost / 12);
    const jitter = 0.96 + Math.random() * 0.08;
    this.playTone(base * jitter, 0.13, 'triangle', 0.075, 0);
  }

  playGolden() {
    this.playTone(587.33, 0.16, 'triangle', 0.08, 0);
    this.playTone(880.0, 0.22, 'sine', 0.085, 0.06);
  }

  playChaiHit() {
    this.playTone(170, 0.18, 'sawtooth', 0.065, 0);
    this.playTone(125, 0.22, 'triangle', 0.07, 0.05);
  }

  playRoundComplete(isVictory = true) {
    if (isVictory) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        this.playTone(f, 0.2, 'triangle', 0.07, i * 0.075);
      });
    } else {
      [330, 293.66, 246.94].forEach((f, i) => {
        this.playTone(f, 0.2, 'triangle', 0.065, i * 0.09);
      });
    }
  }
}

export class ShelfCatchGame {
  constructor(rootEl, { catalog = [], assetPrefix = './assets/images/', onInspectBook = null } = {}) {
    this.rootEl = rootEl;
    this.catalog = catalog;
    this.assetPrefix = assetPrefix;
    this.onInspectBook = onInspectBook;

    this.canvas = rootEl.querySelector('#shelf-game-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;

    // HUD & Overlay Elements
    this.titleOverlay = rootEl.querySelector('#shelf-game-title');
    this.hudBar = rootEl.querySelector('#shelf-game-hud');
    this.pauseOverlay = rootEl.querySelector('#shelf-game-pause');
    this.overOverlay = rootEl.querySelector('#shelf-game-over');

    this.scoreEl = rootEl.querySelector('#game-hud-score');
    this.streakEl = rootEl.querySelector('#game-hud-streak');
    this.timeEl = rootEl.querySelector('#game-hud-time');
    this.heartsEl = rootEl.querySelector('#game-hud-hearts');
    this.bestEl = document.getElementById('hero-game-best');
    this.plateStatusEl = document.getElementById('hero-game-status');

    this.muteBtn = rootEl.querySelector('#game-btn-mute');
    this.pauseBtn = rootEl.querySelector('#game-btn-pause');

    // End summary elements
    this.overTitleEl = rootEl.querySelector('#game-over-title');
    this.overScoreEl = rootEl.querySelector('#game-over-score');
    this.overBooksEl = rootEl.querySelector('#game-over-books');
    this.overBestEl = rootEl.querySelector('#game-over-best');
    this.overPrizeNameEl = rootEl.querySelector('#game-over-prize-name');
    this.overPrizeBtn = rootEl.querySelector('#game-over-prize-btn');

    this.state = createInitialGameState(loadBestScore());
    this.sfx = new SoundFX();

    // Input state
    this.keys = { left: false, right: false };
    this.pointerX = null;
    this.pointerActive = false;

    // Zero-GC Pooled Particle Ring Buffer (64 slots)
    this.particlePool = Array.from({ length: 64 }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0.5,
      size: 4,
      color: '#c00000',
      rot: 0,
      vrot: 0,
      shape: 'page', // 'page' | 'spark' | 'drop'
    }));
    this.particleCursor = 0;

    // Pooled Floating Text Popups (12 slots)
    this.popupPool = Array.from({ length: 12 }, () => ({
      active: false,
      x: 0,
      y: 0,
      vy: -42,
      life: 0,
      maxLife: 0.9,
      text: '',
      color: '#161111',
      small: false,
    }));
    this.popupCursor = 0;

    // Preload boy sprite for seamless multiply compositing on canvas
    this.boyWalkImg = new Image();
    this.boyWalkImg.src = `${assetPrefix}boy-walking.jpg`;

    this.rafId = null;
    this.lastFrameTime = 0;
    this.ambientTime = 0;
    this.prizeBook = null;

    this._bindEvents();
    this._setupResize();
    this._syncStateUI();
    this._renderFrame(0);
    this._startLoop();
  }

  _bindEvents() {
    // Primary Start & Replay buttons
    this.rootEl.querySelectorAll('[data-start="true"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        this.start();
      });
    });

    const resumeBtn = this.rootEl.querySelector('#game-btn-resume');
    const restartBtn = this.rootEl.querySelector('#game-btn-restart');
    const titleBtn = this.rootEl.querySelector('#game-btn-title');

    if (resumeBtn) {
      resumeBtn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        this.togglePause();
      });
    }
    if (restartBtn) {
      restartBtn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        this.start();
      });
    }
    if (titleBtn) {
      titleBtn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        this.returnToTitle();
      });
    }

    if (this.pauseBtn) {
      this.pauseBtn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        this.togglePause();
      });
    }

    if (this.muteBtn) {
      this.muteBtn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        this._handleToggleMute();
      });
    }

    if (this.overPrizeBtn) {
      this.overPrizeBtn.addEventListener('click', () => {
        if (this.prizeBook && typeof this.onInspectBook === 'function') {
          this.onInspectBook(this.prizeBook.id);
        }
      });
    }

    // Pointer / Touch controls mapped through live getBoundingClientRect()
    if (this.canvas) {
      const mapPointerToWorldX = (clientX) => {
        const rect = this.canvas.getBoundingClientRect();
        if (!rect.width) return GAME_CONFIG.worldWidth / 2;
        const normX = (clientX - rect.left) / rect.width;
        return Math.max(0, Math.min(GAME_CONFIG.worldWidth, normX * GAME_CONFIG.worldWidth));
      };

      this.canvas.addEventListener('pointerdown', (e) => {
        if (this.state.phase !== 'playing') return;
        this.sfx.unlock();
        this.pointerActive = true;
        this.pointerX = mapPointerToWorldX(e.clientX);
      });

      this.canvas.addEventListener('pointermove', (e) => {
        if (this.state.phase !== 'playing') return;
        if (e.pointerType === 'mouse' || this.pointerActive) {
          this.pointerX = mapPointerToWorldX(e.clientX);
        }
      });

      window.addEventListener('pointerup', () => {
        this.pointerActive = false;
      });

      this.canvas.addEventListener('pointerleave', () => {
        if (!this.pointerActive) {
          this.pointerX = null;
        }
      });
    }

    // Keyboard controls (respecting form inputs & open modals)
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement ? document.activeElement.tagName : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.body.classList.contains('modal-open') || document.body.classList.contains('is-loading')) {
        return;
      }

      if (this.state.phase === 'playing') {
        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
          this.keys.left = true;
          this.pointerX = null;
          e.preventDefault();
        } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
          this.keys.right = true;
          this.pointerX = null;
          e.preventDefault();
        } else if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
          this.togglePause();
          e.preventDefault();
        } else if (e.key === 'm' || e.key === 'M') {
          this._handleToggleMute();
        }
      } else if (this.state.phase === 'paused') {
        if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
          this.togglePause();
          e.preventDefault();
        } else if (e.key === 'm' || e.key === 'M') {
          this._handleToggleMute();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') this.keys.left = false;
      if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') this.keys.right = false;
    });

    // Clear held inputs on blur / tab switch without auto-pausing
    const clearHeld = () => {
      this.keys.left = false;
      this.keys.right = false;
      this.pointerActive = false;
    };
    window.addEventListener('blur', clearHeld);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearHeld();
    });
  }

  _setupResize() {
    if (!this.canvas || !this.ctx) return;
    const resize = () => {
      const rect = this.rootEl.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(280, Math.round(rect.width || GAME_CONFIG.worldWidth));
      const h = Math.max(260, Math.round(rect.height || GAME_CONFIG.worldHeight));
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.dpr = dpr;
      this.viewW = w;
      this.viewH = h;
    };
    resize();
    if ('ResizeObserver' in window) {
      this.resizeObserver = new ResizeObserver(resize);
      this.resizeObserver.observe(this.rootEl);
    } else {
      window.addEventListener('resize', resize);
    }
  }

  _handleToggleMute() {
    const muted = this.sfx.toggleMute();
    if (this.muteBtn) {
      this.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
      this.muteBtn.setAttribute('aria-label', muted ? 'Unmute game sound' : 'Mute game sound');
      this.muteBtn.classList.toggle('is-muted', muted);
    }
  }

  start() {
    this.sfx.unlock();
    this.keys.left = false;
    this.keys.right = false;
    this.pointerActive = false;
    this.pointerX = null;
    this.prizeBook = null;

    // Reset particle & popup pools
    for (const p of this.particlePool) p.active = false;
    for (const pop of this.popupPool) pop.active = false;

    this.state = startNewRound(this.state);
    this._syncStateUI();
    this._updateHUD();
  }

  togglePause() {
    if (this.state.phase === 'playing') {
      this.state.phase = 'paused';
      this.keys.left = false;
      this.keys.right = false;
      this.pointerActive = false;
      this._syncStateUI();
    } else if (this.state.phase === 'paused') {
      this.state.phase = 'playing';
      this.lastFrameTime = performance.now();
      this._syncStateUI();
    }
  }

  returnToTitle() {
    this.state = createInitialGameState(this.state.bestScore);
    this.keys.left = false;
    this.keys.right = false;
    this.pointerX = null;
    this._syncStateUI();
    this._updateHUD();
  }

  _syncStateUI() {
    const phase = this.state.phase;
    this.rootEl.dataset.gameState = phase;
    document.body.dataset.gameState = phase;

    if (this.titleOverlay) this.titleOverlay.hidden = phase !== 'title';
    if (this.hudBar) this.hudBar.hidden = phase !== 'playing' && phase !== 'paused';
    if (this.pauseOverlay) this.pauseOverlay.hidden = phase !== 'paused';
    if (this.overOverlay) this.overOverlay.hidden = phase !== 'gameover';

    if (this.bestEl) {
      this.bestEl.textContent = `BEST ${this.state.bestScore}`;
    }

    if (this.plateStatusEl) {
      if (phase === 'playing') {
        this.plateStatusEl.textContent = 'Move mouse or ← → · Dodge spilled chai · P Pause';
      } else if (phase === 'paused') {
        this.plateStatusEl.textContent = 'Game paused — press P or Resume to continue';
      } else if (phase === 'gameover') {
        this.plateStatusEl.textContent = this.state.isNewBest
          ? `New bookstore record: ${this.state.score} pts!`
          : `Round finished — ${this.state.booksCaught} books shelved`;
      } else {
        this.plateStatusEl.textContent = '30s Shelf Catch · Catch books & dodge chai';
      }
    }

    if (phase === 'gameover') {
      saveBestScore(this.state.bestScore);
      this.prizeBook = pickPrizeBook(this.state, this.catalog);
      if (this.overTitleEl) {
        this.overTitleEl.textContent =
          this.state.endReason === 'hearts' ? 'Chai on the Shelves!' : 'Time’s Up — Great Catch!';
      }
      if (this.overScoreEl) {
        this.overScoreEl.textContent = String(this.state.score);
      }
      if (this.overBooksEl) {
        this.overBooksEl.textContent = String(this.state.booksCaught);
      }
      if (this.overBestEl) {
        this.overBestEl.textContent = this.state.isNewBest
          ? `${this.state.bestScore} NEW`
          : String(this.state.bestScore);
      }
      if (this.overPrizeNameEl && this.prizeBook) {
        this.overPrizeNameEl.textContent = `${this.prizeBook.title} (Shelf ${this.prizeBook.shelfCode})`;
      }
      if (this.overPrizeBtn) {
        this.overPrizeBtn.hidden = !this.prizeBook;
      }
    }
  }

  _updateHUD() {
    if (this.scoreEl) this.scoreEl.textContent = String(this.state.score);
    if (this.timeEl) this.timeEl.textContent = `${Math.ceil(this.state.timeLeft)}s`;

    const mult = getComboMultiplier(this.state.streak);
    if (this.streakEl) {
      this.streakEl.textContent = mult > 1 ? `x${mult}` : '';
      this.streakEl.hidden = mult <= 1;
    }

    if (this.heartsEl) {
      const filled = this.state.hearts;
      const total = GAME_CONFIG.maxHearts;
      let html = '';
      for (let i = 0; i < total; i++) {
        const isFull = i < filled;
        html += `<span class="game-heart ${isFull ? 'is-full' : 'is-empty'}" aria-hidden="true"></span>`;
      }
      this.heartsEl.innerHTML = html;
      this.heartsEl.setAttribute('aria-label', `${filled} of ${total} bookmark hearts left`);
    }
  }

  _emitParticles(x, y, count, palette, shape) {
    for (let i = 0; i < count; i++) {
      const p = this.particlePool[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particlePool.length;
      const angle = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
      const speed = 75 + Math.random() * 145;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed + (Math.random() - 0.5) * 45;
      p.vy = Math.sin(angle) * speed - 20;
      p.life = 0;
      p.maxLife = 0.42 + Math.random() * 0.3;
      p.size = shape === 'page' ? 5 + Math.random() * 3 : 3 + Math.random() * 3;
      p.color = palette[i % palette.length];
      p.rot = Math.random() * Math.PI * 2;
      p.vrot = (Math.random() - 0.5) * 10;
      p.shape = shape;
    }
  }

  _emitPopup(x, y, text, color, small = false) {
    const pop = this.popupPool[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % this.popupPool.length;
    pop.active = true;
    pop.x = Math.max(66, Math.min(GAME_CONFIG.worldWidth - 66, x));
    pop.y = y;
    pop.vy = small ? -32 : -46;
    pop.life = 0;
    pop.maxLife = small ? 1.05 : 0.78;
    pop.text = text;
    pop.color = color;
    pop.small = small;
  }

  _handleEvents(events) {
    for (const ev of events) {
      if (ev.type === 'catch-classic') {
        this.sfx.playCatch(ev.streak);
        this._emitParticles(ev.x, ev.y, 7, ['#ffffff', '#f4ead8', '#c00000'], 'page');
        const label = ev.multiplier > 1 ? `+${ev.points} x${ev.multiplier}` : `+${ev.points}`;
        this._emitPopup(ev.x, ev.y - 16, label, '#9c0101', false);
      } else if (ev.type === 'catch-golden') {
        this.sfx.playGolden();
        this._emitParticles(ev.x, ev.y, 16, ['#f2cb6b', '#d8a648', '#ffffff', '#e30202'], 'spark');
        this._emitPopup(ev.x, ev.y - 22, `+${ev.points} SIGNED!`, '#9c6806', false);
        if (ev.book && ev.book.title) {
          const shortTitle =
            ev.book.title.length > 22 ? ev.book.title.slice(0, 20) + '…' : ev.book.title;
          this._emitPopup(ev.x, ev.y - 2, shortTitle, '#6f0202', true);
        }
      } else if (ev.type === 'hit-chai') {
        this.sfx.playChaiHit();
        this._emitParticles(ev.x, ev.y, 14, ['#b85d38', '#8a4220', '#dfbfa3'], 'drop');
        this._emitPopup(ev.x, ev.y - 14, 'CHAI SPLASH!', '#b82510', false);
      } else if (ev.type === 'round-end') {
        this.sfx.playRoundComplete(ev.reason === 'time');
        this._syncStateUI();
      }
    }
  }

  _startLoop() {
    this.lastFrameTime = performance.now();
    const tick = (now) => {
      const rawDt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);
      this.ambientTime += dt;

      if (this.state.phase === 'playing') {
        const events = stepGame(
          this.state,
          dt,
          { left: this.keys.left, right: this.keys.right, pointerX: this.pointerX },
          this.catalog
        );
        if (events.length > 0) {
          this._handleEvents(events);
        }
        this._updateParticlesAndPopups(dt);
        this._updateHUD();
      } else {
        this._updateParticlesAndPopups(dt);
      }

      this._renderFrame(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _updateParticlesAndPopups(dt) {
    for (const p of this.particlePool) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.vy += 320 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
    }

    for (const pop of this.popupPool) {
      if (!pop.active) continue;
      pop.life += dt;
      if (pop.life >= pop.maxLife) {
        pop.active = false;
        continue;
      }
      pop.y += pop.vy * dt;
    }
  }

  _renderFrame() {
    if (!this.ctx || !this.canvas) return;
    const ctx = this.ctx;
    const W = GAME_CONFIG.worldWidth;
    const H = GAME_CONFIG.worldHeight;

    ctx.save();
    const scaleX = this.canvas.width / W;
    const scaleY = this.canvas.height / H;
    ctx.scale(scaleX, scaleY);

    // Trauma camera shake
    if (this.state.shakeTrauma > 0.01) {
      const mag = this.state.shakeTrauma * this.state.shakeTrauma * 9;
      ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
    }

    // 1. Warm archival paper backdrop
    const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.42, 20, W * 0.5, H * 0.5, W * 0.72);
    bgGrad.addColorStop(0, '#ffffff');
    bgGrad.addColorStop(0.65, '#faf6ef');
    bgGrad.addColorStop(1, '#efe7db');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Subtle sunlit bookstore shelves silhouette in background
    this._drawBackgroundShelves(ctx, W, H);

    // 3. Wooden bookstore floor
    ctx.fillStyle = '#e5d8c5';
    ctx.fillRect(0, GAME_CONFIG.floorY, W, H - GAME_CONFIG.floorY);
    ctx.fillStyle = 'rgba(111, 2, 2, 0.16)';
    ctx.fillRect(0, GAME_CONFIG.floorY, W, 2);

    // 4. Falling books & chai cups
    if (this.state.phase === 'playing' || this.state.phase === 'paused') {
      for (const item of this.state.items) {
        this._drawItem(ctx, item);
      }

      // 5. Boy player sprite
      this._drawBoyPlayer(ctx, this.state.player);
    } else {
      // Gentle ambient floating book pages behind Title/GameOver overlays
      this._drawAmbientPages(ctx, W, H);
    }

    // 6. Particles & floating score popups
    this._drawParticles(ctx);
    this._drawPopups(ctx);

    ctx.restore();
  }

  _drawBackgroundShelves(ctx, W) {
    ctx.save();
    ctx.fillStyle = 'rgba(111, 2, 2, 0.045)';
    const shelfYs = [104, 192, 280];
    for (const sy of shelfYs) {
      ctx.fillRect(24, sy, W - 48, 5);
      // Soft book silhouettes resting on each shelf
      let bx = 36;
      let idx = 0;
      while (bx < W - 46) {
        const bw = 12 + ((idx * 7) % 10);
        const bh = 26 + ((idx * 13) % 18);
        ctx.fillStyle = idx % 5 === 0 ? 'rgba(192, 0, 0, 0.06)' : 'rgba(60, 35, 30, 0.045)';
        ctx.fillRect(bx, sy - bh, bw, bh);
        bx += bw + 4 + (idx % 3) * 3;
        idx += 1;
      }
      ctx.fillStyle = 'rgba(111, 2, 2, 0.045)';
    }
    ctx.restore();
  }

  _drawAmbientPages(ctx, W) {
    ctx.save();
    for (let i = 0; i < 6; i++) {
      const t = this.ambientTime * 0.45 + i * 1.15;
      const x = 50 + ((i * 82) % (W - 90)) + Math.sin(t) * 14;
      const y = 70 + ((i * 54) % 210) + Math.cos(t * 0.9) * 10;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(t) * 0.3);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(192, 0, 0, 0.12)' : 'rgba(216, 166, 72, 0.18)';
      ctx.fillRect(-7, -5, 14, 10);
      ctx.restore();
    }
    ctx.restore();
  }

  _drawItem(ctx, item) {
    ctx.save();
    ctx.translate(item.x, item.y);
    const tilt = item.rotation + Math.sin(item.age * item.swayFreq + item.phaseOffset) * 0.14;
    ctx.rotate(tilt);

    if (item.type === ITEM_TYPES.CHAI) {
      // Subtle crimson warning ring telegraph around falling chai cup
      const pulse = 0.55 + Math.sin(item.age * 14) * 0.35;
      ctx.strokeStyle = `rgba(227, 2, 2, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(0, 2, 23, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Terracotta kulhad chai cup
      ctx.fillStyle = '#b85d38';
      ctx.beginPath();
      ctx.moveTo(-12, -10);
      ctx.lineTo(12, -10);
      ctx.lineTo(9, 13);
      ctx.lineTo(-9, 13);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#632913';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Chai liquid rim
      ctx.fillStyle = '#e5b887';
      ctx.beginPath();
      ctx.ellipse(0, -10, 12, 3.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Steam wisps
      ctx.strokeStyle = 'rgba(130, 72, 42, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-4, -15);
      ctx.quadraticCurveTo(-7, -21, -3, -25);
      ctx.moveTo(4, -15);
      ctx.quadraticCurveTo(7, -21, 3, -25);
      ctx.stroke();
    } else {
      const w = item.width;
      const h = item.height;
      const isGold = item.type === ITEM_TYPES.GOLDEN;

      if (isGold) {
        // Warm brass halo behind Golden Signed Edition
        const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 32);
        halo.addColorStop(0, 'rgba(242, 203, 107, 0.55)');
        halo.addColorStop(1, 'rgba(242, 203, 107, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, 32, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft shadow
      ctx.fillStyle = 'rgba(22, 8, 8, 0.16)';
      ctx.fillRect(-w / 2 + 3, -h / 2 + 4, w, h);

      // Book cover board
      ctx.fillStyle = item.color;
      ctx.fillRect(-w / 2, -h / 2, w, h);

      // Cream page edge on right
      ctx.fillStyle = '#fdf8ee';
      ctx.fillRect(w / 2 - 5, -h / 2 + 2, 4, h - 4);

      // Spine binding highlight on left
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.fillRect(-w / 2 + 3, -h / 2 + 1, 2, h - 2);

      // Outer border
      ctx.strokeStyle = isGold ? '#7a5204' : 'rgba(22, 10, 10, 0.4)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(-w / 2, -h / 2, w, h);

      // Decorative title bar / brass star
      if (isGold) {
        ctx.fillStyle = '#fff9e6';
        ctx.beginPath();
        ctx.arc(-1, -4, 5, 0, Math.PI * 2);
        ctx.fill();
        // Crimson silk ribbon tail
        ctx.fillStyle = '#e30202';
        ctx.fillRect(-2, h / 2 - 1, 4, 9);
      } else {
        ctx.fillStyle = 'rgba(250, 246, 240, 0.78)';
        ctx.fillRect(-w / 2 + 7, -h / 2 + 10, w - 16, 3);
        ctx.fillRect(-w / 2 + 7, -h / 2 + 16, w - 20, 2);
      }
    }

    ctx.restore();
  }

  _drawBoyPlayer(ctx, player) {
    const bob = Math.abs(Math.sin(player.strideDist * 0.085)) * 4.5;

    // Grounded shadow beneath boy's sneakers
    ctx.save();
    ctx.fillStyle = 'rgba(42, 18, 12, 0.18)';
    ctx.beginPath();
    ctx.ellipse(player.x, player.y + 1, 28, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Subtle catch / hurt ring feedback
    if (player.catchFlash > 0 || player.hurtFlash > 0) {
      ctx.save();
      ctx.strokeStyle =
        player.hurtFlash > 0
          ? `rgba(227, 2, 2, ${(player.hurtFlash * 2.5).toFixed(2)})`
          : `rgba(216, 166, 72, ${(player.catchFlash * 4.5).toFixed(2)})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(player.x, player.y - 36, 42, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Boy illustrated sprite composited seamlessly via multiply
    if (this.boyWalkImg.complete && this.boyWalkImg.naturalWidth > 0) {
      ctx.save();
      ctx.translate(player.x, player.y - bob);
      ctx.scale(player.facing * player.squashX, player.squashY);
      ctx.globalCompositeOperation = 'multiply';
      const drawW = 86;
      const drawH = 86;
      ctx.drawImage(this.boyWalkImg, -drawW / 2, -drawH + 6, drawW, drawH);
      ctx.restore();
    } else {
      // Crisp fallback silhouette while image warms up
      ctx.save();
      ctx.fillStyle = '#c00000';
      ctx.beginPath();
      ctx.arc(player.x, player.y - 36, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawParticles(ctx) {
    for (const p of this.particlePool) {
      if (!p.active) continue;
      const alpha = Math.max(0, 1 - p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'drop') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.65, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
      }
      ctx.restore();
    }
  }

  _drawPopups(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    for (const pop of this.popupPool) {
      if (!pop.active) continue;
      const alpha = Math.max(0, 1 - pop.life / pop.maxLife);
      ctx.globalAlpha = alpha;
      ctx.font = pop.small
        ? '600 11px "Plus Jakarta Sans", sans-serif'
        : '700 14px "JetBrains Mono", monospace';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.restore();
  }
}
