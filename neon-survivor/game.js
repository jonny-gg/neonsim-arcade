import {
  createRng,
  clamp,
  lerp,
  easeOutCubic,
  easeOutBack,
  normalizeAngle,
  hexToRgba,
  getLayoutMetrics,
  drawRoundedRect,
  drawNeonBackground,
  drawTopHud,
  drawBottomBadge,
  drawCenterBanner,
} from '../shared/engine.js';
import { createWebSynth } from '../shared/synth.js';

const GAME_ID = 'neon-survivor';
const STORAGE_KEY = 'neonsim_survivor_save_v1';

const COLORS = {
  cyan: '#00f5ff',
  magenta: '#ff2bd6',
  amber: '#ffb800',
  emerald: '#10f9a0',
  crimson: '#ff3366',
  gold: '#ffe97d',
  violet: '#8b5cf6',
  sky: '#38bdf8',
  white: '#ffffff',
};

// A-minor synthwave chord progression (Am -> F -> C -> G)
const SYNTHWAVE_CHORDS = [
  { name: 'Am', bass: 45, arp: [69, 72, 76, 81, 76, 72] },
  { name: 'F', bass: 41, arp: [65, 69, 72, 77, 72, 69] },
  { name: 'C', bass: 48, arp: [67, 72, 76, 79, 76, 72] },
  { name: 'G', bass: 43, arp: [67, 71, 74, 79, 74, 71] },
];

const RANKS = [
  { name: 'ROOKIE', minScore: 0, color: '#94a3b8' },
  { name: 'HUNTER', minScore: 2500, color: '#00f5ff' },
  { name: 'ACE', minScore: 10000, color: '#10f9a0' },
  { name: 'VANGUARD', minScore: 30000, color: '#ff2bd6' },
  { name: 'CYBER LEGEND', minScore: 80000, color: '#ffe97d' },
];

const META_UPGRADE_DEFS = [
  {
    id: 'powerCore',
    name: 'Power Core',
    icon: '⚡',
    maxLevel: 5,
    costs: [400, 900, 1800, 3200, 5500],
    desc: (lv) => `+${(lv + 1) * 12}% starting weapon damage`,
    maxDesc: '+60% starting weapon damage (MAX)',
  },
  {
    id: 'startingBlade',
    name: 'Starting Blade',
    icon: '✦',
    maxLevel: 3,
    costs: [600, 1600, 3500],
    desc: (lv) => `Start each run with ${lv + 1} orbiting neon blade${lv > 0 ? 's' : ''}`,
    maxDesc: 'Start with 3 orbiting neon blades (MAX)',
  },
  {
    id: 'armorPlating',
    name: 'Armor Plating',
    icon: '🛡',
    maxLevel: 5,
    costs: [350, 800, 1600, 2800, 4800],
    desc: (lv) => `+${(lv + 1) * 25} starting Max HP`,
    maxDesc: '+125 starting Max HP (MAX)',
  },
  {
    id: 'scoreGreed',
    name: 'Score Greed',
    icon: '💎',
    maxLevel: 5,
    costs: [500, 1100, 2200, 3800, 6200],
    desc: (lv) => `+${(lv + 1) * 20}% run & career score multiplier`,
    maxDesc: '+100% score multiplier (MAX)',
  },
];

const RUN_UPGRADES = [
  {
    id: 'spread',
    name: 'Spread Cannon',
    shortName: 'SPREAD',
    icon: '☄',
    color: COLORS.cyan,
    maxLevel: 6,
    desc: '+1 extra plasma bolt per shot in a wider fan',
  },
  {
    id: 'blades',
    name: 'Orbit Blades',
    shortName: 'BLADES',
    icon: '✦',
    color: COLORS.magenta,
    maxLevel: 6,
    desc: 'Spawns spinning neon plasma blades slicing enemies on contact',
  },
  {
    id: 'lightning',
    name: 'Chain Lightning',
    shortName: 'LIGHTNING',
    icon: '⚡',
    color: COLORS.sky,
    maxLevel: 5,
    desc: 'Shots arc electric lightning bolts across nearby monsters',
  },
  {
    id: 'rapid',
    name: 'Rapid Overclock',
    shortName: 'OVERCLOCK',
    icon: '🔥',
    color: COLORS.amber,
    maxLevel: 6,
    desc: '+22% fire rate, faster plasma bolts & +12% weapon damage',
  },
  {
    id: 'nova',
    name: 'Plasma Nova',
    shortName: 'NOVA',
    icon: '◎',
    color: COLORS.violet,
    maxLevel: 5,
    desc: 'Periodic 360° shockwave ring blasting enemies & clearing bullets',
  },
  {
    id: 'thrusters',
    name: 'Turbo Thrusters',
    shortName: 'THRUST',
    icon: '»',
    color: COLORS.emerald,
    maxLevel: 5,
    desc: '+16% move speed & -20% Neon Dash cooldown + bigger dash blast',
  },
  {
    id: 'vitality',
    name: 'Vitality Core',
    shortName: 'VITALITY',
    icon: '✚',
    color: '#4ade80',
    maxLevel: 5,
    desc: '+30 Max HP, instant +40 HP heal & passive core regeneration',
  },
  {
    id: 'magnet',
    name: 'Score Magnet',
    shortName: 'MAGNET',
    icon: '◈',
    color: COLORS.gold,
    maxLevel: 5,
    desc: '+50% pickup magnet radius & +25% score multiplier + bonus gems',
  },
];

const DEFAULT_CONFIG = {
  gameId: GAME_ID,
  seed: 202603,
  durationSec: 48,
  title: 'Can This Neon Ship Survive The Boss Swarm?',
  subtitle: 'Slay waves • Evolve overdrive weapons • Defeat the Neon Core Boss',
  params: {
    bossIntervalSec: 15.5,
    firstBossSec: 13.0,
  },
};

function createDefaultSave() {
  return {
    totalScore: 0,
    spendablePoints: 0,
    bestScore: 0,
    bestLevel: 1,
    totalKills: 0,
    runsPlayed: 0,
    metaUpgrades: {
      powerCore: 0,
      startingBlade: 0,
      armorPlating: 0,
      scoreGreed: 0,
    },
  };
}

function loadSaveData() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSave();
    const parsed = JSON.parse(raw);
    const base = createDefaultSave();
    return {
      totalScore: Math.max(0, Math.floor(Number(parsed.totalScore) || 0)),
      spendablePoints: Math.max(0, Math.floor(Number(parsed.spendablePoints) || 0)),
      bestScore: Math.max(0, Math.floor(Number(parsed.bestScore) || 0)),
      bestLevel: Math.max(1, Math.floor(Number(parsed.bestLevel) || 1)),
      totalKills: Math.max(0, Math.floor(Number(parsed.totalKills) || 0)),
      runsPlayed: Math.max(0, Math.floor(Number(parsed.runsPlayed) || 0)),
      metaUpgrades: {
        powerCore: clamp(Math.floor(Number(parsed.metaUpgrades?.powerCore) || 0), 0, 5),
        startingBlade: clamp(Math.floor(Number(parsed.metaUpgrades?.startingBlade) || 0), 0, 3),
        armorPlating: clamp(Math.floor(Number(parsed.metaUpgrades?.armorPlating) || 0), 0, 5),
        scoreGreed: clamp(Math.floor(Number(parsed.metaUpgrades?.scoreGreed) || 0), 0, 5),
      },
    };
  } catch {
    return createDefaultSave();
  }
}

function persistSaveData(save) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage errors in sandboxed iframes / private browsing
  }
}

function computeRankInfo(totalScore) {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i += 1) {
    if (totalScore >= RANKS[i].minScore) idx = i;
  }
  const current = RANKS[idx];
  const next = RANKS[idx + 1] || null;
  const progress = next
    ? clamp((totalScore - current.minScore) / Math.max(1, next.minScore - current.minScore), 0, 1)
    : 1;
  return { current, next, progress };
}

function parseQueryParams() {
  const params = new URLSearchParams(window.location.search);
  const overrides = {};
  if (params.has('seed')) {
    const parsed = Number(params.get('seed'));
    if (Number.isFinite(parsed)) overrides.seed = Math.floor(parsed);
  }
  if (params.has('duration')) {
    const parsed = Number(params.get('duration'));
    if (Number.isFinite(parsed) && parsed > 0) overrides.durationSec = parsed;
  }
  if (params.has('title')) overrides.title = params.get('title');
  if (params.has('subtitle')) overrides.subtitle = params.get('subtitle');
  if (params.has('width')) {
    const parsed = Number(params.get('width'));
    if (Number.isFinite(parsed) && parsed >= 200) overrides.width = Math.floor(parsed);
  }
  if (params.has('height')) {
    const parsed = Number(params.get('height'));
    if (Number.isFinite(parsed) && parsed >= 200) overrides.height = Math.floor(parsed);
  }
  return {
    isCapture: params.get('capture') === '1',
    overrides,
  };
}

function distToSegmentSq(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

/**
 * Core deterministic Neon Survivor simulation instance.
 * Runs identically in headless ?capture=1 mode (AI bot) and live browser interactive mode (Human or AI Bot).
 */
export function createSurvivorSimulation(config, rng, emitNote, callbacks = {}) {
  let width = config.width;
  let height = config.height;
  const durationSec = config.durationSec || 48;
  const isCapture = Boolean(config.isCapture);
  const meta = isCapture
    ? { powerCore: 0, startingBlade: 0, armorPlating: 0, scoreGreed: 0 }
    : {
        powerCore: config.metaUpgrades?.powerCore || 0,
        startingBlade: config.metaUpgrades?.startingBlade || 0,
        armorPlating: config.metaUpgrades?.armorPlating || 0,
        scoreGreed: config.metaUpgrades?.scoreGreed || 0,
      };
  const params = { ...DEFAULT_CONFIG.params, ...(config.params || {}) };

  let layout = getLayoutMetrics(width, height, isCapture);
  let scale = layout.scale;
  let arena = computeArena(width, height, isCapture, layout);

  function computeArena(w, h, captureMode, lay) {
    const sc = lay.scale;
    const portrait = h > w;
    if (captureMode) {
      const topPad = portrait
        ? lay.topY + lay.headerHeight + Math.round(64 * sc)
        : lay.topY + lay.headerHeight + Math.round(14 * sc);
      const bottomPad = portrait ? Math.round(176 * sc) : Math.round(98 * sc);
      const sidePad = Math.round((portrait ? 20 : 28) * sc);
      return {
        x: sidePad,
        y: topPad,
        width: Math.max(200, w - sidePad * 2),
        height: Math.max(200, h - topPad - bottomPad),
      };
    }
    const pad = Math.round(14 * sc);
    return {
      x: pad,
      y: pad,
      width: Math.max(240, w - pad * 2),
      height: Math.max(220, h - pad * 2),
    };
  }

  // Upgrade state
  const upgradeLevels = {};
  for (const u of RUN_UPGRADES) upgradeLevels[u.id] = 0;
  const upgradesPicked = [];

  // Player state
  const baseMaxHp = 100 + meta.armorPlating * 25;
  const player = {
    x: arena.x + arena.width * 0.5,
    y: arena.y + arena.height * 0.5,
    vx: 0,
    vy: 0,
    aimAngle: 0,
    aimX: arena.x + arena.width * 0.5 + 120 * scale,
    aimY: arena.y + arena.height * 0.5,
    radius: 15 * scale,
    hp: baseMaxHp,
    maxHp: baseMaxHp,
    fireCooldown: 0,
    dashCooldown: 0,
    dashMaxCooldown: 2.35,
    dashActiveSec: 0,
    dashDirX: 1,
    dashDirY: 0,
    invulnSec: 0.6,
    hitFlash: 0,
    muzzleFlash: 0,
    bladeAngle: 0,
    novaTimer: 0,
    overdriveCooldown: 0,
    alive: true,
  };

  // Run stats
  let elapsedSec = 0;
  let score = 0;
  let level = 1;
  let xp = 0;
  let xpToNext = 42;
  let kills = 0;
  let bossesDefeated = 0;
  let bossesSpawned = 0;
  let wave = 1;
  let comboKills = 0;
  let comboMult = 1;
  let maxCombo = 1;
  let comboTimer = 0;
  let totalShotsHit = 0;

  // Controls
  let botEnabled = isCapture || Boolean(config.startWithBot);
  let autoFire = Boolean(config.autoFire);
  const input = {
    moveX: 0,
    moveY: 0,
    aimX: player.aimX,
    aimY: player.aimY,
    firing: false,
    dashQueued: false,
  };

  // Pending interactive level-up choices
  let pendingLevelUpChoices = null;

  // Entity pools
  let nextEnemyId = 1;
  const enemies = [];
  const bullets = [];
  const enemyBullets = [];
  const pickups = [];
  const particles = [];
  const shockwaves = [];
  const popups = [];
  const lightnings = [];
  const ghosts = [];
  const thrusterTrail = [];

  const MAX_PARTICLES = 260;
  const MAX_POPUPS = 48;
  const MAX_PICKUPS = 92;

  // Spawners & timers
  let spawnAccum = 0.7;
  let nextBossAtSec = params.firstBossSec ?? 13.0;
  let bossDefeatCooldown = 0;

  // Juice & audio rate limiters
  let shakeMag = 0;
  let bgPulse = 0;
  let levelUpBanner = null;
  let bossAlertBanner = null;
  let closingBanner = null;
  let melodyStep = 0;
  let lastShotNoteSec = -1;
  let lastKillNoteSec = -1;
  let lastPickupNoteSec = -1;
  let lastDamageNoteSec = -1;
  let lastLightningNoteSec = -1;
  let botSteerX = 0;
  let botSteerY = 0;

  function getActiveChord(t) {
    const idx = Math.floor(Math.max(0, t) / 4.0) % SYNTHWAVE_CHORDS.length;
    return SYNTHWAVE_CHORDS[idx];
  }

  function getDamageMultiplier() {
    return (1 + meta.powerCore * 0.12) * (1 + upgradeLevels.rapid * 0.12) * (1 + Math.max(0, upgradeLevels.spread - 4) * 0.12);
  }

  function getScoreMultiplier() {
    return (1 + meta.scoreGreed * 0.2) * (1 + upgradeLevels.magnet * 0.25);
  }

  function getMoveSpeed() {
    return 295 * scale * (1 + upgradeLevels.thrusters * 0.16);
  }

  function getDashMaxCooldown() {
    return Math.max(0.75, 2.35 * Math.pow(0.8, upgradeLevels.thrusters));
  }

  function getFireInterval() {
    return Math.max(0.078, 0.255 / Math.pow(1.22, upgradeLevels.rapid));
  }

  function getMagnetRadius() {
    return (118 + upgradeLevels.magnet * 60) * scale;
  }

  function getBladeCount() {
    const fromRun = upgradeLevels.blades > 0 ? upgradeLevels.blades + 1 : 0;
    return Math.min(8, meta.startingBlade + fromRun);
  }

  function getActiveBoss() {
    for (let i = 0; i < enemies.length; i += 1) {
      if (enemies[i].type === 'boss') return enemies[i];
    }
    return null;
  }

  // ==================== MUSICAL NOTE EMITTERS ====================
  function emitShotMusic(t) {
    if (t - lastShotNoteSec < 0.19) return;
    lastShotNoteSec = t;
    const chord = getActiveChord(t);
    const midi = chord.arp[melodyStep % chord.arp.length] - 12;
    emitNote({
      timeSec: t,
      midi,
      durationSec: 0.11,
      velocity: 0.34,
      instrument: 'pluck',
    });
  }

  function emitKillMusic(t, heavy = false) {
    if (t - lastKillNoteSec < 0.095) return;
    lastKillNoteSec = t;
    const chord = getActiveChord(t);
    const midi = chord.arp[melodyStep % chord.arp.length] + (comboMult >= 6 && melodyStep % 4 === 3 ? 12 : 0);
    emitNote({
      timeSec: t,
      midi,
      durationSec: heavy ? 0.26 : 0.18,
      velocity: heavy ? 0.78 : clamp(0.56 + comboMult * 0.025, 0.56, 0.8),
      instrument: heavy ? 'bell' : 'pluck',
    });
    if (melodyStep % 4 === 0 || heavy) {
      emitNote({
        timeSec: t,
        midi: chord.bass,
        durationSec: 0.34,
        velocity: heavy ? 0.78 : 0.6,
        instrument: 'bass',
      });
    }
    if (heavy) {
      emitNote({
        timeSec: t,
        midi: 54,
        durationSec: 0.15,
        velocity: 0.76,
        instrument: 'hit',
      });
    }
    melodyStep += 1;
  }

  function emitPickupMusic(t, isGold = false) {
    if (t - lastPickupNoteSec < 0.13) return;
    lastPickupNoteSec = t;
    const chord = getActiveChord(t);
    const midi = chord.arp[(melodyStep + (isGold ? 2 : 0)) % chord.arp.length] + 12;
    emitNote({
      timeSec: t,
      midi,
      durationSec: isGold ? 0.22 : 0.14,
      velocity: isGold ? 0.58 : 0.4,
      instrument: 'bell',
    });
  }

  function emitLightningMusic(t) {
    if (t - lastLightningNoteSec < 0.24) return;
    lastLightningNoteSec = t;
    const chord = getActiveChord(t);
    emitNote({
      timeSec: t,
      midi: chord.arp[3] + 12,
      durationSec: 0.15,
      velocity: 0.48,
      instrument: 'bell',
    });
  }

  function emitDashMusic(t) {
    const chord = getActiveChord(t);
    emitNote({ timeSec: t, midi: 60, durationSec: 0.14, velocity: 0.76, instrument: 'hit' });
    emitNote({ timeSec: t + 0.02, midi: chord.arp[3], durationSec: 0.22, velocity: 0.62, instrument: 'pluck' });
  }

  function emitNovaMusic(t) {
    const chord = getActiveChord(t);
    emitNote({ timeSec: t, midi: chord.bass, durationSec: 0.44, velocity: 0.86, instrument: 'bass' });
    emitNote({ timeSec: t, midi: 50, durationSec: 0.18, velocity: 0.82, instrument: 'hit' });
  }

  function emitLevelUpFanfare(t) {
    const chord = getActiveChord(t);
    emitNote({ timeSec: t, midi: chord.bass, durationSec: 0.52, velocity: 0.86, instrument: 'bass' });
    const notes = [chord.arp[0], chord.arp[1], chord.arp[2], chord.arp[3], chord.arp[0] + 12];
    notes.forEach((midi, i) => {
      emitNote({
        timeSec: t + i * 0.055,
        midi,
        durationSec: 0.42,
        velocity: 0.82,
        instrument: 'bell',
      });
    });
  }

  function emitBossSpawnMusic(t) {
    const chord = getActiveChord(t);
    emitNote({ timeSec: t, midi: chord.bass - 12, durationSec: 0.65, velocity: 0.92, instrument: 'bass' });
    emitNote({ timeSec: t, midi: 48, durationSec: 0.18, velocity: 0.85, instrument: 'hit' });
    emitNote({ timeSec: t + 0.16, midi: 45, durationSec: 0.2, velocity: 0.88, instrument: 'hit' });
  }

  function emitBossDefeatFanfare(t) {
    const chord = getActiveChord(t);
    emitNote({ timeSec: t, midi: chord.bass, durationSec: 0.7, velocity: 0.94, instrument: 'bass' });
    emitNote({ timeSec: t, midi: 56, durationSec: 0.22, velocity: 0.92, instrument: 'hit' });
    const fanfare = [69, 72, 76, 81, 84, 88];
    fanfare.forEach((midi, i) => {
      emitNote({
        timeSec: t + 0.04 + i * 0.06,
        midi,
        durationSec: 0.65,
        velocity: 0.9,
        instrument: 'bell',
      });
    });
  }

  function emitDamageMusic(t) {
    if (t - lastDamageNoteSec < 0.25) return;
    lastDamageNoteSec = t;
    emitNote({ timeSec: t, midi: 40, durationSec: 0.17, velocity: 0.78, instrument: 'hit' });
  }

  // ==================== VISUAL JUICE HELPERS ====================
  function spawnParticles(x, y, color, count, speedMin, speedMax, lifeMin = 0.25, lifeMax = 0.65, sizeMul = 1) {
    const budget = Math.max(0, MAX_PARTICLES - particles.length);
    const n = Math.min(count, budget);
    for (let i = 0; i < n; i += 1) {
      const ang = rng.range(0, Math.PI * 2);
      const spd = rng.range(speedMin, speedMax) * scale;
      const life = rng.range(lifeMin, lifeMax);
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: rng.range(2.2, 5.2) * scale * sizeMul,
        color,
        life,
        maxLife: life,
      });
    }
  }

  function spawnShockwave(x, y, startR, maxR, color, lineWidth = 4, life = 0.45) {
    shockwaves.push({
      x,
      y,
      radius: startR,
      maxRadius: maxR,
      color,
      lineWidth: lineWidth * scale,
      age: 0,
      life,
    });
  }

  function spawnPopup(x, y, text, color, big = false) {
    if (popups.length >= MAX_POPUPS) {
      popups.shift();
    }
    popups.push({
      x: x + rng.range(-18, 18) * scale,
      y: y + rng.range(-10, 6) * scale,
      vy: (big ? -68 : -52) * scale,
      text,
      color,
      big,
      age: 0,
      life: big ? 1.05 : 0.72,
    });
  }

  function spawnGhost(x, y, angle, color, r = player.radius) {
    if (ghosts.length > 36) ghosts.shift();
    ghosts.push({
      x,
      y,
      angle,
      color,
      radius: r,
      age: 0,
      life: 0.28,
    });
  }

  function addScore(basePoints, popupX = null, popupY = null, showPopup = false) {
    const gained = Math.max(1, Math.round(basePoints * comboMult * getScoreMultiplier()));
    score += gained;
    if (showPopup && popupX !== null && popupY !== null) {
      spawnPopup(popupX, popupY - 12 * scale, `+${gained}`, COLORS.gold, gained >= 400);
    }
    return gained;
  }

  // ==================== UPGRADES & LEVELING ====================
  function drawRandomUpgradeChoices() {
    const available = RUN_UPGRADES.filter((u) => upgradeLevels[u.id] < u.maxLevel);
    const pool = available.length >= 3 ? [...available] : [...RUN_UPGRADES];
    const picked = [];
    while (picked.length < 3 && pool.length > 0) {
      const idx = rng.int(0, pool.length - 1);
      picked.push(pool.splice(idx, 1)[0]);
    }
    return picked;
  }

  function applyUpgrade(upgradeId, eventTime = elapsedSec) {
    const def = RUN_UPGRADES.find((u) => u.id === upgradeId);
    if (!def) return null;

    upgradeLevels[upgradeId] = (upgradeLevels[upgradeId] || 0) + 1;
    const newLv = upgradeLevels[upgradeId];
    upgradesPicked.push(def.name);

    if (upgradeId === 'vitality') {
      player.maxHp += 30;
      player.hp = Math.min(player.maxHp, player.hp + 40);
      spawnPopup(player.x, player.y - 26 * scale, '+40 HP!', '#4ade80', true);
    } else if (upgradeId === 'thrusters') {
      player.dashMaxCooldown = getDashMaxCooldown();
      player.dashCooldown = Math.min(player.dashCooldown, player.dashMaxCooldown * 0.5);
    } else if (upgradeId === 'nova') {
      // Trigger an immediate celebratory Plasma Nova on unlock/upgrade!
      triggerPlasmaNova(eventTime);
    }

    pendingLevelUpChoices = null;
    player.invulnSec = Math.max(player.invulnSec, 0.75);

    // Floating upgrade announcement banner
    levelUpBanner = {
      text: `LEVEL ${level}! +${def.name.toUpperCase()}`,
      subtext: `LV ${newLv} • ${def.desc}`,
      color: def.color,
      age: 0,
      life: 2.35,
    };

    spawnShockwave(player.x, player.y, player.radius, 180 * scale, def.color, 5, 0.55);
    spawnParticles(player.x, player.y, def.color, 26, 95, 310, 0.3, 0.75);
    bgPulse = Math.max(bgPulse, 0.75);

    if (typeof callbacks.onUpgradeApplied === 'function') {
      callbacks.onUpgradeApplied(def, newLv);
    }
    return def;
  }

  function chooseBotUpgrade(choices) {
    const hpRatio = player.hp / Math.max(1, player.maxHp);
    let best = choices[0];
    let bestWeight = -Infinity;

    for (const c of choices) {
      const curLv = upgradeLevels[c.id] || 0;
      let w = 10 + rng.range(0, 2.5);

      if (c.id === 'vitality' && hpRatio < 0.48) {
        w += 38;
      } else if (c.id === 'spread') {
        w += curLv === 0 ? 34 : curLv < 3 ? 22 : 12;
      } else if (c.id === 'blades') {
        w += curLv === 0 ? 32 : curLv < 3 ? 20 : 11;
      } else if (c.id === 'lightning') {
        w += curLv === 0 ? 30 : curLv < 3 ? 19 : 10;
      } else if (c.id === 'nova') {
        w += curLv === 0 ? 27 : curLv < 2 ? 17 : 9;
      } else if (c.id === 'rapid') {
        w += curLv < 3 ? 21 : 12;
      } else if (c.id === 'magnet') {
        w += curLv === 0 ? 15 : 9;
      } else if (c.id === 'thrusters') {
        w += curLv === 0 ? 14 : 8;
      }

      if (w > bestWeight) {
        bestWeight = w;
        best = c;
      }
    }
    return best;
  }

  function triggerLevelUp(eventTime) {
    level += 1;
    xpToNext = Math.round(42 + (level - 1) * 28 + (level - 1) * (level - 1) * 7.5);
    shakeMag = Math.max(shakeMag, 8 * scale);
    bgPulse = 1.0;

    // Push nearby enemies back & clear close enemy bullets for fair level-up breathing room
    const pushR = 175 * scale;
    for (const e of enemies) {
      const dx = e.x - player.x;
      const dy = e.y - player.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < pushR) {
        const force = (e.type === 'boss' ? 85 : 270) * scale * (1 - d / pushR);
        e.kbX += (dx / d) * force;
        e.kbY += (dy / d) * force;
      }
    }
    for (let i = enemyBullets.length - 1; i >= 0; i -= 1) {
      const eb = enemyBullets[i];
      if (Math.hypot(eb.x - player.x, eb.y - player.y) < pushR) {
        spawnParticles(eb.x, eb.y, COLORS.cyan, 4, 40, 110, 0.15, 0.35);
        enemyBullets.splice(i, 1);
      }
    }

    spawnShockwave(player.x, player.y, player.radius, pushR, COLORS.gold, 5.5, 0.55);
    emitLevelUpFanfare(eventTime);

    const choices = drawRandomUpgradeChoices();
    if (isCapture || botEnabled) {
      const autoPick = chooseBotUpgrade(choices);
      applyUpgrade(autoPick.id, eventTime);
    } else {
      pendingLevelUpChoices = choices;
      if (typeof callbacks.onLevelUpModal === 'function') {
        callbacks.onLevelUpModal(level, choices, upgradeLevels);
      }
    }
  }

  // ==================== ENEMY SPAWNING ====================
  function pickPerimeterPoint(margin = 24) {
    const side = rng.int(0, 3);
    const pad = margin * scale;
    if (side === 0) return { x: rng.range(arena.x + pad, arena.x + arena.width - pad), y: arena.y - pad * 0.3 };
    if (side === 1) return { x: arena.x + arena.width + pad * 0.3, y: rng.range(arena.y + pad, arena.y + arena.height - pad) };
    if (side === 2) return { x: rng.range(arena.x + pad, arena.x + arena.width - pad), y: arena.y + arena.height + pad * 0.3 };
    return { x: arena.x - pad * 0.3, y: rng.range(arena.y + pad, arena.y + arena.height - pad) };
  }

  function spawnEnemy(type, pos = null, options = {}) {
    const pt = pos || pickPerimeterPoint();
    const waveHpScale = 1 + (wave - 1) * 0.16;
    const isElite = Boolean(options.elite);
    const eliteHpMul = isElite ? 1.85 : 1;

    let radius = 12 * scale;
    let hp = 26 * waveHpScale * eliteHpMul;
    let speed = 128 * scale;
    let contactDmg = 10;
    let xpValue = 11;
    let scoreValue = 45;
    let color = COLORS.cyan;
    let kbResist = 1;

    if (type === 'mini') {
      radius = 8.5 * scale;
      hp = 14 * waveHpScale;
      speed = 158 * scale;
      contactDmg = 7;
      xpValue = 6;
      scoreValue = 28;
      color = '#ff77e9';
      kbResist = 1.2;
    } else if (type === 'splitter') {
      radius = 16 * scale;
      hp = 54 * waveHpScale * eliteHpMul;
      speed = 92 * scale;
      contactDmg = 14;
      xpValue = 16;
      scoreValue = 90;
      color = COLORS.magenta;
      kbResist = 0.85;
    } else if (type === 'viper') {
      radius = 14 * scale;
      hp = 42 * waveHpScale * eliteHpMul;
      speed = 112 * scale;
      contactDmg = 15;
      xpValue = 18;
      scoreValue = 115;
      color = COLORS.amber;
      kbResist = 0.9;
    } else if (type === 'tank') {
      radius = 22.5 * scale;
      hp = 155 * waveHpScale * eliteHpMul;
      speed = 62 * scale;
      contactDmg = 20;
      xpValue = 42;
      scoreValue = 260;
      color = COLORS.emerald;
      kbResist = 0.32;
    } else if (type === 'boss') {
      bossesSpawned += 1;
      radius = 39 * scale;
      hp = 450 + (bossesSpawned - 1) * 320;
      speed = 68 * scale;
      contactDmg = 24;
      xpValue = 135;
      scoreValue = 1200 + (bossesSpawned - 1) * 500;
      color = COLORS.crimson;
      kbResist = 0.12;
    }

    if (isElite && type !== 'boss') {
      radius *= 1.18;
      xpValue = Math.round(xpValue * 1.9);
      scoreValue = Math.round(scoreValue * 2.1);
    }

    const enemy = {
      id: nextEnemyId++,
      type,
      elite: isElite,
      bossRank: type === 'boss' ? bossesSpawned : 0,
      name: type === 'boss' ? `NEON OVERLORD MK-${bossesSpawned}` : type.toUpperCase(),
      x: pt.x,
      y: pt.y,
      vx: options.vx || 0,
      vy: options.vy || 0,
      kbX: options.kbX || 0,
      kbY: options.kbY || 0,
      radius,
      hp,
      maxHp: hp,
      speed,
      contactDmg,
      xpValue,
      scoreValue,
      color,
      kbResist,
      angle: rng.range(0, Math.PI * 2),
      hitFlash: 0,
      bladeCooldown: 0,
      state: 'chase',
      stateTimer: type === 'viper' ? rng.range(1.1, 2.0) : type === 'boss' ? 1.8 : 0,
      dashDirX: 0,
      dashDirY: 0,
      bossAttackIdx: 0,
      bossSpin: 0,
    };

    enemies.push(enemy);

    if (type === 'boss') {
      bossAlertBanner = {
        text: `⚠ BOSS DETECTED: ${enemy.name}`,
        color: COLORS.crimson,
        age: 0,
        life: 2.2,
      };
      shakeMag = Math.max(shakeMag, 10 * scale);
      bgPulse = 0.9;
      spawnShockwave(enemy.x, enemy.y, enemy.radius * 0.5, 220 * scale, COLORS.crimson, 6, 0.65);
      emitBossSpawnMusic(elapsedSec);
    }

    return enemy;
  }

  function spawnWaveEnemy() {
    const activeNormal = enemies.filter((e) => e.type !== 'boss').length;
    if (activeNormal >= 44) return;

    const r = rng();
    let type = 'swarmer';
    if (elapsedSec < 5.5) {
      type = r < 0.72 ? 'swarmer' : 'splitter';
    } else if (elapsedSec < 12) {
      if (r < 0.48) type = 'swarmer';
      else if (r < 0.76) type = 'splitter';
      else type = 'viper';
    } else {
      if (r < 0.38) type = 'swarmer';
      else if (r < 0.62) type = 'splitter';
      else if (r < 0.84) type = 'viper';
      else type = 'tank';
    }

    const eliteChance = elapsedSec > 10 ? clamp(0.05 + wave * 0.025, 0.05, 0.18) : 0;
    const isElite = type !== 'swarmer' && rng.chance(eliteChance);
    spawnEnemy(type, null, { elite: isElite });
  }

  // ==================== PICKUPS ====================
  function spawnPickup(x, y, kind, value) {
    if (pickups.length >= MAX_PICKUPS) {
      // Merge into an existing XP gem so no XP is lost
      for (let i = 0; i < pickups.length; i += 1) {
        if (pickups[i].kind === kind && kind !== 'heal') {
          pickups[i].value += value;
          return;
        }
      }
      pickups.shift();
    }
    const ang = rng.range(0, Math.PI * 2);
    const spd = rng.range(38, 125) * scale;
    pickups.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      kind, // 'xp' | 'gold' | 'heal'
      value,
      age: 0,
      magnetized: false,
    });
  }

  // ==================== COMBAT ACTIONS ====================
  function fireWeapons(eventTime) {
    const boltCount = clamp(1 + upgradeLevels.spread, 1, 7);
    const fanSpread = boltCount === 1 ? 0 : Math.min(0.76, (boltCount - 1) * 0.125);
    const boltSpeed = (590 + upgradeLevels.rapid * 55) * scale;
    const baseDmg = 26 * getDamageMultiplier();

    player.muzzleFlash = 1.0;

    for (let i = 0; i < boltCount; i += 1) {
      const frac = boltCount === 1 ? 0.5 : i / (boltCount - 1);
      const offset = (frac - 0.5) * fanSpread;
      const ang = player.aimAngle + offset;
      const spawnDist = player.radius * 1.1;
      const isCrit = rng.chance(0.15 + upgradeLevels.rapid * 0.02);
      const dmg = Math.round(baseDmg * (isCrit ? 1.85 : 1.0) * rng.range(0.94, 1.06));

      bullets.push({
        x: player.x + Math.cos(ang) * spawnDist,
        y: player.y + Math.sin(ang) * spawnDist,
        vx: Math.cos(ang) * boltSpeed,
        vy: Math.sin(ang) * boltSpeed,
        radius: (isCrit ? 6.2 : 4.8) * scale,
        damage: dmg,
        isCrit,
        color: isCrit ? COLORS.gold : upgradeLevels.rapid >= 2 ? '#5efcff' : COLORS.cyan,
        life: 1.45,
        pierce: upgradeLevels.spread >= 4 ? 1 : 0,
        hitIds: new Set(),
      });
    }

    emitShotMusic(eventTime);
  }

  function triggerDash(dirX, dirY, eventTime) {
    if (player.dashCooldown > 0 || !player.alive) return false;

    let nx = dirX;
    let ny = dirY;
    const mag = Math.hypot(nx, ny);
    if (mag < 0.05) {
      nx = Math.cos(player.aimAngle);
      ny = Math.sin(player.aimAngle);
    } else {
      nx /= mag;
      ny /= mag;
    }

    player.dashDirX = nx;
    player.dashDirY = ny;
    player.dashActiveSec = 0.17;
    player.invulnSec = Math.max(player.invulnSec, 0.38);
    player.dashMaxCooldown = getDashMaxCooldown();
    player.dashCooldown = player.dashMaxCooldown;

    const blastR = (118 + upgradeLevels.thrusters * 28) * scale;
    const blastDmg = Math.round((30 + upgradeLevels.thrusters * 14) * getDamageMultiplier());
    spawnShockwave(player.x, player.y, player.radius, blastR, COLORS.cyan, 4.5, 0.36);
    spawnParticles(player.x, player.y, COLORS.cyan, 18, 90, 260, 0.2, 0.5);
    shakeMag = Math.max(shakeMag, 5.5 * scale);

    // Radial knockback + damage + clear enemy bullets
    for (const e of [...enemies]) {
      if (e.hp <= 0) continue;
      const dx = e.x - player.x;
      const dy = e.y - player.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < blastR + e.radius) {
        const push = (290 * e.kbResist) * scale;
        e.kbX += (dx / d) * push;
        e.kbY += (dy / d) * push;
        damageEnemy(e, blastDmg, false, eventTime, COLORS.cyan);
      }
    }
    for (let i = enemyBullets.length - 1; i >= 0; i -= 1) {
      const eb = enemyBullets[i];
      if (Math.hypot(eb.x - player.x, eb.y - player.y) < blastR) {
        spawnParticles(eb.x, eb.y, COLORS.cyan, 4, 40, 120, 0.15, 0.32);
        enemyBullets.splice(i, 1);
      }
    }

    emitDashMusic(eventTime);
    return true;
  }

  function triggerPlasmaNova(eventTime) {
    const lv = Math.max(1, upgradeLevels.nova);
    const novaR = (172 + lv * 34) * scale;
    const novaDmg = Math.round((38 + lv * 22) * getDamageMultiplier());

    spawnShockwave(player.x, player.y, player.radius, novaR, COLORS.magenta, 6, 0.48);
    spawnShockwave(player.x, player.y, player.radius * 1.4, novaR * 0.85, COLORS.cyan, 3.5, 0.38);
    spawnParticles(player.x, player.y, COLORS.magenta, 24, 120, 320, 0.25, 0.6);
    shakeMag = Math.max(shakeMag, 6.5 * scale);
    bgPulse = Math.max(bgPulse, 0.55);

    for (const e of [...enemies]) {
      if (e.hp <= 0) continue;
      const dx = e.x - player.x;
      const dy = e.y - player.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < novaR + e.radius) {
        const push = (250 * e.kbResist) * scale;
        e.kbX += (dx / d) * push;
        e.kbY += (dy / d) * push;
        damageEnemy(e, novaDmg, false, eventTime, COLORS.magenta);
      }
    }

    for (let i = enemyBullets.length - 1; i >= 0; i -= 1) {
      const eb = enemyBullets[i];
      if (Math.hypot(eb.x - player.x, eb.y - player.y) < novaR) {
        spawnParticles(eb.x, eb.y, COLORS.magenta, 4, 50, 140, 0.15, 0.35);
        enemyBullets.splice(i, 1);
      }
    }

    emitNovaMusic(eventTime);
  }

  function triggerChainLightning(sourceEnemy, eventTime) {
    const lv = upgradeLevels.lightning;
    if (lv <= 0) return;
    const maxChains = 2 + lv * 2;
    const range = (190 + lv * 22) * scale;
    const arcDmg = Math.round((19 + lv * 10) * getDamageMultiplier());
    const visited = new Set([sourceEnemy.id]);
    let curr = sourceEnemy;

    for (let step = 0; step < maxChains; step += 1) {
      let closest = null;
      let closestDist = range;
      for (const candidate of enemies) {
        if (visited.has(candidate.id) || candidate.hp <= 0) continue;
        const d = Math.hypot(candidate.x - curr.x, candidate.y - curr.y);
        if (d < closestDist) {
          closestDist = d;
          closest = candidate;
        }
      }
      if (!closest) break;

      visited.add(closest.id);
      // Build deterministic jagged electric bolt polyline
      const segs = 5;
      const pts = [{ x: curr.x, y: curr.y }];
      const dx = closest.x - curr.x;
      const dy = closest.y - curr.y;
      const len = Math.hypot(dx, dy) || 1;
      const perpX = -dy / len;
      const perpY = dx / len;
      for (let s = 1; s < segs; s += 1) {
        const frac = s / segs;
        const jitter = rng.range(-16, 16) * scale;
        pts.push({
          x: curr.x + dx * frac + perpX * jitter,
          y: curr.y + dy * frac + perpY * jitter,
        });
      }
      pts.push({ x: closest.x, y: closest.y });

      if (lightnings.length > 26) lightnings.shift();
      lightnings.push({ pts, age: 0, life: 0.22, color: COLORS.sky });

      damageEnemy(closest, arcDmg, false, eventTime, COLORS.sky, true);
      curr = closest;
    }

    if (visited.size > 1) {
      emitLightningMusic(eventTime);
    }
  }

  function killEnemy(enemy, eventTime) {
    const idx = enemies.indexOf(enemy);
    if (idx === -1) return;
    enemies.splice(idx, 1);

    kills += 1;
    comboKills += 1;
    comboTimer = 3.5;
    comboMult = clamp(1 + Math.floor(comboKills / 3), 1, 10);
    if (comboMult > maxCombo) maxCombo = comboMult;

    const isBoss = enemy.type === 'boss';
    const isHeavy = isBoss || enemy.type === 'tank' || enemy.elite;

    const gainedScore = addScore(enemy.scoreValue, enemy.x, enemy.y, isHeavy || comboMult >= 4);

    // Splitter Cube splits into 2 fast Mini-Swarms!
    if (enemy.type === 'splitter') {
      for (let s = 0; s < 2; s += 1) {
        const ang = rng.range(0, Math.PI * 2);
        const offset = 12 * scale;
        spawnEnemy(
          'mini',
          {
            x: clamp(enemy.x + Math.cos(ang) * offset, arena.x + 12, arena.x + arena.width - 12),
            y: clamp(enemy.y + Math.sin(ang) * offset, arena.y + 12, arena.y + arena.height - 12),
          },
          {
            kbX: Math.cos(ang) * 165 * scale,
            kbY: Math.sin(ang) * 165 * scale,
          }
        );
      }
    }

    // Visual explosion
    if (isBoss) {
      bossesDefeated += 1;
      bossDefeatCooldown = 4.0;
      shakeMag = Math.max(shakeMag, 16 * scale);
      bgPulse = 1.0;
      spawnShockwave(enemy.x, enemy.y, enemy.radius, 280 * scale, COLORS.gold, 8, 0.72);
      spawnShockwave(enemy.x, enemy.y, enemy.radius * 0.6, 210 * scale, COLORS.crimson, 6, 0.55);
      spawnParticles(enemy.x, enemy.y, COLORS.crimson, 36, 110, 380, 0.4, 1.0, 1.35);
      spawnParticles(enemy.x, enemy.y, COLORS.gold, 32, 95, 340, 0.4, 0.95, 1.25);

      // Clear remaining boss bullets on boss defeat!
      for (const eb of enemyBullets) {
        spawnParticles(eb.x, eb.y, COLORS.gold, 3, 30, 90, 0.15, 0.35);
      }
      enemyBullets.length = 0;

      // Huge XP & Golden Score crystal shower + Repair Core
      for (let i = 0; i < 10; i += 1) spawnPickup(enemy.x, enemy.y, 'xp', Math.round(enemy.xpValue / 8));
      for (let i = 0; i < 7; i += 1) spawnPickup(enemy.x, enemy.y, 'gold', 120);
      spawnPickup(enemy.x, enemy.y, 'heal', 35);

      levelUpBanner = {
        text: `BOSS OBLITERATED! +${gainedScore.toLocaleString()}`,
        subtext: `${enemy.name} DESTROYED • MASSIVE XP JACKPOT!`,
        color: COLORS.gold,
        age: 0,
        life: 2.5,
      };
      emitBossDefeatFanfare(eventTime);
    } else {
      const sparkCount = isHeavy ? 24 : 11;
      spawnParticles(enemy.x, enemy.y, enemy.color, sparkCount, 65, isHeavy ? 280 : 190, 0.22, 0.62);
      if (isHeavy) {
        spawnShockwave(enemy.x, enemy.y, enemy.radius * 0.7, 96 * scale, enemy.color, 3.8, 0.4);
        shakeMag = Math.max(shakeMag, 6 * scale);
      }

      // Drop XP gems & golden score crystals
      if (enemy.type === 'tank' || enemy.elite) {
        for (let i = 0; i < 3; i += 1) spawnPickup(enemy.x, enemy.y, 'xp', Math.round(enemy.xpValue / 3));
        spawnPickup(enemy.x, enemy.y, 'gold', 75);
        spawnPickup(enemy.x, enemy.y, 'gold', 75);
        if (player.hp < player.maxHp * 0.65 && rng.chance(0.45)) {
          spawnPickup(enemy.x, enemy.y, 'heal', 22);
        }
      } else {
        spawnPickup(enemy.x, enemy.y, 'xp', enemy.xpValue);
        if (rng.chance(0.16 + upgradeLevels.magnet * 0.08)) {
          spawnPickup(enemy.x, enemy.y, 'gold', 45);
        }
      }
      emitKillMusic(eventTime, isHeavy);
    }
  }

  function damageEnemy(enemy, amount, isCrit, eventTime, hitColor = COLORS.white, fromChain = false) {
    if (!enemy || enemy.hp <= 0) return;
    enemy.hp -= amount;
    enemy.hitFlash = 1.0;

    // Floating damage numbers (skip tiny noise when overcrowded, always show crits & heavy hits)
    if (isCrit || enemy.type === 'boss' || enemy.type === 'tank' || popups.length < 30) {
      const label = isCrit ? `CRIT! -${amount}` : `-${amount}`;
      spawnPopup(enemy.x, enemy.y - enemy.radius * 0.65, label, isCrit ? COLORS.gold : hitColor, isCrit);
    }

    spawnParticles(enemy.x, enemy.y, hitColor, isCrit ? 8 : 4, 45, 145, 0.14, 0.35, 0.85);

    if (!fromChain && upgradeLevels.lightning > 0) {
      totalShotsHit += 1;
      const chainChance = clamp(0.48 + upgradeLevels.lightning * 0.14, 0.48, 1.0);
      if (isCrit || totalShotsHit % 2 === 0 || rng.chance(chainChance)) {
        triggerChainLightning(enemy, eventTime);
      }
    }

    if (enemy.hp <= 0) {
      killEnemy(enemy, eventTime);
    }
  }

  function damagePlayer(amount, sourceX, sourceY, eventTime) {
    if (!player.alive || player.invulnSec > 0) return;

    player.hp = Math.max(0, player.hp - amount);
    player.hitFlash = 1.0;
    player.invulnSec = 0.62;
    shakeMag = Math.max(shakeMag, 10 * scale);
    bgPulse = Math.max(bgPulse, 0.65);

    // Reset combo on taking damage
    comboKills = 0;
    comboMult = 1;
    comboTimer = 0;

    // Micro knockback away from hit source
    const dx = player.x - sourceX;
    const dy = player.y - sourceY;
    const d = Math.hypot(dx, dy) || 1;
    player.vx += (dx / d) * 180 * scale;
    player.vy += (dy / d) * 180 * scale;

    spawnParticles(player.x, player.y, COLORS.crimson, 16, 80, 240, 0.2, 0.55);
    spawnPopup(player.x, player.y - 22 * scale, `-${amount}`, COLORS.crimson, true);
    emitDamageMusic(eventTime);

    // In headless capture mode or AI demo, activate emergency Overdrive Shield so videos stay thrilling to the climax!
    if ((isCapture || botEnabled) && player.hp <= player.maxHp * 0.2 && player.overdriveCooldown <= 0) {
      player.hp = Math.min(player.maxHp, Math.max(player.hp, Math.round(player.maxHp * 0.42)));
      player.invulnSec = 1.15;
      player.overdriveCooldown = 12.0;
      const clearR = 220 * scale;
      spawnShockwave(player.x, player.y, player.radius, clearR, COLORS.cyan, 6.5, 0.58);
      for (const e of enemies) {
        const edx = e.x - player.x;
        const edy = e.y - player.y;
        const ed = Math.hypot(edx, edy) || 1;
        if (ed < clearR) {
          e.kbX += (edx / ed) * 320 * e.kbResist * scale;
          e.kbY += (edy / ed) * 320 * e.kbResist * scale;
        }
      }
      for (let i = enemyBullets.length - 1; i >= 0; i -= 1) {
        if (Math.hypot(enemyBullets[i].x - player.x, enemyBullets[i].y - player.y) < clearR) {
          enemyBullets.splice(i, 1);
        }
      }
      spawnPopup(player.x, player.y - 36 * scale, 'OVERDRIVE SHIELD!', COLORS.cyan, true);
      emitNovaMusic(eventTime);
      return;
    }

    if (player.hp <= 0) {
      player.alive = false;
      spawnShockwave(player.x, player.y, player.radius, 240 * scale, COLORS.crimson, 7, 0.7);
      spawnParticles(player.x, player.y, COLORS.cyan, 32, 90, 320, 0.35, 0.9);
      spawnParticles(player.x, player.y, COLORS.crimson, 30, 80, 290, 0.35, 0.9);
      if (typeof callbacks.onGameOver === 'function') {
        callbacks.onGameOver(getState());
      }
    }
  }

  // ==================== INTELLIGENT AI SURVIVOR BOT ====================
  function updateBotAI(dt, eventTime) {
    let repX = 0;
    let repY = 0;
    let dangerNear = 0;
    let closeEnemyDist = Infinity;

    // 1. Repulsion from enemies & Viper Dasher telegraph lines
    for (const e of enemies) {
      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      const safeDist = (e.type === 'boss' ? 235 : 170) * scale + e.radius;
      if (d < closeEnemyDist) closeEnemyDist = d - e.radius;

      if (d < safeDist) {
        const w = Math.pow(1 - d / safeDist, 1.8) * (e.type === 'boss' ? 3.8 : e.type === 'tank' ? 2.4 : 2.1);
        repX += (dx / d) * w;
        repY += (dy / d) * w;
        if (d < 115 * scale) dangerNear += 1;
      }

      // Dodge perpendicular to Viper Dasher laser telegraph!
      if (e.type === 'viper' && (e.state === 'telegraph' || e.state === 'lunge')) {
        const endX = e.x + e.dashDirX * 260 * scale;
        const endY = e.y + e.dashDirY * 260 * scale;
        const sq = distToSegmentSq(player.x, player.y, e.x, e.y, endX, endY);
        if (sq < (54 * scale) * (54 * scale)) {
          const cross = e.dashDirX * (player.y - e.y) - e.dashDirY * (player.x - e.x);
          const sign = cross >= 0 ? 1 : -1;
          repX += -e.dashDirY * sign * 3.8;
          repY += e.dashDirX * sign * 3.8;
          dangerNear += 2;
        }
      }
    }

    // 2. Predictive dodging of enemy projectiles
    let imminentBullet = false;
    for (const eb of enemyBullets) {
      const relX = player.x - eb.x;
      const relY = player.y - eb.y;
      const d = Math.hypot(relX, relY) || 1;
      if (d > 210 * scale) continue;

      const bSpd = Math.hypot(eb.vx, eb.vy) || 1;
      const bdx = eb.vx / bSpd;
      const bdy = eb.vy / bSpd;
      const proj = relX * bdx + relY * bdy;
      if (proj > -18 * scale && proj < 185 * scale) {
        const perp = relX * (-bdy) + relY * bdx;
        if (Math.abs(perp) < 46 * scale) {
          const sign = perp >= 0 ? 1 : -1;
          const urgency = clamp(1 - d / (210 * scale), 0.25, 1.0) * 4.6;
          repX += -bdy * sign * urgency;
          repY += bdx * sign * urgency;
          if (d < 52 * scale) imminentBullet = true;
        }
      }
    }

    // 3. Soft boundary walls + gentle orbit around arena center to avoid corners
    const margin = 74 * scale;
    const leftD = player.x - arena.x;
    const rightD = arena.x + arena.width - player.x;
    const topD = player.y - arena.y;
    const bottomD = arena.y + arena.height - player.y;

    if (leftD < margin) repX += Math.pow((margin - leftD) / margin, 1.6) * 3.4;
    if (rightD < margin) repX -= Math.pow((margin - rightD) / margin, 1.6) * 3.4;
    if (topD < margin) repY += Math.pow((margin - topD) / margin, 1.6) * 3.4;
    if (bottomD < margin) repY -= Math.pow((margin - bottomD) / margin, 1.6) * 3.4;

    // 4. Attraction to XP Gems, Golden Crystals & Repair Orbs
    let bestPickup = null;
    let bestPickupScore = -Infinity;
    const needHeal = player.hp < player.maxHp * 0.72;
    for (const pk of pickups) {
      const d = Math.hypot(pk.x - player.x, pk.y - player.y);
      if (d > 380 * scale) continue;
      let val = pk.kind === 'heal' ? (needHeal ? 420 : 40) : pk.kind === 'gold' ? 95 : pk.value * 2.4;
      val /= d + 48 * scale;
      if (val > bestPickupScore) {
        bestPickupScore = val;
        bestPickup = pk;
      }
    }

    let attX = 0;
    let attY = 0;
    if (bestPickup) {
      const dx = bestPickup.x - player.x;
      const dy = bestPickup.y - player.y;
      const d = Math.hypot(dx, dy) || 1;
      const pull = dangerNear >= 2 ? 0.5 : 1.15;
      attX = (dx / d) * pull;
      attY = (dy / d) * pull;
    } else {
      // Smooth dynamic circular cruise around arena center
      const cx = arena.x + arena.width * 0.5;
      const cy = arena.y + arena.height * 0.5;
      const orbitAngle = elapsedSec * 0.65;
      const tx = cx + Math.cos(orbitAngle) * arena.width * 0.22;
      const ty = cy + Math.sin(orbitAngle * 1.15) * arena.height * 0.2;
      const dx = tx - player.x;
      const dy = ty - player.y;
      const d = Math.hypot(dx, dy) || 1;
      attX = (dx / d) * 0.7;
      attY = (dy / d) * 0.7;
    }

    const desiredX = repX + attX;
    const desiredY = repY + attY;
    const desiredMag = Math.hypot(desiredX, desiredY);
    const normX = desiredMag > 0.05 ? desiredX / desiredMag : 0;
    const normY = desiredMag > 0.05 ? desiredY / desiredMag : 0;

    // Smooth steering filter for sleek natural motion
    const blend = clamp(dt * 9.5, 0, 1);
    botSteerX = lerp(botSteerX, normX, blend);
    botSteerY = lerp(botSteerY, normY, blend);

    input.moveX = botSteerX;
    input.moveY = botSteerY;

    // 5. Target selection + velocity lead aiming
    let target = null;
    let bestTargetScore = -Infinity;
    for (const e of enemies) {
      const d = Math.hypot(e.x - player.x, e.y - player.y);
      let priority = 1000 / (d + 45 * scale);
      if (e.type === 'boss') priority *= d < 140 * scale ? 2.4 : 2.1;
      else if (e.type === 'viper' && e.state === 'telegraph') priority *= 1.85;
      else if (e.elite) priority *= 1.35;
      else if (d < 120 * scale) priority *= 1.65;

      if (priority > bestTargetScore) {
        bestTargetScore = priority;
        target = e;
      }
    }

    if (target) {
      const d = Math.hypot(target.x - player.x, target.y - player.y);
      const leadT = clamp(d / (620 * scale), 0, 0.35);
      const aimTx = target.x + target.vx * leadT;
      const aimTy = target.y + target.vy * leadT;
      const targetAngle = Math.atan2(aimTy - player.y, aimTx - player.x);
      const diff = normalizeAngle(targetAngle - player.aimAngle);
      player.aimAngle = normalizeAngle(player.aimAngle + diff * clamp(dt * 15, 0, 1));
      player.aimX = lerp(player.aimX, aimTx, clamp(dt * 16, 0, 1));
      player.aimY = lerp(player.aimY, aimTy, clamp(dt * 16, 0, 1));
      input.firing = true;
    } else {
      input.firing = false;
    }

    // 6. Tactical Neon Dash to escape tight threats or boss bullet bursts
    if (player.dashCooldown <= 0 && (closeEnemyDist < 54 * scale || dangerNear >= 3 || imminentBullet)) {
      triggerDash(repX || normX, repY || normY, eventTime);
    }
  }

  // ==================== MAIN PHYSICS SUBSTEP ====================
  function stepSub(dt, currentT) {
    if (!player.alive) return;

    wave = 1 + Math.floor(currentT / 12.0);

    // AI Bot or Human aim update
    if (botEnabled) {
      updateBotAI(dt, currentT);
    } else {
      player.aimX = input.aimX;
      player.aimY = input.aimY;
      player.aimAngle = Math.atan2(player.aimY - player.y, player.aimX - player.x);
    }

    // Process queued human dash
    if (input.dashQueued) {
      input.dashQueued = false;
      triggerDash(input.moveX, input.moveY, currentT);
    }

    // Timers
    player.fireCooldown = Math.max(0, player.fireCooldown - dt);
    player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    player.invulnSec = Math.max(0, player.invulnSec - dt);
    player.hitFlash = Math.max(0, player.hitFlash - dt * 5.0);
    player.muzzleFlash = Math.max(0, player.muzzleFlash - dt * 9.0);
    player.overdriveCooldown = Math.max(0, player.overdriveCooldown - dt);

    // Passive HP regen from Vitality Core
    if (upgradeLevels.vitality > 0 && player.hp < player.maxHp) {
      player.hp = Math.min(player.maxHp, player.hp + upgradeLevels.vitality * 2.2 * dt);
    }

    // Player movement
    const moveSpd = getMoveSpeed();
    if (player.dashActiveSec > 0) {
      player.dashActiveSec = Math.max(0, player.dashActiveSec - dt);
      const dashSpd = moveSpd * 3.35;
      player.vx = player.dashDirX * dashSpd;
      player.vy = player.dashDirY * dashSpd;
      if (Math.floor((currentT * 60) % 2) === 0) {
        spawnGhost(player.x, player.y, player.aimAngle, COLORS.cyan, player.radius);
      }
    } else {
      let mx = input.moveX;
      let my = input.moveY;
      const mLen = Math.hypot(mx, my);
      if (mLen > 1) {
        mx /= mLen;
        my /= mLen;
      }
      const targetVx = mx * moveSpd;
      const targetVy = my * moveSpd;
      const accel = clamp(dt * 14.5, 0, 1);
      player.vx = lerp(player.vx, targetVx, accel);
      player.vy = lerp(player.vy, targetVy, accel);
    }

    player.x += player.vx * dt;
    player.y += player.vy * dt;

    // Keep player inside arena
    const pad = player.radius + 4 * scale;
    player.x = clamp(player.x, arena.x + pad, arena.x + arena.width - pad);
    player.y = clamp(player.y, arena.y + pad, arena.y + arena.height - pad);

    // Thruster trail when moving
    const curMoveSpd = Math.hypot(player.vx, player.vy);
    if (curMoveSpd > 35 * scale) {
      const moveAng = Math.atan2(player.vy, player.vx);
      thrusterTrail.push({
        x: player.x - Math.cos(moveAng) * player.radius * 0.75,
        y: player.y - Math.sin(moveAng) * player.radius * 0.75,
        color: player.dashActiveSec > 0 ? COLORS.magenta : COLORS.cyan,
        age: 0,
        life: 0.24,
      });
      if (thrusterTrail.length > 26) thrusterTrail.shift();
    }

    // Weapon firing
    const shouldFire = botEnabled ? input.firing : (input.firing || autoFire);
    if (shouldFire && player.fireCooldown <= 0) {
      fireWeapons(currentT);
      player.fireCooldown = getFireInterval();
    }

    // Periodic Plasma Nova upgrade
    if (upgradeLevels.nova > 0) {
      player.novaTimer += dt;
      const interval = Math.max(1.75, 4.5 - upgradeLevels.nova * 0.55);
      if (player.novaTimer >= interval) {
        player.novaTimer = 0;
        triggerPlasmaNova(currentT);
      }
    }

    // Orbit Blades rotation & contact slicing
    const bladeCount = getBladeCount();
    if (bladeCount > 0) {
      const rotSpeed = 3.4 + upgradeLevels.blades * 0.52;
      player.bladeAngle = normalizeAngle(player.bladeAngle + rotSpeed * dt);
      const orbitR = (66 + upgradeLevels.blades * 6) * scale;
      const bladeHitR = 16 * scale;
      const bladeDmg = Math.round((26 + upgradeLevels.blades * 13) * getDamageMultiplier());

      for (let b = 0; b < bladeCount; b += 1) {
        const ang = player.bladeAngle + (b * Math.PI * 2) / bladeCount;
        const bx = player.x + Math.cos(ang) * orbitR;
        const by = player.y + Math.sin(ang) * orbitR;

        // Slice enemies
        for (const e of [...enemies]) {
          if (e.hp <= 0 || e.bladeCooldown > 0) continue;
          const d = Math.hypot(e.x - bx, e.y - by);
          if (d < bladeHitR + e.radius) {
            e.bladeCooldown = 0.24;
            const kdx = (e.x - player.x) / (Math.hypot(e.x - player.x, e.y - player.y) || 1);
            const kdy = (e.y - player.y) / (Math.hypot(e.x - player.x, e.y - player.y) || 1);
            e.kbX += kdx * 115 * e.kbResist * scale;
            e.kbY += kdy * 115 * e.kbResist * scale;
            damageEnemy(e, bladeDmg, false, currentT, COLORS.magenta, true);
          }
        }

        // At Lv 2+ Orbit Blades, blades can slice incoming enemy bullets!
        if (upgradeLevels.blades >= 2) {
          for (let i = enemyBullets.length - 1; i >= 0; i -= 1) {
            const eb = enemyBullets[i];
            if (Math.hypot(eb.x - bx, eb.y - by) < bladeHitR + eb.radius) {
              spawnParticles(eb.x, eb.y, COLORS.magenta, 4, 40, 110, 0.14, 0.3);
              enemyBullets.splice(i, 1);
            }
          }
        }
      }
    }

    // Spawning waves & Bosses
    const spawnRate = clamp(1.35 + elapsedSec * 0.055, 1.35, 3.6);
    spawnAccum += dt * spawnRate;
    while (spawnAccum >= 1) {
      spawnAccum -= 1;
      spawnWaveEnemy();
    }

    bossDefeatCooldown = Math.max(0, bossDefeatCooldown - dt);
    if (!getActiveBoss() && bossDefeatCooldown <= 0 && currentT >= nextBossAtSec) {
      spawnEnemy('boss');
      nextBossAtSec = currentT + (params.bossIntervalSec ?? 15.5);
    }

    // Combo decay
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) {
        comboKills = 0;
        comboMult = 1;
      }
    }

    // Update player projectiles
    for (let i = bullets.length - 1; i >= 0; i -= 1) {
      const b = bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      if (
        b.life <= 0 ||
        b.x < arena.x - 40 ||
        b.x > arena.x + arena.width + 40 ||
        b.y < arena.y - 40 ||
        b.y > arena.y + arena.height + 40
      ) {
        bullets.splice(i, 1);
        continue;
      }

      let removed = false;
      for (const e of [...enemies]) {
        if (e.hp <= 0 || b.hitIds.has(e.id)) continue;
        const d = Math.hypot(e.x - b.x, e.y - b.y);
        if (d <= e.radius + b.radius) {
          b.hitIds.add(e.id);
          const bMag = Math.hypot(b.vx, b.vy) || 1;
          e.kbX += (b.vx / bMag) * 95 * e.kbResist * scale;
          e.kbY += (b.vy / bMag) * 95 * e.kbResist * scale;
          damageEnemy(e, b.damage, b.isCrit, currentT, b.color);

          if (b.pierce > 0) {
            b.pierce -= 1;
          } else {
            bullets.splice(i, 1);
            removed = true;
            break;
          }
        }
      }
      if (removed) continue;
    }

    // Update enemy projectiles
    for (let i = enemyBullets.length - 1; i >= 0; i -= 1) {
      const eb = enemyBullets[i];
      eb.x += eb.vx * dt;
      eb.y += eb.vy * dt;
      eb.life -= dt;

      if (
        eb.life <= 0 ||
        eb.x < arena.x - 36 ||
        eb.x > arena.x + arena.width + 36 ||
        eb.y < arena.y - 36 ||
        eb.y > arena.y + arena.height + 36
      ) {
        enemyBullets.splice(i, 1);
        continue;
      }

      const d = Math.hypot(eb.x - player.x, eb.y - player.y);
      if (d < player.radius * 0.85 + eb.radius) {
        damagePlayer(eb.damage, eb.x, eb.y, currentT);
        enemyBullets.splice(i, 1);
      }
    }

    // Update enemies
    for (let i = enemies.length - 1; i >= 0; i -= 1) {
      const e = enemies[i];
      e.hitFlash = Math.max(0, e.hitFlash - dt * 5.8);
      e.bladeCooldown = Math.max(0, e.bladeCooldown - dt);

      const dx = player.x - e.x;
      const dy = player.y - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      const toPx = dx / dist;
      const toPy = dy / dist;

      if (e.type === 'viper') {
        e.stateTimer -= dt;
        if (e.state === 'chase') {
          e.vx = toPx * e.speed;
          e.vy = toPy * e.speed;
          e.angle = Math.atan2(dy, dx);
          if (e.stateTimer <= 0 && dist < 310 * scale) {
            e.state = 'telegraph';
            e.stateTimer = 0.62;
            e.dashDirX = toPx;
            e.dashDirY = toPy;
            e.vx = 0;
            e.vy = 0;
          }
        } else if (e.state === 'telegraph') {
          e.vx *= Math.pow(0.05, dt);
          e.vy *= Math.pow(0.05, dt);
          e.angle = Math.atan2(e.dashDirY, e.dashDirX);
          if (e.stateTimer <= 0) {
            e.state = 'lunge';
            e.stateTimer = 0.42;
            const lungeSpd = 435 * scale;
            e.vx = e.dashDirX * lungeSpd;
            e.vy = e.dashDirY * lungeSpd;
          }
        } else if (e.state === 'lunge') {
          if (Math.floor((currentT * 45) % 2) === 0) {
            spawnGhost(e.x, e.y, e.angle, COLORS.amber, e.radius * 0.9);
          }
          if (e.stateTimer <= 0) {
            e.state = 'chase';
            e.stateTimer = rng.range(1.6, 2.5);
          }
        }
      } else if (e.type === 'boss') {
        e.bossSpin += dt * 1.45;
        e.angle = Math.atan2(dy, dx);
        e.stateTimer -= dt;

        // Keep boss cleanly inside arena bounds at dramatic mid-range
        const desiredDist = 210 * scale;
        if (dist > desiredDist + 24 * scale) {
          e.vx = lerp(e.vx, toPx * e.speed, clamp(dt * 4, 0, 1));
          e.vy = lerp(e.vy, toPy * e.speed, clamp(dt * 4, 0, 1));
        } else if (dist < desiredDist - 40 * scale) {
          e.vx = lerp(e.vx, -toPx * e.speed * 0.55, clamp(dt * 4, 0, 1));
          e.vy = lerp(e.vy, -toPy * e.speed * 0.55, clamp(dt * 4, 0, 1));
        } else {
          // Orbit player menacingly
          e.vx = lerp(e.vx, -toPy * e.speed * 0.72, clamp(dt * 3, 0, 1));
          e.vy = lerp(e.vy, toPx * e.speed * 0.72, clamp(dt * 3, 0, 1));
        }

        if (e.state === 'chase' && e.stateTimer <= 0) {
          e.state = 'charge';
          e.stateTimer = 0.65;
        } else if (e.state === 'charge' && e.stateTimer <= 0) {
          // Unleash dodgeable neon bullet ring or aimed spiral burst!
          e.bossAttackIdx += 1;
          const isRing = e.bossAttackIdx % 2 === 1;
          const bSpd = (210 + e.bossRank * 16) * scale;
          if (isRing) {
            const count = 10 + Math.min(4, e.bossRank * 2);
            const offset = e.bossSpin;
            for (let k = 0; k < count; k += 1) {
              const a = offset + (k * Math.PI * 2) / count;
              enemyBullets.push({
                x: e.x + Math.cos(a) * e.radius * 0.9,
                y: e.y + Math.sin(a) * e.radius * 0.9,
                vx: Math.cos(a) * bSpd,
                vy: Math.sin(a) * bSpd,
                radius: 6.5 * scale,
                damage: 14,
                color: COLORS.crimson,
                life: 4.0,
              });
            }
          } else {
            const aim = Math.atan2(player.y - e.y, player.x - e.x);
            for (let k = -2; k <= 2; k += 1) {
              const a = aim + k * 0.2;
              enemyBullets.push({
                x: e.x + Math.cos(a) * e.radius * 0.9,
                y: e.y + Math.sin(a) * e.radius * 0.9,
                vx: Math.cos(a) * bSpd * 1.18,
                vy: Math.sin(a) * bSpd * 1.18,
                radius: 6.5 * scale,
                damage: 14,
                color: COLORS.amber,
                life: 3.6,
              });
            }
          }
          spawnShockwave(e.x, e.y, e.radius * 0.8, e.radius * 2.2, COLORS.crimson, 3.5, 0.35);
          e.state = 'chase';
          e.stateTimer = Math.max(1.45, 2.35 - e.bossRank * 0.15);
        }
      } else {
        // Swarmer, Mini, Splitter, Tank
        e.vx = toPx * e.speed;
        e.vy = toPy * e.speed;
        if (e.type === 'splitter' || e.type === 'tank') {
          e.angle += dt * (e.type === 'splitter' ? 2.4 : 0.9);
        } else {
          e.angle = Math.atan2(dy, dx);
        }
      }

      // Soft separation between nearby enemies so silhouettes stay crisp
      for (let j = i - 1; j >= 0; j -= 1) {
        const o = enemies[j];
        const sdx = e.x - o.x;
        const sdy = e.y - o.y;
        const minD = e.radius + o.radius + 4 * scale;
        const sdSq = sdx * sdx + sdy * sdy;
        if (sdSq > 0.01 && sdSq < minD * minD) {
          const sd = Math.sqrt(sdSq);
          const push = ((minD - sd) / minD) * 95 * scale * dt;
          const nx = sdx / sd;
          const ny = sdy / sd;
          e.x += nx * push;
          e.y += ny * push;
          o.x -= nx * push;
          o.y -= ny * push;
        }
      }

      e.x += (e.vx + e.kbX) * dt;
      e.y += (e.vy + e.kbY) * dt;
      e.kbX *= Math.pow(0.015, dt);
      e.kbY *= Math.pow(0.015, dt);

      if (e.type === 'boss') {
        const bPad = e.radius + 14 * scale;
        e.x = clamp(e.x, arena.x + bPad, arena.x + arena.width - bPad);
        e.y = clamp(e.y, arena.y + bPad, arena.y + arena.height - bPad);
      }

      // Player contact damage
      const hitDist = Math.hypot(player.x - e.x, player.y - e.y);
      if (hitDist < player.radius + e.radius * 0.88) {
        damagePlayer(e.contactDmg, e.x, e.y, currentT);
      }
    }

    // Update Pickups (magnetic vacuuming!)
    const magR = getMagnetRadius();
    for (let i = pickups.length - 1; i >= 0; i -= 1) {
      const pk = pickups[i];
      pk.age += dt;
      const dx = player.x - pk.x;
      const dy = player.y - pk.y;
      const d = Math.hypot(dx, dy) || 1;

      if (d < magR || pk.magnetized) {
        pk.magnetized = true;
        const pullSpd = (430 + upgradeLevels.magnet * 55) * scale;
        pk.vx = lerp(pk.vx, (dx / d) * pullSpd, clamp(dt * 12, 0, 1));
        pk.vy = lerp(pk.vy, (dy / d) * pullSpd, clamp(dt * 12, 0, 1));
      } else {
        pk.vx *= Math.pow(0.05, dt);
        pk.vy *= Math.pow(0.05, dt);
      }

      pk.x += pk.vx * dt;
      pk.y += pk.vy * dt;

      if (d < player.radius + 13 * scale) {
        if (pk.kind === 'xp') {
          xp += pk.value;
          addScore(12);
          emitPickupMusic(currentT, false);
          spawnParticles(pk.x, pk.y, COLORS.cyan, 4, 30, 95, 0.14, 0.3, 0.7);
          while (xp >= xpToNext) {
            xp -= xpToNext;
            triggerLevelUp(currentT);
            if (pendingLevelUpChoices) break;
          }
        } else if (pk.kind === 'gold') {
          addScore(pk.value, pk.x, pk.y, true);
          emitPickupMusic(currentT, true);
          spawnParticles(pk.x, pk.y, COLORS.gold, 7, 45, 135, 0.18, 0.4, 0.9);
        } else if (pk.kind === 'heal') {
          const healed = Math.min(pk.value, player.maxHp - player.hp);
          player.hp = Math.min(player.maxHp, player.hp + pk.value);
          spawnPopup(player.x, player.y - 24 * scale, `+${Math.max(pk.value, Math.round(healed))} HP`, COLORS.emerald, true);
          spawnParticles(pk.x, pk.y, COLORS.emerald, 10, 50, 150, 0.2, 0.45);
          emitPickupMusic(currentT, true);
        }
        pickups.splice(i, 1);
      }
    }
  }

  function step(dt) {
    if (pendingLevelUpChoices || !player.alive) {
      // Keep light visual shimmer alive while paused/game over
      return;
    }

    const substeps = Math.max(1, Math.ceil(dt / (1 / 60)));
    const subDt = dt / substeps;
    for (let s = 0; s < substeps; s += 1) {
      stepSub(subDt, elapsedSec + s * subDt);
      if (pendingLevelUpChoices || !player.alive) break;
    }
    elapsedSec += dt;

    // Update particles
    for (let i = particles.length - 1; i >= 0; i -= 1) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.pow(0.14, dt);
      p.vy *= Math.pow(0.14, dt);
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    // Update shockwaves
    for (let i = shockwaves.length - 1; i >= 0; i -= 1) {
      shockwaves[i].age += dt;
      if (shockwaves[i].age >= shockwaves[i].life) shockwaves.splice(i, 1);
    }

    // Update popups
    for (let i = popups.length - 1; i >= 0; i -= 1) {
      popups[i].y += popups[i].vy * dt;
      popups[i].age += dt;
      if (popups[i].age >= popups[i].life) popups.splice(i, 1);
    }

    // Update lightning arcs
    for (let i = lightnings.length - 1; i >= 0; i -= 1) {
      lightnings[i].age += dt;
      if (lightnings[i].age >= lightnings[i].life) lightnings.splice(i, 1);
    }

    // Update afterimage ghosts
    for (let i = ghosts.length - 1; i >= 0; i -= 1) {
      ghosts[i].age += dt;
      if (ghosts[i].age >= ghosts[i].life) ghosts.splice(i, 1);
    }

    // Update thruster trail
    for (let i = thrusterTrail.length - 1; i >= 0; i -= 1) {
      thrusterTrail[i].age += dt;
      if (thrusterTrail[i].age >= thrusterTrail[i].life) thrusterTrail.splice(i, 1);
    }

    // Update banners
    if (levelUpBanner) {
      levelUpBanner.age += dt;
      if (levelUpBanner.age >= levelUpBanner.life) levelUpBanner = null;
    }
    if (bossAlertBanner) {
      bossAlertBanner.age += dt;
      if (bossAlertBanner.age >= bossAlertBanner.life) bossAlertBanner = null;
    }

    // Decay screen shake & bg pulse
    shakeMag *= Math.pow(0.0025, dt);
    if (shakeMag < 0.15) shakeMag = 0;
    bgPulse = Math.max(0, bgPulse - dt * 2.2);

    // Closing banner in capture mode for epic YouTube finish (updates live so stats match HUD)
    if (isCapture && elapsedSec >= durationSec - 1.55) {
      const startSec = closingBanner ? closingBanner.startSec : elapsedSec;
      closingBanner = {
        headline:
          bossesDefeated >= 2
            ? `${bossesDefeated} BOSSES OBLITERATED!`
            : bossesDefeated === 1
              ? 'NEON BOSS DEFEATED!'
              : `SURVIVED TO LEVEL ${level}!`,
        subline: `LV ${level} • ${kills} KILLS • ${score.toLocaleString('en-US')} SCORE • x${maxCombo} MAX COMBO`,
        accentColor: COLORS.cyan,
        secondaryColor: COLORS.gold,
        startSec,
      };
    }
  }

  // ==================== CANVAS RENDERER ====================
  function drawEnemyShape(ctx, e) {
    ctx.save();
    ctx.translate(e.x, e.y);

    // Elite golden aura halo
    if (e.elite && e.type !== 'boss') {
      ctx.beginPath();
      ctx.arc(0, 0, e.radius * 1.42, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(COLORS.gold, 0.65);
      ctx.lineWidth = 2 * scale;
      ctx.setLineDash([5 * scale, 4 * scale]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const col = e.hitFlash > 0.25 ? '#ffffff' : e.color;

    if (e.type === 'swarmer' || e.type === 'mini') {
      ctx.rotate(e.angle);
      const r = e.radius;
      ctx.beginPath();
      ctx.moveTo(r * 1.25, 0);
      ctx.lineTo(0, r * 0.85);
      ctx.lineTo(-r * 1.05, 0);
      ctx.lineTo(0, -r * 0.85);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(col, 0.28);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(col, 0.34);
      ctx.lineWidth = 6.2 * scale;
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.4 * scale;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(r * 0.15, 0, r * 0.28, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else if (e.type === 'splitter') {
      ctx.rotate(e.angle);
      const r = e.radius;
      ctx.fillStyle = hexToRgba(col, 0.26);
      drawRoundedRect(ctx, -r * 0.88, -r * 0.88, r * 1.76, r * 1.76, 4 * scale);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(col, 0.34);
      ctx.lineWidth = 7.0 * scale;
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.8 * scale;
      ctx.stroke();

      // Inner split cross
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, 0);
      ctx.lineTo(r * 0.55, 0);
      ctx.moveTo(0, -r * 0.55);
      ctx.lineTo(0, r * 0.55);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6 * scale;
      ctx.stroke();
    } else if (e.type === 'viper') {
      // Laser telegraph line before lunge
      if (e.state === 'telegraph') {
        const pulse = 0.55 + Math.sin(elapsedSec * 42) * 0.45;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(e.dashDirX * 260 * scale, e.dashDirY * 260 * scale);
        ctx.strokeStyle = hexToRgba(COLORS.amber, 0.38 + pulse * 0.48);
        ctx.lineWidth = (2.2 + pulse * 1.6) * scale;
        ctx.setLineDash([10 * scale, 6 * scale]);
        ctx.stroke();
        ctx.restore();
      }
      ctx.rotate(e.angle);
      const r = e.radius;
      ctx.beginPath();
      ctx.moveTo(r * 1.45, 0);
      ctx.lineTo(-r * 0.95, r * 0.95);
      ctx.lineTo(-r * 0.45, 0);
      ctx.lineTo(-r * 0.95, -r * 0.95);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(col, 0.3);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(col, 0.34);
      ctx.lineWidth = 6.8 * scale;
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.6 * scale;
      ctx.stroke();
    } else if (e.type === 'tank') {
      ctx.rotate(e.angle);
      const r = e.radius;
      ctx.beginPath();
      for (let k = 0; k < 6; k += 1) {
        const a = (k * Math.PI) / 3;
        const vx = Math.cos(a) * r;
        const vy = Math.sin(a) * r;
        if (k === 0) ctx.moveTo(vx, vy);
        else ctx.lineTo(vx, vy);
      }
      ctx.closePath();
      ctx.fillStyle = hexToRgba(col, 0.28);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(col, 0.34);
      ctx.lineWidth = 8.4 * scale;
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 3.4 * scale;
      ctx.stroke();

      // Inner armored core hexagon
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
    } else if (e.type === 'boss') {
      const r = e.radius;
      const charging = e.state === 'charge';

      // Outer crimson aura
      const glow = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.8);
      glow.addColorStop(0, hexToRgba(charging ? COLORS.gold : COLORS.crimson, 0.34));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.8, 0, Math.PI * 2);
      ctx.fill();

      // Rotating segmented outer ring
      ctx.save();
      ctx.rotate(e.bossSpin);
      ctx.strokeStyle = col;
      ctx.lineWidth = 4.8 * scale;
      ctx.shadowColor = col;
      ctx.shadowBlur = 20 * scale;
      for (let s = 0; s < 4; s += 1) {
        const sa = (s * Math.PI) / 2 + 0.16;
        const ea = ((s + 1) * Math.PI) / 2 - 0.16;
        ctx.beginPath();
        ctx.arc(0, 0, r, sa, ea);
        ctx.stroke();
      }
      ctx.restore();

      // Counter-rotating inner octagon frame
      ctx.save();
      ctx.rotate(-e.bossSpin * 1.5);
      ctx.beginPath();
      for (let k = 0; k < 8; k += 1) {
        const a = (k * Math.PI) / 4;
        const px = Math.cos(a) * r * 0.72;
        const py = Math.sin(a) * r * 0.72;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = hexToRgba(COLORS.magenta, 0.25);
      ctx.fill();
      ctx.strokeStyle = charging ? COLORS.gold : COLORS.magenta;
      ctx.lineWidth = 3 * scale;
      ctx.stroke();
      ctx.restore();

      // Pulsing energy core
      const pulse = 1 + Math.sin(elapsedSec * (charging ? 26 : 8)) * 0.16;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.34 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = charging ? COLORS.gold : '#ffffff';
      ctx.shadowColor = charging ? COLORS.gold : COLORS.crimson;
      ctx.shadowBlur = 20 * scale;
      ctx.fill();
    }

    ctx.restore();

    // Overhead HP bar for damaged non-boss heavies/splitters/elites
    if (e.type !== 'boss' && (e.hp < e.maxHp || e.type === 'tank' || e.elite)) {
      const barW = Math.max(26 * scale, e.radius * 2.1);
      const barH = 4 * scale;
      const bx = e.x - barW * 0.5;
      const by = e.y - e.radius - 10 * scale;
      ctx.fillStyle = 'rgba(4, 8, 20, 0.85)';
      ctx.fillRect(bx, by, barW, barH);
      ctx.fillStyle = e.elite ? COLORS.gold : e.color;
      ctx.fillRect(bx, by, barW * clamp(e.hp / e.maxHp, 0, 1), barH);
    }
  }

  function drawPlayer(ctx) {
    if (!player.alive) return;

    const r = player.radius;

    // 1. Glowing laser crosshair sightline (only toward aim point)
    ctx.save();
    const aimDist = Math.min(340 * scale, Math.hypot(player.aimX - player.x, player.aimY - player.y));
    const endX = player.x + Math.cos(player.aimAngle) * aimDist;
    const endY = player.y + Math.sin(player.aimAngle) * aimDist;
    const laserGrad = ctx.createLinearGradient(player.x, player.y, endX, endY);
    laserGrad.addColorStop(0, hexToRgba(COLORS.cyan, 0.55));
    laserGrad.addColorStop(1, hexToRgba(COLORS.cyan, 0.08));
    ctx.beginPath();
    ctx.moveTo(player.x + Math.cos(player.aimAngle) * r * 1.15, player.y + Math.sin(player.aimAngle) * r * 1.15);
    ctx.lineTo(endX, endY);
    ctx.strokeStyle = laserGrad;
    ctx.lineWidth = 1.6 * scale;
    ctx.setLineDash([7 * scale, 6 * scale]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Animated targeting reticle at cursor / AI target
    const retR = (10 + Math.sin(elapsedSec * 8) * 1.6) * scale;
    ctx.translate(player.aimX, player.aimY);
    ctx.strokeStyle = hexToRgba(COLORS.cyan, 0.85);
    ctx.lineWidth = 1.8 * scale;
    ctx.beginPath();
    ctx.arc(0, 0, retR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-retR - 4 * scale, 0);
    ctx.lineTo(-retR + 3 * scale, 0);
    ctx.moveTo(retR - 3 * scale, 0);
    ctx.lineTo(retR + 4 * scale, 0);
    ctx.moveTo(0, -retR - 4 * scale);
    ctx.lineTo(0, -retR + 3 * scale);
    ctx.moveTo(0, retR - 3 * scale);
    ctx.lineTo(0, retR + 4 * scale);
    ctx.stroke();
    ctx.restore();

    // 2. Orbiting Neon Blades
    const bladeCount = getBladeCount();
    if (bladeCount > 0) {
      const orbitR = (66 + upgradeLevels.blades * 6) * scale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(player.x, player.y, orbitR, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(COLORS.magenta, 0.16);
      ctx.lineWidth = 1.5 * scale;
      ctx.stroke();

      for (let b = 0; b < bladeCount; b += 1) {
        const ang = player.bladeAngle + (b * Math.PI * 2) / bladeCount;
        const bx = player.x + Math.cos(ang) * orbitR;
        const by = player.y + Math.sin(ang) * orbitR;

        // Neon arc trail behind blade
        ctx.beginPath();
        ctx.arc(player.x, player.y, orbitR, ang - 0.55, ang);
        ctx.strokeStyle = hexToRgba(COLORS.magenta, 0.58);
        ctx.lineWidth = 4 * scale;
        ctx.lineCap = 'round';
        ctx.stroke();

        // Spinning diamond plasma blade
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(ang + Math.PI * 0.5);
        ctx.beginPath();
        ctx.moveTo(13 * scale, 0);
        ctx.lineTo(0, 6.5 * scale);
        ctx.lineTo(-13 * scale, 0);
        ctx.lineTo(0, -6.5 * scale);
        ctx.closePath();
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = hexToRgba(COLORS.magenta, 0.42);
        ctx.lineWidth = 7 * scale;
        ctx.stroke();
        ctx.strokeStyle = COLORS.magenta;
        ctx.lineWidth = 2.4 * scale;
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
    }

    // 3. Thruster trail
    for (const tr of thrusterTrail) {
      const alpha = 1 - tr.age / tr.life;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, r * 0.42 * alpha, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(tr.color, alpha * 0.55);
      ctx.fill();
    }

    // 4. Player Ship Chassis
    ctx.save();
    ctx.translate(player.x, player.y);

    // Subtle dash cooldown ring around player
    if (player.dashCooldown > 0) {
      const readyFrac = 1 - player.dashCooldown / Math.max(0.1, player.dashMaxCooldown);
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.55, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * readyFrac);
      ctx.strokeStyle = hexToRgba(COLORS.cyan, 0.45);
      ctx.lineWidth = 2.2 * scale;
      ctx.stroke();
    }

    // Invulnerability shimmer shield
    if (player.invulnSec > 0.05) {
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.48, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(COLORS.cyan, 0.55 + Math.sin(elapsedSec * 36) * 0.35);
      ctx.lineWidth = 2.6 * scale;
      ctx.stroke();
    }

    ctx.rotate(player.aimAngle);
    const bodyCol = player.hitFlash > 0.25 ? COLORS.crimson : COLORS.cyan;

    // Thruster flame cone
    if (Math.hypot(player.vx, player.vy) > 35 * scale) {
      const flameLen = (10 + Math.sin(elapsedSec * 45) * 4) * scale * (player.dashActiveSec > 0 ? 1.8 : 1);
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, -r * 0.38);
      ctx.lineTo(-r * 0.7 - flameLen, 0);
      ctx.lineTo(-r * 0.6, r * 0.38);
      ctx.closePath();
      ctx.fillStyle = player.dashActiveSec > 0 ? COLORS.magenta : COLORS.gold;
      ctx.fill();
    }

    // Sleek neon starfighter delta hull
    ctx.beginPath();
    ctx.moveTo(r * 1.38, 0);
    ctx.lineTo(-r * 0.88, r * 0.96);
    ctx.lineTo(-r * 0.44, 0);
    ctx.lineTo(-r * 0.88, -r * 0.96);
    ctx.closePath();
    ctx.fillStyle = hexToRgba(bodyCol, 0.32);
    ctx.shadowColor = bodyCol;
    ctx.shadowBlur = 18 * scale;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.6 * scale;
    ctx.stroke();

    // Inner bright reactor core
    ctx.beginPath();
    ctx.arc(r * 0.14, 0, r * 0.32, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // Muzzle flash star
    if (player.muzzleFlash > 0.1) {
      ctx.beginPath();
      ctx.arc(r * 1.45, 0, 7 * scale * player.muzzleFlash, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(COLORS.gold, player.muzzleFlash * 0.85);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawBossBar(ctx) {
    const boss = getActiveBoss();
    if (!boss) return;

    const barW = Math.min(arena.width * 0.72, 460 * scale);
    const barH = Math.round(28 * scale);
    const x = arena.x + (arena.width - barW) * 0.5;
    const y = isCapture ? arena.y + 10 * scale : Math.round(16 * scale);

    ctx.save();
    drawRoundedRect(ctx, x, y, barW, barH, 10 * scale);
    ctx.fillStyle = 'rgba(8, 12, 28, 0.88)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(COLORS.crimson, 0.82);
    ctx.lineWidth = 2 * scale;
    ctx.shadowColor = COLORS.crimson;
    ctx.shadowBlur = 14 * scale;
    ctx.stroke();
    ctx.shadowBlur = 0;

    const ratio = clamp(boss.hp / boss.maxHp, 0, 1);
    const fillW = Math.max(0, (barW - 6 * scale) * ratio);
    if (fillW > 1) {
      drawRoundedRect(ctx, x + 3 * scale, y + 3 * scale, fillW, barH - 6 * scale, 7 * scale);
      const grad = ctx.createLinearGradient(x, y, x + barW, y);
      grad.addColorStop(0, COLORS.crimson);
      grad.addColorStop(0.55, COLORS.magenta);
      grad.addColorStop(1, COLORS.gold);
      ctx.fillStyle = grad;
      ctx.fill();
    }

    ctx.font = `900 ${Math.round(11.5 * scale)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 4;
    ctx.fillText(`BOSS // ${boss.name}  (${Math.ceil(boss.hp)} / ${Math.ceil(boss.maxHp)})`, x + barW * 0.5, y + barH * 0.52);
    ctx.restore();
  }

  function drawCaptureHud(ctx) {
    const isPortrait = height > width;
    const topHud = drawTopHud(ctx, {
      width,
      height,
      title: config.title || DEFAULT_CONFIG.title,
      subtitle: config.subtitle || DEFAULT_CONFIG.subtitle,
      accentColor: COLORS.cyan,
      secondaryColor: COLORS.magenta,
      progress: clamp(elapsedSec / durationSec, 0, 1),
      isCapture: true,
    });

    const stats = [
      { label: 'SCORE', value: score.toLocaleString('en-US'), color: COLORS.gold },
      { label: 'LEVEL', value: `LV ${level}`, color: COLORS.cyan },
      { label: 'KILLS', value: String(kills), color: COLORS.emerald },
      { label: 'COMBO', value: `x${comboMult}`, color: comboMult >= 4 ? COLORS.magenta : COLORS.amber },
    ];

    ctx.save();
    if (isPortrait) {
      // Crisp 4-pill row under Top HUD in 9:16 Shorts
      const gap = Math.round(8 * scale);
      const totalW = width - layout.padX * 2;
      const pillW = Math.floor((totalW - gap * 3) / 4);
      const pillH = Math.round(48 * scale);
      const y = topHud.bottomY + Math.round(10 * scale);
      const startX = (width - (pillW * 4 + gap * 3)) * 0.5;

      stats.forEach((s, idx) => {
        const px = startX + idx * (pillW + gap);
        drawRoundedRect(ctx, px, y, pillW, pillH, 12 * scale);
        ctx.fillStyle = 'rgba(8, 13, 30, 0.82)';
        ctx.fill();
        ctx.strokeStyle = hexToRgba(s.color, 0.58);
        ctx.lineWidth = 1.5 * scale;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `700 ${Math.round(10 * scale)}px "Inter", sans-serif`;
        ctx.fillStyle = 'rgba(182, 202, 236, 0.88)';
        ctx.fillText(s.label, px + pillW * 0.5, y + 15 * scale);

        ctx.font = `800 ${Math.round(17 * scale)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = hexToRgba(s.color, 0.5);
        ctx.shadowBlur = 8 * scale;
        ctx.fillText(s.value, px + pillW * 0.5, y + 34 * scale);
        ctx.shadowBlur = 0;
      });
    } else {
      // Flanking left/right stat pills beside Top HUD in 16:9 Landscape (unobstructed arena!)
      const sideW = Math.max(96 * scale, topHud.pillX - layout.padX - 14 * scale);
      const cardH = Math.round((topHud.pillH - 8 * scale) * 0.5);
      const leftStats = [stats[1], stats[3]]; // LEVEL, COMBO
      const rightStats = [stats[0], stats[2]]; // SCORE, KILLS

      const drawFlankPair = (list, x) => {
        list.forEach((s, idx) => {
          const y = topHud.pillY + idx * (cardH + 8 * scale);
          drawRoundedRect(ctx, x, y, sideW, cardH, 10 * scale);
          ctx.fillStyle = 'rgba(8, 13, 30, 0.82)';
          ctx.fill();
          ctx.strokeStyle = hexToRgba(s.color, 0.58);
          ctx.lineWidth = 1.4 * scale;
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.font = `700 ${Math.round(10 * scale)}px "Inter", sans-serif`;
          ctx.fillStyle = 'rgba(180, 200, 235, 0.85)';
          ctx.fillText(s.label, x + 12 * scale, y + cardH * 0.52);

          ctx.textAlign = 'right';
          ctx.font = `800 ${Math.round(16 * scale)}px "JetBrains Mono", monospace`;
          ctx.fillStyle = '#ffffff';
          ctx.shadowColor = hexToRgba(s.color, 0.45);
          ctx.shadowBlur = 7 * scale;
          ctx.fillText(s.value, x + sideW - 12 * scale, y + cardH * 0.52);
          ctx.shadowBlur = 0;
        });
      };

      drawFlankPair(leftStats, layout.padX);
      drawFlankPair(rightStats, width - layout.padX - sideW);
    }

    // Bottom integrated HP + XP + Active Upgrades bar (cleanly above drawBottomBadge)
    const barY = isPortrait ? height - Math.round(162 * scale) : height - Math.round(86 * scale);
    const barW = Math.min(width - layout.padX * 2, (isPortrait ? 660 : 880) * scale);
    const barH = Math.round((isPortrait ? 56 : 36) * scale);
    const barX = (width - barW) * 0.5;

    drawRoundedRect(ctx, barX, barY, barW, barH, 14 * scale);
    ctx.fillStyle = 'rgba(8, 13, 30, 0.82)';
    ctx.fill();
    ctx.strokeStyle = hexToRgba(COLORS.cyan, 0.36);
    ctx.lineWidth = 1.4 * scale;
    ctx.stroke();

    const hpFrac = clamp(player.hp / Math.max(1, player.maxHp), 0, 1);
    const xpFrac = clamp(xp / Math.max(1, xpToNext), 0, 1);

    const innerPad = 14 * scale;
    const hpW = isPortrait ? barW * 0.36 : barW * 0.22;
    const xpW = isPortrait ? barW - hpW - innerPad * 3 : barW * 0.25;
    const meterH = 10 * scale;
    const rowY = isPortrait ? barY + 18 * scale : barY + barH * 0.5;

    // HP meter
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${Math.round(11 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = hpFrac < 0.35 ? COLORS.crimson : COLORS.emerald;
    ctx.fillText(`HP ${Math.ceil(player.hp)}`, barX + innerPad, rowY);

    const hpTrackX = barX + innerPad + 54 * scale;
    const hpTrackW = Math.max(30, hpW - 54 * scale);
    drawRoundedRect(ctx, hpTrackX, rowY - meterH * 0.5, hpTrackW, meterH, 5 * scale);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    drawRoundedRect(ctx, hpTrackX, rowY - meterH * 0.5, Math.max(4, hpTrackW * hpFrac), meterH, 5 * scale);
    ctx.fillStyle = hpFrac < 0.35 ? COLORS.crimson : COLORS.emerald;
    ctx.fill();

    // XP meter
    const xpStartX = barX + innerPad * 2 + hpW;
    ctx.fillStyle = COLORS.cyan;
    ctx.fillText(`LV ${level}`, xpStartX, rowY);
    const xpTrackX = xpStartX + 42 * scale;
    const xpTrackW = Math.max(40, xpW - 42 * scale);
    drawRoundedRect(ctx, xpTrackX, rowY - meterH * 0.5, xpTrackW, meterH, 5 * scale);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    const xpGrad = ctx.createLinearGradient(xpTrackX, 0, xpTrackX + xpTrackW, 0);
    xpGrad.addColorStop(0, COLORS.cyan);
    xpGrad.addColorStop(0.6, COLORS.magenta);
    xpGrad.addColorStop(1, COLORS.gold);
    drawRoundedRect(ctx, xpTrackX, rowY - meterH * 0.5, Math.max(4, xpTrackW * xpFrac), meterH, 5 * scale);
    ctx.fillStyle = xpGrad;
    ctx.fill();

    // Active Upgrades summary chips
    const activeUpgrades = RUN_UPGRADES.filter((u) => upgradeLevels[u.id] > 0);
    const upgText = activeUpgrades.length
      ? activeUpgrades.slice(0, 5).map((u) => `${u.icon}${u.shortName}×${upgradeLevels[u.id]}`).join('  ')
      : 'COLLECT XP GEMS TO EVOLVE';
    ctx.font = `700 ${Math.round(11 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(224, 238, 255, 0.9)';
    if (isPortrait) {
      ctx.textAlign = 'center';
      ctx.fillText(upgText, barX + barW * 0.5, barY + 41 * scale, barW - innerPad * 2);
    } else {
      const maxUpgW = Math.max(120 * scale, barW - hpW - xpW - innerPad * 4);
      ctx.textAlign = 'right';
      ctx.fillText(upgText, barX + barW - innerPad, rowY, maxUpgW);
    }

    ctx.restore();

    drawBottomBadge(ctx, {
      width,
      height,
      text: 'Play Neon Survivor Free → Link in Bio',
      channelText: '@NeonSimArcade',
      accentColor: COLORS.cyan,
      isCapture: true,
    });
  }

  function render(ctx) {
    const shakeX = shakeMag > 0 ? Math.sin(elapsedSec * 97.3) * shakeMag : 0;
    const shakeY = shakeMag > 0 ? Math.cos(elapsedSec * 83.1) * shakeMag : 0;

    drawNeonBackground(ctx, width, height, elapsedSec, {
      accentColor: getActiveBoss() ? COLORS.crimson : COLORS.cyan,
      secondaryColor: COLORS.magenta,
      pulse: bgPulse,
    });

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // Subtle glowing arena frame
    drawRoundedRect(ctx, arena.x, arena.y, arena.width, arena.height, 14 * scale);
    ctx.strokeStyle = hexToRgba(getActiveBoss() ? COLORS.crimson : COLORS.cyan, 0.22 + bgPulse * 0.25);
    ctx.lineWidth = 1.8 * scale;
    ctx.stroke();

    // Draw Pickups (XP Gems, Golden Crystals, Repair Orbs) — crisp zero-blur neon glow
    for (const pk of pickups) {
      const bob = Math.sin(elapsedSec * 6 + pk.age * 5) * 2.2 * scale;
      ctx.save();
      ctx.translate(pk.x, pk.y + bob);
      if (pk.kind === 'xp') {
        const s = (pk.value >= 20 ? 7.2 : 5.4) * scale;
        const col = pk.value >= 20 ? COLORS.violet : COLORS.cyan;
        ctx.beginPath();
        ctx.arc(0, 0, s * 1.25, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(col, 0.24);
        ctx.fill();
        ctx.rotate(Math.PI * 0.25);
        ctx.fillStyle = col;
        ctx.fillRect(-s * 0.5, -s * 0.5, s, s);
      } else if (pk.kind === 'gold') {
        const s = 7.4 * scale;
        ctx.beginPath();
        ctx.arc(0, 0, s * 1.4, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(COLORS.amber, 0.26);
        ctx.fill();
        ctx.rotate(elapsedSec * 3.5);
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.72, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.72, 0);
        ctx.closePath();
        ctx.fillStyle = COLORS.gold;
        ctx.fill();
      } else if (pk.kind === 'heal') {
        const s = 8.5 * scale;
        ctx.beginPath();
        ctx.arc(0, 0, s * 1.45, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(COLORS.emerald, 0.28);
        ctx.fill();
        ctx.fillStyle = COLORS.emerald;
        ctx.fillRect(-s * 0.85, -s * 0.28, s * 1.7, s * 0.56);
        ctx.fillRect(-s * 0.28, -s * 0.85, s * 0.56, s * 1.7);
      }
      ctx.restore();
    }

    // Draw Dash / Viper Afterimage Ghosts
    for (const g of ghosts) {
      const alpha = (1 - g.age / g.life) * 0.48;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.angle);
      ctx.beginPath();
      ctx.moveTo(g.radius * 1.3, 0);
      ctx.lineTo(-g.radius * 0.85, g.radius * 0.9);
      ctx.lineTo(-g.radius * 0.4, 0);
      ctx.lineTo(-g.radius * 0.85, -g.radius * 0.9);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(g.color, alpha);
      ctx.fill();
      ctx.restore();
    }

    // Draw Shockwaves (dual-pass neon ring, zero Gaussian blur overhead)
    for (const sw of shockwaves) {
      const t = easeOutCubic(sw.age / sw.life);
      const alpha = 1 - t;
      const rad = sw.radius + (sw.maxRadius - sw.radius) * t;
      ctx.save();
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, rad, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(sw.color, alpha * 0.3);
      ctx.lineWidth = Math.max(2, sw.lineWidth * 2.6 * alpha);
      ctx.stroke();
      ctx.strokeStyle = hexToRgba(sw.color, alpha * 0.92);
      ctx.lineWidth = Math.max(1.2, sw.lineWidth * alpha);
      ctx.stroke();
      ctx.restore();
    }

    // Draw Enemies
    for (const e of enemies) {
      drawEnemyShape(ctx, e);
    }

    // Draw Player + Laser Crosshair + Orbit Blades
    drawPlayer(ctx);

    // Draw Player Plasma Bolts (dual-pass additive glow)
    ctx.save();
    ctx.lineCap = 'round';
    for (const b of bullets) {
      const ang = Math.atan2(b.vy, b.vx);
      const tail = (b.isCrit ? 18 : 13) * scale;
      ctx.beginPath();
      ctx.moveTo(b.x - Math.cos(ang) * tail, b.y - Math.sin(ang) * tail);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = hexToRgba(b.color, 0.32);
      ctx.lineWidth = b.radius * 3.0;
      ctx.stroke();
      ctx.strokeStyle = b.color;
      ctx.lineWidth = b.radius * 1.45;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius * 0.58, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
    ctx.restore();

    // Draw Enemy Projectiles (dual-pass halo + crisp white core)
    ctx.save();
    for (const eb of enemyBullets) {
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.radius * 1.75, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(eb.color, 0.3);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.radius, 0, Math.PI * 2);
      ctx.fillStyle = eb.color;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(eb.x, eb.y, eb.radius * 0.45, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }
    ctx.restore();

    // Draw Chain Lightning Arcs & Spark Particles (pure additive bloom, zero shadowBlur!)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const arc of lightnings) {
      const alpha = 1 - arc.age / arc.life;
      ctx.beginPath();
      arc.pts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.strokeStyle = hexToRgba(arc.color, alpha * 0.36);
      ctx.lineWidth = 9.5 * scale * alpha;
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(arc.color, alpha * 0.92);
      ctx.lineWidth = 3.8 * scale * alpha;
      ctx.stroke();

      ctx.strokeStyle = hexToRgba('#ffffff', alpha);
      ctx.lineWidth = 1.5 * scale * alpha;
      ctx.stroke();
    }

    // Draw Spark Particles
    for (const p of particles) {
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(p.color, alpha * 0.92);
      ctx.fill();
    }
    ctx.restore();

    // Draw Floating Damage & Score Popups (crisp dark outline stroke instead of shadowBlur!)
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const pop of popups) {
      const progress = pop.age / pop.life;
      const alpha = progress < 0.15 ? progress / 0.15 : 1 - (progress - 0.15) / 0.85;
      const popScale = progress < 0.2 ? easeOutBack(progress / 0.2) : 1;
      const fontSize = Math.round((pop.big ? 16.5 : 12.5) * scale * popScale);
      const a = clamp(alpha, 0, 1);
      ctx.font = `900 ${Math.max(10, fontSize)}px "JetBrains Mono", monospace`;
      ctx.lineWidth = 3.2 * scale;
      ctx.strokeStyle = `rgba(3, 5, 14, ${a * 0.85})`;
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = hexToRgba(pop.color, a);
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.restore();

    ctx.restore(); // End camera shake transform

    // Boss HP Bar (shared across both interactive & capture modes)
    drawBossBar(ctx);

    // Floating Level-Up / Boss Alert Banner on Canvas
    const activeBanner = levelUpBanner || bossAlertBanner;
    if (activeBanner) {
      const t = activeBanner.age / activeBanner.life;
      const alpha = t < 0.14 ? t / 0.14 : t > 0.78 ? (1 - t) / 0.22 : 1;
      const popSc = t < 0.2 ? easeOutBack(t / 0.2) : 1;
      const by = arena.y + (getActiveBoss() ? 64 : 24) * scale;
      const bw = Math.min(arena.width * 0.82, 430 * scale);
      const bh = Math.round((activeBanner.subtext ? 54 : 38) * scale);

      ctx.save();
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.translate(arena.x + arena.width * 0.5, by + bh * 0.5);
      ctx.scale(popSc, popSc);
      drawRoundedRect(ctx, -bw * 0.5, -bh * 0.5, bw, bh, 14 * scale);
      ctx.fillStyle = 'rgba(7, 11, 28, 0.88)';
      ctx.fill();
      ctx.strokeStyle = activeBanner.color;
      ctx.lineWidth = 2.2 * scale;
      ctx.shadowColor = activeBanner.color;
      ctx.shadowBlur = 18 * scale;
      ctx.stroke();
      ctx.shadowBlur = 0;

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(16 * scale)}px "Inter", sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(activeBanner.text, 0, activeBanner.subtext ? -9 * scale : 0);

      if (activeBanner.subtext) {
        ctx.font = `600 ${Math.round(11 * scale)}px "Inter", sans-serif`;
        ctx.fillStyle = activeBanner.color;
        ctx.fillText(activeBanner.subtext, 0, 12 * scale);
      }
      ctx.restore();
    }

    // Broadcast HUD for ?capture=1 mode
    if (isCapture) {
      drawCaptureHud(ctx);
    }

    // Closing finale banner in ?capture=1 mode
    if (closingBanner) {
      const age = Math.max(0, elapsedSec - closingBanner.startSec);
      drawCenterBanner(ctx, {
        width,
        height,
        headline: closingBanner.headline,
        subline: closingBanner.subline,
        accentColor: closingBanner.accentColor,
        secondaryColor: closingBanner.secondaryColor,
        alpha: clamp(age / 0.32, 0, 1),
        popScale: easeOutBack(clamp(age / 0.42, 0, 1)),
      });
    }
  }

  function resize(nextW, nextH) {
    width = nextW;
    height = nextH;
    layout = getLayoutMetrics(width, height, isCapture);
    scale = layout.scale;
    arena = computeArena(width, height, isCapture, layout);
    const pad = player.radius + 6 * scale;
    player.x = clamp(player.x, arena.x + pad, arena.x + arena.width - pad);
    player.y = clamp(player.y, arena.y + pad, arena.y + arena.height - pad);
  }

  function getState() {
    const finished = !player.alive || elapsedSec + 1e-6 >= durationSec;
    const winner = player.alive
      ? bossesDefeated > 0
        ? `SURVIVOR LV.${level} (${bossesDefeated} BOSS${bossesDefeated > 1 ? 'ES' : ''} SLAIN)`
        : `SURVIVOR LV.${level}`
      : 'NEON SWARM';

    return {
      gameId: GAME_ID,
      seed: config.seed ?? DEFAULT_CONFIG.seed,
      width,
      height,
      elapsedSec: Number(elapsedSec.toFixed(4)),
      durationSec,
      finished,
      score,
      level,
      kills,
      bossesDefeated,
      maxCombo,
      upgradesPicked: [...upgradesPicked],
      winner,
    };
  }

  function getHudSnapshot() {
    return {
      hp: Math.ceil(player.hp),
      maxHp: Math.ceil(player.maxHp),
      dashCooldown: player.dashCooldown,
      dashMaxCooldown: player.dashMaxCooldown,
      score,
      level,
      xp,
      xpToNext,
      kills,
      bossesDefeated,
      wave,
      comboMult,
      maxCombo,
      elapsedSec,
      alive: player.alive,
      botEnabled,
      autoFire,
      upgradeLevels: { ...upgradeLevels },
      pendingLevelUpChoices,
    };
  }

  return {
    step,
    render,
    resize,
    getState,
    getHudSnapshot,
    applyUpgrade,
    setMove(mx, my) {
      input.moveX = mx;
      input.moveY = my;
    },
    setAim(ax, ay) {
      input.aimX = ax;
      input.aimY = ay;
    },
    setFiring(flag) {
      input.firing = Boolean(flag);
    },
    queueDash() {
      input.dashQueued = true;
    },
    setAutoFire(flag) {
      autoFire = Boolean(flag);
    },
    isAutoFire() {
      return autoFire;
    },
    setBotEnabled(flag) {
      botEnabled = Boolean(flag);
      if (botEnabled && pendingLevelUpChoices) {
        const pick = chooseBotUpgrade(pendingLevelUpChoices);
        applyUpgrade(pick.id, elapsedSec);
      }
    },
    isBotEnabled() {
      return botEnabled;
    },
    getPendingChoices() {
      return pendingLevelUpChoices;
    },
  };
}

// ==================== DUAL-MODE RUNTIME & HARNESS ====================
function bootstrap() {
  const { isCapture, overrides } = parseQueryParams();
  document.body.classList.add('game-page');
  if (isCapture) {
    document.body.classList.add('capture-mode');
  }

  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const synth = isCapture ? null : createWebSynth();

  let currentConfig = null;
  let rng = null;
  let sim = null;
  let noteEvents = [];
  let simTimeSec = 0;
  let ready = false;
  let dpr = 1;

  // Interactive-only state
  let screenMode = isCapture ? 'playing' : 'start'; // 'start' | 'playing' | 'levelup' | 'paused' | 'gameover'
  let saveData = isCapture ? createDefaultSave() : loadSaveData();
  let runScoreCommitted = false;
  let autoFirePref = false;
  let botPref = false;

  function buildConfig(raw = {}) {
    const defaultW = isCapture ? 1280 : Math.max(320, window.innerWidth || 1280);
    const defaultH = isCapture ? 720 : Math.max(320, window.innerHeight || 720);
    return {
      gameId: raw.gameId || GAME_ID,
      seed: Number.isFinite(Number(raw.seed)) ? Math.floor(Number(raw.seed)) : DEFAULT_CONFIG.seed,
      width: Number.isFinite(Number(raw.width)) ? Math.floor(Number(raw.width)) : defaultW,
      height: Number.isFinite(Number(raw.height)) ? Math.floor(Number(raw.height)) : defaultH,
      durationSec:
        Number.isFinite(Number(raw.durationSec)) && Number(raw.durationSec) > 0
          ? Number(raw.durationSec)
          : DEFAULT_CONFIG.durationSec,
      title: raw.title ?? DEFAULT_CONFIG.title,
      subtitle: raw.subtitle ?? DEFAULT_CONFIG.subtitle,
      params: { ...DEFAULT_CONFIG.params, ...(raw.params || {}) },
      isCapture,
      metaUpgrades: isCapture ? undefined : saveData.metaUpgrades,
      autoFire: autoFirePref,
      startWithBot: isCapture || botPref,
    };
  }

  function resizeCanvas(w, h) {
    if (isCapture) {
      dpr = 1;
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    } else {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function emitNote(evt) {
    if (!evt || !Number.isFinite(evt.midi)) return;
    const eventTime = Number.isFinite(evt.timeSec) ? evt.timeSec : simTimeSec;
    const normalized = {
      timeSec: Number(Math.max(0, eventTime).toFixed(4)),
      midi: Math.round(evt.midi),
      durationSec: Number(clamp(evt.durationSec ?? 0.2, 0.04, 3.0).toFixed(4)),
      velocity: Number(clamp(evt.velocity ?? 0.7, 0.05, 1.0).toFixed(3)),
      instrument: evt.instrument || 'pluck',
    };
    noteEvents.push(normalized);

    if (!isCapture && synth && synth.isUnlocked() && !synth.isMuted()) {
      const delaySec = Math.max(0, normalized.timeSec - simTimeSec);
      synth.playNote(normalized, delaySec);
    }
  }

  function initSimulation(rawConfig = {}, callbacks = {}) {
    currentConfig = buildConfig(rawConfig);
    resizeCanvas(currentConfig.width, currentConfig.height);
    rng = createRng(currentConfig.seed);
    noteEvents = [];
    simTimeSec = 0;
    runScoreCommitted = false;

    sim = createSurvivorSimulation(currentConfig, rng, emitNote, callbacks);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sim.render(ctx);
    return getState();
  }

  function stepSimulation(dt) {
    if (!sim) initSimulation(overrides);
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 1 / 30;
    sim.step(safeDt);
    simTimeSec += safeDt;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sim.render(ctx);
    return getState();
  }

  function getNoteEvents() {
    return noteEvents.map((e) => ({ ...e }));
  }

  function getState() {
    const inner = sim ? sim.getState() : {};
    return {
      gameId: GAME_ID,
      seed: currentConfig?.seed ?? DEFAULT_CONFIG.seed,
      width: currentConfig?.width ?? canvas.width,
      height: currentConfig?.height ?? canvas.height,
      elapsedSec: Number(simTimeSec.toFixed(4)),
      durationSec: currentConfig?.durationSec ?? DEFAULT_CONFIG.durationSec,
      finished: inner.finished ?? simTimeSec + 1e-6 >= (currentConfig?.durationSec ?? DEFAULT_CONFIG.durationSec),
      score: inner.score ?? 0,
      level: inner.level ?? 1,
      kills: inner.kills ?? 0,
      bossesDefeated: inner.bossesDefeated ?? 0,
      maxCombo: inner.maxCombo ?? 1,
      upgradesPicked: inner.upgradesPicked ?? [],
      noteCount: noteEvents.length,
      winner: inner.winner ?? 'SURVIVOR LV.1',
    };
  }

  function isReady() {
    return ready;
  }

  // Expose exact deterministic harness contract
  window.__GAME_HARNESS__ = {
    init: (cfg) => initSimulation(cfg),
    step: stepSimulation,
    getState,
    getNoteEvents,
    isReady,
  };

  // ==================== HEADLESS CAPTURE MODE ====================
  if (isCapture) {
    initSimulation(overrides);
    ready = true;
    return;
  }

  // ==================== INTERACTIVE BROWSER MODE ====================
  const el = {
    hudLayer: document.getElementById('hud-layer'),
    hudHpText: document.getElementById('hud-hp-text'),
    hudHpFill: document.getElementById('hud-hp-fill'),
    hudDashText: document.getElementById('hud-dash-text'),
    hudDashFill: document.getElementById('hud-dash-fill'),
    hudUpgradeChips: document.getElementById('hud-upgrade-chips'),
    hudRunScore: document.getElementById('hud-run-score'),
    hudCareerScore: document.getElementById('hud-career-score'),
    hudRankPill: document.getElementById('hud-rank-pill'),
    hudComboPill: document.getElementById('hud-combo-pill'),
    hudKillsPill: document.getElementById('hud-kills-pill'),
    hudWavePill: document.getElementById('hud-wave-pill'),
    hudLevelBadge: document.getElementById('hud-level-badge'),
    hudXpFill: document.getElementById('hud-xp-fill'),
    hudXpText: document.getElementById('hud-xp-text'),

    btnAutofire: document.getElementById('btn-autofire'),
    btnBot: document.getElementById('btn-bot'),
    btnPause: document.getElementById('btn-pause'),
    btnMute: document.getElementById('btn-mute'),
    btnRestart: document.getElementById('btn-restart'),

    startOverlay: document.getElementById('start-overlay'),
    startTotalScore: document.getElementById('start-total-score'),
    startRankLabel: document.getElementById('start-rank-label'),
    startBestScore: document.getElementById('start-best-score'),
    startBestLevel: document.getElementById('start-best-level'),
    startTotalKills: document.getElementById('start-total-kills'),
    startRunsPlayed: document.getElementById('start-runs-played'),
    startSpendablePoints: document.getElementById('start-spendable-points'),
    startRankCurrent: document.getElementById('start-rank-current'),
    startRankNext: document.getElementById('start-rank-next'),
    startRankFill: document.getElementById('start-rank-fill'),
    startArmoryPts: document.getElementById('start-armory-pts'),
    startArmoryGrid: document.getElementById('start-armory-grid'),
    btnPlayStart: document.getElementById('btn-play-start'),
    btnAiDemo: document.getElementById('btn-ai-demo'),

    levelupOverlay: document.getElementById('levelup-overlay'),
    levelupTitle: document.getElementById('levelup-title'),
    levelupCards: document.getElementById('levelup-cards'),

    pauseOverlay: document.getElementById('pause-overlay'),
    btnResume: document.getElementById('btn-resume'),
    btnPauseRestart: document.getElementById('btn-pause-restart'),
    btnPauseTitle: document.getElementById('btn-pause-title'),

    gameoverOverlay: document.getElementById('gameover-overlay'),
    gameoverRecordBadge: document.getElementById('gameover-record-badge'),
    gameoverSubtitle: document.getElementById('gameover-subtitle'),
    goRunScore: document.getElementById('go-run-score'),
    goAddedText: document.getElementById('go-added-text'),
    goCareerTotal: document.getElementById('go-career-total'),
    goRankPill: document.getElementById('go-rank-pill'),
    goLevel: document.getElementById('go-level'),
    goTime: document.getElementById('go-time'),
    goKills: document.getElementById('go-kills'),
    goBosses: document.getElementById('go-bosses'),
    goCombo: document.getElementById('go-combo'),
    goBestScore: document.getElementById('go-best-score'),
    goSpendable: document.getElementById('go-spendable'),
    goArmoryPts: document.getElementById('go-armory-pts'),
    goArmoryGrid: document.getElementById('go-armory-grid'),
    btnPlayAgain: document.getElementById('btn-play-again'),
    btnGoTitle: document.getElementById('btn-go-title'),
  };

  function unlockAudio() {
    if (synth) synth.unlock();
  }

  function playUiChime(midi = 76) {
    if (synth && synth.isUnlocked() && !synth.isMuted()) {
      synth.playNote({ midi, durationSec: 0.2, velocity: 0.65, instrument: 'bell' }, 0);
    }
  }

  function renderArmoryGrid(containerEl) {
    containerEl.innerHTML = '';
    for (const def of META_UPGRADE_DEFS) {
      const lv = saveData.metaUpgrades[def.id] || 0;
      const isMax = lv >= def.maxLevel;
      const cost = isMax ? 0 : def.costs[lv];
      const canAfford = !isMax && saveData.spendablePoints >= cost;

      const card = document.createElement('div');
      card.className = `armory-card${canAfford ? ' affordable' : ''}`;

      const info = document.createElement('div');
      info.className = 'armory-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'armory-name';
      nameEl.textContent = `${def.icon} ${def.name} (Lv ${lv}/${def.maxLevel})`;

      const descEl = document.createElement('div');
      descEl.className = 'armory-desc';
      descEl.textContent = isMax ? def.maxDesc : def.desc(lv);

      const pips = document.createElement('div');
      pips.className = 'armory-pips';
      for (let i = 0; i < def.maxLevel; i += 1) {
        const pip = document.createElement('span');
        pip.className = `armory-pip${i < lv ? ' filled' : ''}`;
        pips.appendChild(pip);
      }

      info.append(nameEl, descEl, pips);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `armory-buy-btn${isMax ? ' maxed' : ''}`;
      btn.disabled = !canAfford;
      btn.textContent = isMax ? 'MAXED' : `BUY ${cost.toLocaleString()}`;
      btn.addEventListener('click', () => {
        unlockAudio();
        if (lv >= def.maxLevel || saveData.spendablePoints < cost) return;
        saveData.spendablePoints -= cost;
        saveData.metaUpgrades[def.id] = lv + 1;
        persistSaveData(saveData);
        playUiChime(81);
        refreshCareerUI();
      });

      card.append(info, btn);
      containerEl.appendChild(card);
    }
  }

  function refreshCareerUI() {
    const rankInfo = computeRankInfo(saveData.totalScore);
    const fmt = (n) => Math.floor(n).toLocaleString('en-US');

    el.startTotalScore.textContent = fmt(saveData.totalScore);
    el.startRankLabel.textContent = `RANK: ${rankInfo.current.name}`;
    el.startRankLabel.style.color = rankInfo.current.color;
    el.startBestScore.textContent = fmt(saveData.bestScore);
    el.startBestLevel.textContent = `BEST LV ${saveData.bestLevel}`;
    el.startTotalKills.textContent = fmt(saveData.totalKills);
    el.startRunsPlayed.textContent = `${saveData.runsPlayed} RUN${saveData.runsPlayed === 1 ? '' : 'S'}`;
    el.startSpendablePoints.textContent = fmt(saveData.spendablePoints);

    el.startRankCurrent.textContent = `RANK: ${rankInfo.current.name}`;
    el.startRankCurrent.style.color = rankInfo.current.color;
    if (rankInfo.next) {
      const remaining = Math.max(0, rankInfo.next.minScore - saveData.totalScore);
      el.startRankNext.textContent = `${fmt(remaining)} pts to ${rankInfo.next.name}`;
    } else {
      el.startRankNext.textContent = 'MAX RANK ACHIEVED ★';
    }
    el.startRankFill.style.width = `${Math.round(rankInfo.progress * 100)}%`;
    el.startArmoryPts.textContent = `${fmt(saveData.spendablePoints)} PTS AVAILABLE`;

    el.goCareerTotal.textContent = fmt(saveData.totalScore);
    el.goRankPill.textContent = rankInfo.current.name;
    el.goRankPill.style.color = rankInfo.current.color;
    el.goSpendable.textContent = fmt(saveData.spendablePoints);
    el.goArmoryPts.textContent = `${fmt(saveData.spendablePoints)} PTS AVAILABLE`;
    el.goBestScore.textContent = `BEST: ${fmt(saveData.bestScore)}`;

    renderArmoryGrid(el.startArmoryGrid);
    renderArmoryGrid(el.goArmoryGrid);
  }

  function commitRunScoreIfNeeded() {
    if (isCapture || runScoreCommitted || !sim) return { added: 0, isNewBest: false, rankedUp: false };
    const snap = sim.getHudSnapshot();
    runScoreCommitted = true;
    if (snap.score <= 0 && snap.kills <= 0) {
      return { added: 0, isNewBest: false, rankedUp: false };
    }

    const prevRank = computeRankInfo(saveData.totalScore).current.name;
    const isNewBest = snap.score > saveData.bestScore && snap.score > 0;

    saveData.totalScore += snap.score;
    saveData.spendablePoints += snap.score;
    saveData.bestScore = Math.max(saveData.bestScore, snap.score);
    saveData.bestLevel = Math.max(saveData.bestLevel, snap.level);
    saveData.totalKills += snap.kills;
    saveData.runsPlayed += 1;
    persistSaveData(saveData);

    const newRank = computeRankInfo(saveData.totalScore).current.name;
    return {
      added: snap.score,
      isNewBest,
      rankedUp: newRank !== prevRank,
      newRank,
    };
  }

  function setScreenMode(nextMode) {
    screenMode = nextMode;
    document.body.classList.toggle('ns-playing', nextMode === 'playing');
    el.hudLayer.classList.toggle('hidden', nextMode === 'start');
    el.startOverlay.classList.toggle('hidden', nextMode !== 'start');
    el.levelupOverlay.classList.toggle('hidden', nextMode !== 'levelup');
    el.pauseOverlay.classList.toggle('hidden', nextMode !== 'paused');
    el.gameoverOverlay.classList.toggle('hidden', nextMode !== 'gameover');
  }

  function showLevelUpModal(nextLevel, choices, currentLevels) {
    setScreenMode('levelup');
    el.levelupTitle.textContent = `LEVEL UP! — LV ${nextLevel}`;
    el.levelupCards.innerHTML = '';

    choices.forEach((choice, idx) => {
      const curLv = currentLevels[choice.id] || 0;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'upgrade-card';
      card.style.setProperty('--card-accent', choice.color);

      card.innerHTML = `
        <div class="upgrade-card-top">
          <span class="upgrade-icon">${choice.icon}</span>
          <span class="upgrade-hotkey">[${idx + 1}]</span>
        </div>
        <div class="upgrade-name">${choice.name}</div>
        <div class="upgrade-tier">${curLv === 0 ? 'NEW MODULE' : `LV ${curLv} → LV ${curLv + 1}`}</div>
        <div class="upgrade-desc">${choice.desc}</div>
        <div class="upgrade-select-hint">Click or press ${idx + 1} to equip</div>
      `;

      card.addEventListener('click', () => {
        unlockAudio();
        selectUpgradeChoice(idx);
      });
      el.levelupCards.appendChild(card);
    });
  }

  function selectUpgradeChoice(idx) {
    if (screenMode !== 'levelup' || !sim) return;
    const choices = sim.getPendingChoices();
    if (!choices || !choices[idx]) return;
    sim.applyUpgrade(choices[idx].id, simTimeSec);
    playUiChime(84);
    setScreenMode('playing');
  }

  function handleGameOver() {
    const snap = sim.getHudSnapshot();
    const commit = commitRunScoreIfNeeded();
    refreshCareerUI();

    el.goRunScore.textContent = snap.score.toLocaleString('en-US');
    el.goAddedText.textContent = `+${commit.added.toLocaleString('en-US')} ADDED TO CAREER TOTAL!`;
    el.goLevel.textContent = `LV ${snap.level}`;
    el.goTime.textContent = `${snap.elapsedSec.toFixed(1)}s SURVIVED`;
    el.goKills.textContent = snap.kills.toLocaleString('en-US');
    el.goBosses.textContent = `${snap.bossesDefeated} BOSS${snap.bossesDefeated === 1 ? '' : 'ES'} SLAIN`;
    el.goCombo.textContent = `x${snap.maxCombo}`;
    el.gameoverRecordBadge.classList.toggle('hidden', !commit.isNewBest);
    el.gameoverSubtitle.textContent = commit.rankedUp
      ? `RANK UP → ${commit.newRank}! Spend your points in the Armory below.`
      : 'Core overloaded — your earned score has been banked permanently!';

    setScreenMode('gameover');
  }

  function syncActionButtons() {
    if (!sim) return;
    const af = sim.isAutoFire();
    const bt = sim.isBotEnabled();
    const muted = synth ? synth.isMuted() : false;

    el.btnAutofire.classList.toggle('active', af);
    el.btnAutofire.textContent = af ? '🔫 Auto: ON [F]' : '🔫 Auto-Fire [F]';

    el.btnBot.classList.toggle('bot-on', bt);
    el.btnBot.textContent = bt ? '🤖 AI: ON [B]' : '🤖 AI Bot [B]';

    el.btnMute.classList.toggle('active', muted);
    el.btnMute.textContent = muted ? '🔇 Muted [M]' : '🔊 Sound [M]';

    el.btnPause.textContent = screenMode === 'paused' ? '▶ Resume [P]' : '⏸ Pause [P]';
  }

  let lastHudSyncMs = 0;
  function updateLiveHud(force = false) {
    if (!sim || screenMode === 'start') return;
    const now = performance.now();
    if (!force && now - lastHudSyncMs < 60) return;
    lastHudSyncMs = now;

    const s = sim.getHudSnapshot();
    const hpPct = clamp((s.hp / Math.max(1, s.maxHp)) * 100, 0, 100);
    el.hudHpText.textContent = `${s.hp} / ${s.maxHp}`;
    el.hudHpFill.style.width = `${hpPct}%`;
    el.hudHpFill.classList.toggle('low', hpPct <= 30);

    const dashReady = s.dashCooldown <= 0.02;
    const dashPct = dashReady ? 100 : clamp((1 - s.dashCooldown / Math.max(0.1, s.dashMaxCooldown)) * 100, 0, 100);
    el.hudDashText.textContent = dashReady ? 'READY' : `${s.dashCooldown.toFixed(1)}s`;
    el.hudDashFill.style.width = `${dashPct}%`;
    el.hudDashFill.classList.toggle('charging', !dashReady);

    const liveCareer = saveData.totalScore + (runScoreCommitted ? 0 : s.score);
    const rankInfo = computeRankInfo(liveCareer);
    el.hudRunScore.textContent = s.score.toLocaleString('en-US');
    el.hudCareerScore.textContent = liveCareer.toLocaleString('en-US');
    el.hudRankPill.textContent = rankInfo.current.name;
    el.hudRankPill.style.color = rankInfo.current.color;

    el.hudComboPill.textContent = `COMBO x${s.comboMult}`;
    el.hudComboPill.classList.toggle('hot', s.comboMult >= 4);
    el.hudKillsPill.textContent = `KILLS ${s.kills}`;
    el.hudWavePill.textContent = `W${s.wave}`;

    el.hudLevelBadge.textContent = `LV ${s.level}`;
    const xpPct = clamp((s.xp / Math.max(1, s.xpToNext)) * 100, 0, 100);
    el.hudXpFill.style.width = `${xpPct}%`;
    el.hudXpText.textContent = `${s.xp} / ${s.xpToNext} XP`;

    // Active upgrade chips
    const chips = RUN_UPGRADES.filter((u) => s.upgradeLevels[u.id] > 0)
      .map((u) => `<span class="upgrade-chip" style="border-color:${u.color}66;color:${u.color}">${u.icon} ${u.shortName} ×${s.upgradeLevels[u.id]}</span>`)
      .join('');
    if (el.hudUpgradeChips.innerHTML !== chips) {
      el.hudUpgradeChips.innerHTML = chips;
    }
  }

  function startNewRun(withBot = false) {
    unlockAudio();
    if (screenMode === 'playing' || screenMode === 'paused' || screenMode === 'levelup') {
      commitRunScoreIfNeeded();
      refreshCareerUI();
    }
    botPref = Boolean(withBot);
    const freshSeed = overrides.seed ?? ((Math.floor(Date.now() % 899999) + 100000) >>> 0);
    initSimulation(
      {
        ...overrides,
        seed: freshSeed,
        width: Math.max(320, window.innerWidth),
        height: Math.max(320, window.innerHeight),
      },
      {
        onLevelUpModal: showLevelUpModal,
        onGameOver: handleGameOver,
      }
    );
    sim.setAutoFire(autoFirePref);
    sim.setBotEnabled(botPref);
    setScreenMode('playing');
    syncActionButtons();
    updateLiveHud(true);
    playUiChime(76);
  }

  // Start animated background battle preview behind Title Screen
  function startTitlePreview() {
    commitRunScoreIfNeeded();
    refreshCareerUI();
    botPref = false;
    initSimulation(
      {
        ...overrides,
        seed: overrides.seed ?? DEFAULT_CONFIG.seed,
        width: Math.max(320, window.innerWidth),
        height: Math.max(320, window.innerHeight),
      },
      {}
    );
    sim.setBotEnabled(true);
    setScreenMode('start');
  }

  // ==================== INPUT LISTENERS (MOUSE + KEYBOARD) ====================
  const heldKeys = new Set();
  let mouseDownLeft = false;

  function syncKeyboardMovement() {
    if (!sim || screenMode !== 'playing' || sim.isBotEnabled()) return;
    let mx = 0;
    let my = 0;
    if (heldKeys.has('KeyW') || heldKeys.has('ArrowUp')) my -= 1;
    if (heldKeys.has('KeyS') || heldKeys.has('ArrowDown')) my += 1;
    if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) mx -= 1;
    if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) mx += 1;
    sim.setMove(mx, my);
  }

  window.addEventListener('keydown', (e) => {
    // Prevent Arrow keys & Space from scrolling iframe/page
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }

    if (screenMode === 'start') {
      if (e.code === 'Enter' || e.code === 'Space') {
        startNewRun(false);
      }
      return;
    }

    if (screenMode === 'gameover') {
      if (e.code === 'Enter' || e.code === 'KeyR') {
        startNewRun(false);
      }
      return;
    }

    if (screenMode === 'levelup') {
      if (e.code === 'Digit1' || e.code === 'Numpad1') selectUpgradeChoice(0);
      else if (e.code === 'Digit2' || e.code === 'Numpad2') selectUpgradeChoice(1);
      else if (e.code === 'Digit3' || e.code === 'Numpad3') selectUpgradeChoice(2);
      return;
    }

    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (screenMode === 'playing') {
        setScreenMode('paused');
        syncActionButtons();
      } else if (screenMode === 'paused') {
        setScreenMode('playing');
        syncActionButtons();
      }
      return;
    }

    if (e.code === 'KeyM') {
      unlockAudio();
      if (synth) synth.setMuted(!synth.isMuted());
      syncActionButtons();
      return;
    }

    if (e.code === 'KeyR') {
      startNewRun(botPref);
      return;
    }

    if (screenMode !== 'playing' || !sim) return;

    unlockAudio();

    if (e.code === 'KeyF') {
      autoFirePref = !sim.isAutoFire();
      sim.setAutoFire(autoFirePref);
      syncActionButtons();
      return;
    }

    if (e.code === 'KeyB') {
      botPref = !sim.isBotEnabled();
      sim.setBotEnabled(botPref);
      if (!botPref) {
        sim.setFiring(mouseDownLeft);
        syncKeyboardMovement();
      }
      syncActionButtons();
      return;
    }

    if (e.code === 'Space' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      if (!sim.isBotEnabled()) {
        sim.queueDash();
      }
      return;
    }

    heldKeys.add(e.code);
    syncKeyboardMovement();
  });

  window.addEventListener('keyup', (e) => {
    heldKeys.delete(e.code);
    syncKeyboardMovement();
  });

  window.addEventListener('blur', () => {
    heldKeys.clear();
    mouseDownLeft = false;
    if (sim && !sim.isBotEnabled()) {
      sim.setMove(0, 0);
      sim.setFiring(false);
    }
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
  });

  window.addEventListener('pointermove', (e) => {
    if (!sim) return;
    const rect = canvas.getBoundingClientRect();
    sim.setAim(e.clientX - rect.left, e.clientY - rect.top);
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (screenMode !== 'playing' || !sim) return;
    unlockAudio();
    const rect = canvas.getBoundingClientRect();
    sim.setAim(e.clientX - rect.left, e.clientY - rect.top);

    if (e.button === 2) {
      e.preventDefault();
      if (!sim.isBotEnabled()) sim.queueDash();
    } else if (e.button === 0) {
      mouseDownLeft = true;
      if (!sim.isBotEnabled()) sim.setFiring(true);
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (e.button === 0) {
      mouseDownLeft = false;
      if (sim && !sim.isBotEnabled()) sim.setFiring(false);
    }
  });

  // Wire UI buttons
  el.btnPlayStart.addEventListener('click', () => startNewRun(false));
  el.btnAiDemo.addEventListener('click', () => startNewRun(true));
  el.btnPlayAgain.addEventListener('click', () => startNewRun(false));
  el.btnGoTitle.addEventListener('click', () => startTitlePreview());
  el.btnResume.addEventListener('click', () => {
    setScreenMode('playing');
    syncActionButtons();
  });
  el.btnPauseRestart.addEventListener('click', () => startNewRun(botPref));
  el.btnPauseTitle.addEventListener('click', () => startTitlePreview());

  el.btnAutofire.addEventListener('click', () => {
    unlockAudio();
    if (!sim) return;
    autoFirePref = !sim.isAutoFire();
    sim.setAutoFire(autoFirePref);
    syncActionButtons();
  });

  el.btnBot.addEventListener('click', () => {
    unlockAudio();
    if (!sim) return;
    botPref = !sim.isBotEnabled();
    sim.setBotEnabled(botPref);
    if (!botPref) {
      sim.setFiring(mouseDownLeft);
      syncKeyboardMovement();
    }
    syncActionButtons();
  });

  el.btnPause.addEventListener('click', () => {
    if (screenMode === 'playing') setScreenMode('paused');
    else if (screenMode === 'paused') setScreenMode('playing');
    syncActionButtons();
  });

  el.btnMute.addEventListener('click', () => {
    unlockAudio();
    if (synth) synth.setMuted(!synth.isMuted());
    syncActionButtons();
  });

  el.btnRestart.addEventListener('click', () => startNewRun(botPref));

  // Responsive resize without wiping active run!
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      const w = Math.max(320, window.innerWidth);
      const h = Math.max(320, window.innerHeight);
      if (currentConfig) {
        currentConfig.width = w;
        currentConfig.height = h;
      }
      resizeCanvas(w, h);
      if (sim) {
        sim.resize(w, h);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sim.render(ctx);
      }
    }, 80);
  });

  // Boot title screen with live preview
  startTitlePreview();
  ready = true;

  let lastMs = performance.now();
  function frameLoop(nowMs) {
    const dt = Math.min(0.05, Math.max(0, (nowMs - lastMs) / 1000));
    lastMs = nowMs;

    if (sim && dt > 0) {
      if (screenMode === 'start') {
        // Keep animated demo running behind title screen
        sim.step(dt);
        simTimeSec += dt;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sim.render(ctx);
      } else if (screenMode === 'playing') {
        syncKeyboardMovement();
        sim.step(dt);
        simTimeSec += dt;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        sim.render(ctx);
        updateLiveHud(false);
      }
    }

    window.requestAnimationFrame(frameLoop);
  }

  window.requestAnimationFrame(frameLoop);
}

bootstrap();
