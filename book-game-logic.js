// Pure, decoupled simulation engine for "Shelf Catch" — Reader's Paradise Hero Mini-Game
// Zero DOM or Canvas dependencies so every rule is fast and unit-testable via node:test.

export const GAME_CONFIG = {
  worldWidth: 480,
  worldHeight: 400,
  floorY: 356,
  roundDurationSec: 30,
  maxHearts: 3,
  playerWidth: 74,
  playerHeight: 82,
  playerSpeed: 370,
  playerMarginX: 40,
  catchRadiusX: 44,
  catchRadiusY: 42,
  classicPoints: 10,
  goldenPoints: 35,
};

export const ITEM_TYPES = {
  CLASSIC: 'classic',
  GOLDEN: 'golden',
  CHAI: 'chai',
};

const CLASSIC_SPINE_COLORS = ['#c00000', '#6f0202', '#1d3b53', '#2d5a3d', '#9c4a1a', '#4a2545'];

/**
 * Computes progressive difficulty parameters across the 30-second round.
 * First 8 seconds are warm and welcoming; speed, cadence, and chai/golden mix ramp smoothly.
 */
export function getDifficultyAt(elapsedSec) {
  const t = Math.max(0, Math.min(1, elapsedSec / GAME_CONFIG.roundDurationSec));
  return {
    spawnIntervalSec: 0.92 - t * 0.44, // 0.92s -> 0.48s
    speedMultiplier: 1 + t * 0.58, // 1.0x -> 1.58x
    chaiChance: 0.14 + t * 0.14, // 14% -> 28%
    goldenChance: 0.15 + t * 0.08, // 15% -> 23%
  };
}

/**
 * Creates a clean initial simulation snapshot for a fresh round.
 */
export function createInitialGameState(bestScore = 0) {
  return {
    phase: 'title', // 'title' | 'playing' | 'paused' | 'gameover'
    endReason: '', // 'time' | 'hearts' | ''
    elapsed: 0,
    timeLeft: GAME_CONFIG.roundDurationSec,
    score: 0,
    bestScore: Math.max(0, Math.floor(bestScore || 0)),
    isNewBest: false,
    booksCaught: 0,
    goldenCaught: 0,
    streak: 0,
    bestStreak: 0,
    hearts: GAME_CONFIG.maxHearts,
    spawnTimer: 0.35,
    hitstop: 0,
    shakeTrauma: 0,
    nextEntityId: 1,
    player: {
      x: GAME_CONFIG.worldWidth / 2,
      y: GAME_CONFIG.floorY,
      vx: 0,
      facing: 1, // 1 right, -1 left
      strideDist: 0,
      squashX: 1,
      squashY: 1,
      hurtFlash: 0,
      catchFlash: 0,
    },
    items: [],
    caughtBookIds: [],
    lastCaughtBook: null,
  };
}

/**
 * Transitions state cleanly into active play, preserving high score.
 */
export function startNewRound(state) {
  const next = createInitialGameState(state.bestScore);
  next.phase = 'playing';
  return next;
}

/**
 * Spawns one falling item (classic paperback, golden signed edition, or spilled chai cup).
 */
export function spawnFallingItem(state, catalog = [], rng = Math.random) {
  const diff = getDifficultyAt(state.elapsed);
  const roll = rng();

  let type = ITEM_TYPES.CLASSIC;
  if (roll < diff.chaiChance) {
    type = ITEM_TYPES.CHAI;
  } else if (roll < diff.chaiChance + diff.goldenChance) {
    type = ITEM_TYPES.GOLDEN;
  }

  const padding = 42;
  const x = padding + rng() * (GAME_CONFIG.worldWidth - padding * 2);

  let baseSpeed = 148 + rng() * 44;
  let swayAmp = 10 + rng() * 14;
  let swayFreq = 2.0 + rng() * 1.4;
  let width = 34;
  let height = 44;

  if (type === ITEM_TYPES.GOLDEN) {
    baseSpeed = 165 + rng() * 45;
    swayAmp = 26 + rng() * 16;
    swayFreq = 2.8 + rng() * 1.1;
    width = 38;
    height = 48;
  } else if (type === ITEM_TYPES.CHAI) {
    baseSpeed = 160 + rng() * 46;
    swayAmp = 6 + rng() * 8;
    swayFreq = 5.4; // Faster wobble telegraph so players spot chai immediately
    width = 32;
    height = 36;
  }

  const book =
    type !== ITEM_TYPES.CHAI && catalog.length > 0
      ? catalog[Math.floor(rng() * catalog.length) % catalog.length]
      : null;

  const color =
    type === ITEM_TYPES.GOLDEN
      ? '#d8a648'
      : type === ITEM_TYPES.CHAI
        ? '#b85d38'
        : CLASSIC_SPINE_COLORS[Math.floor(rng() * CLASSIC_SPINE_COLORS.length) % CLASSIC_SPINE_COLORS.length];

  const item = {
    id: state.nextEntityId++,
    type,
    x,
    baseX: x,
    y: -30,
    vy: baseSpeed * diff.speedMultiplier,
    age: 0,
    swayAmp,
    swayFreq,
    phaseOffset: rng() * Math.PI * 2,
    rotation: (rng() - 0.5) * 0.35,
    width,
    height,
    color,
    book,
  };

  state.items.push(item);
  return item;
}

/**
 * Computes streak multiplier (1x up to 4x) from consecutive caught books.
 */
export function getComboMultiplier(streak) {
  if (streak >= 9) return 4;
  if (streak >= 5) return 3;
  if (streak >= 2) return 2;
  return 1;
}

/**
 * Checks whether a falling item overlaps the boy's catch zone.
 */
export function isCaughtByPlayer(item, player) {
  const catchCenterY = player.y - 34;
  const dx = Math.abs(item.x - player.x);
  const dy = Math.abs(item.y - catchCenterY);
  return dx <= GAME_CONFIG.catchRadiusX + item.width * 0.28 && dy <= GAME_CONFIG.catchRadiusY + item.height * 0.25;
}

/**
 * Advances simulation by clamped `dt` seconds.
 * Returns an array of gameplay events (`catch-classic`, `catch-golden`, `hit-chai`, `round-end`)
 * so the renderer and Web Audio layer can trigger synchronized juice without owning rules.
 */
export function stepGame(state, rawDt, input = {}, catalog = [], rng = Math.random) {
  const events = [];
  const dt = Math.min(Math.max(rawDt || 0, 0), 0.05);

  if (state.phase !== 'playing') {
    return events;
  }

  // Decay visual timers even during hitstop
  state.shakeTrauma = Math.max(0, state.shakeTrauma - dt * 2.6);
  state.player.hurtFlash = Math.max(0, state.player.hurtFlash - dt);
  state.player.catchFlash = Math.max(0, state.player.catchFlash - dt);
  state.player.squashX += (1 - state.player.squashX) * Math.min(1, dt * 14);
  state.player.squashY += (1 - state.player.squashY) * Math.min(1, dt * 14);

  if (state.hitstop > 0) {
    state.hitstop = Math.max(0, state.hitstop - dt);
    return events;
  }

  // Advance round clock
  state.elapsed += dt;
  state.timeLeft = Math.max(0, GAME_CONFIG.roundDurationSec - state.elapsed);

  // Move boy via keyboard or direct pointer target
  const minX = GAME_CONFIG.playerMarginX;
  const maxX = GAME_CONFIG.worldWidth - GAME_CONFIG.playerMarginX;
  const prevX = state.player.x;

  const moveAxis = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (moveAxis !== 0) {
    state.player.x += moveAxis * GAME_CONFIG.playerSpeed * dt;
  } else if (typeof input.pointerX === 'number' && !Number.isNaN(input.pointerX)) {
    const targetX = Math.max(minX, Math.min(maxX, input.pointerX));
    const diffX = targetX - state.player.x;
    const maxStep = GAME_CONFIG.playerSpeed * 1.45 * dt;
    if (Math.abs(diffX) <= maxStep) {
      state.player.x = targetX;
    } else {
      state.player.x += Math.sign(diffX) * maxStep;
    }
  }

  state.player.x = Math.max(minX, Math.min(maxX, state.player.x));
  const deltaX = state.player.x - prevX;
  state.player.vx = dt > 0 ? deltaX / dt : 0;
  if (Math.abs(deltaX) > 0.35) {
    state.player.facing = deltaX > 0 ? 1 : -1;
    state.player.strideDist += Math.abs(deltaX);
  }

  // Spawn items on cadence
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    spawnFallingItem(state, catalog, rng);
    const diff = getDifficultyAt(state.elapsed);
    state.spawnTimer = diff.spawnIntervalSec * (0.85 + rng() * 0.3);
  }

  // Update items & resolve catches / misses
  const remaining = [];
  for (const item of state.items) {
    item.age += dt;
    item.y += item.vy * dt;
    item.x = item.baseX + Math.sin(item.age * item.swayFreq + item.phaseOffset) * item.swayAmp;
    item.x = Math.max(24, Math.min(GAME_CONFIG.worldWidth - 24, item.x));

    if (isCaughtByPlayer(item, state.player)) {
      if (item.type === ITEM_TYPES.CHAI) {
        state.hearts = Math.max(0, state.hearts - 1);
        state.streak = 0;
        state.hitstop = 0.06;
        state.shakeTrauma = 0.82;
        state.player.hurtFlash = 0.32;
        state.player.squashX = 1.24;
        state.player.squashY = 0.78;
        events.push({
          type: 'hit-chai',
          x: item.x,
          y: item.y,
          heartsLeft: state.hearts,
        });
        if (state.hearts <= 0) {
          finishRound(state, 'hearts', events);
          return events;
        }
      } else {
        state.streak += 1;
        if (state.streak > state.bestStreak) state.bestStreak = state.streak;
        const mult = getComboMultiplier(state.streak);
        const basePts =
          item.type === ITEM_TYPES.GOLDEN ? GAME_CONFIG.goldenPoints : GAME_CONFIG.classicPoints;
        const points = basePts * mult;
        state.score += points;
        state.booksCaught += 1;
        if (item.type === ITEM_TYPES.GOLDEN) {
          state.goldenCaught += 1;
          state.hitstop = 0.032;
          state.shakeTrauma = 0.25;
        }
        state.player.catchFlash = 0.18;
        state.player.squashX = 1.18;
        state.player.squashY = 0.84;
        if (item.book) {
          state.lastCaughtBook = item.book;
          if (!state.caughtBookIds.includes(item.book.id)) {
            state.caughtBookIds.push(item.book.id);
          }
        }
        events.push({
          type: item.type === ITEM_TYPES.GOLDEN ? 'catch-golden' : 'catch-classic',
          x: item.x,
          y: item.y,
          points,
          multiplier: mult,
          streak: state.streak,
          book: item.book,
        });
      }
      continue;
    }

    // Remove items that pass the floor
    if (item.y > GAME_CONFIG.floorY + 34) {
      if (item.type !== ITEM_TYPES.CHAI) {
        state.streak = 0;
      }
      continue;
    }

    remaining.push(item);
  }
  state.items = remaining;

  if (state.timeLeft <= 0) {
    finishRound(state, 'time', events);
  }

  return events;
}

function finishRound(state, reason, events) {
  state.phase = 'gameover';
  state.endReason = reason;
  if (state.score > state.bestScore) {
    state.bestScore = state.score;
    state.isNewBest = true;
  }
  events.push({
    type: 'round-end',
    reason,
    score: state.score,
    bestScore: state.bestScore,
    isNewBest: state.isNewBest,
  });
}

/**
 * Picks a rewarding Reader's Paradise book from the round to recommend on the summary card.
 */
export function pickPrizeBook(state, catalog = []) {
  if (state.lastCaughtBook) return state.lastCaughtBook;
  if (state.caughtBookIds.length > 0 && catalog.length > 0) {
    const found = catalog.find((b) => b.id === state.caughtBookIds[state.caughtBookIds.length - 1]);
    if (found) return found;
  }
  return catalog[0] || null;
}
