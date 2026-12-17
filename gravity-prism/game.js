import {
  clamp,
  easeOutBack,
  easeOutCubic,
  hexToRgba,
  getLayoutMetrics,
  drawNeonBackground,
  drawTopHud,
  drawMetricPills,
  drawBottomBadge,
  drawCenterBanner,
  drawRoundedRect,
  mountGame,
} from '../shared/engine.js';
import { createUltraRuntime, preloadUltraAssets } from './ultra-runtime.js';

const PRISM_PALETTE = [
  '#00f5ff', // Electric Cyan
  '#ff2bd6', // Hot Magenta
  '#ffb800', // Solar Gold
  '#8b5cf6', // Ultraviolet
  '#10f9a0', // Neon Emerald
  '#38bdf8', // Sky Laser
  '#ff5c8a', // Plasma Rose
];

// Uplifting cyber-pentatonic progression (C minor pentatonic + octave shimmer)
const MELODY_NOTES = [
  60, 63, 67, 70, 72, 75, 79, 82,
  79, 75, 72, 70, 67, 70, 72, 75,
  65, 68, 72, 75, 77, 80, 84, 80,
  67, 70, 74, 79, 82, 86, 84, 79,
];

const SHIELD_CHORDS = [
  { bass: 48, notes: [60, 67, 72, 75] }, // Cm
  { bass: 44, notes: [63, 68, 72, 79] }, // Ab
  { bass: 46, notes: [65, 70, 74, 82] }, // Bb
  { bass: 50, notes: [67, 74, 79, 86] }, // Gm7
  { bass: 48, notes: [60, 67, 72, 79, 84] }, // Finale Cm9
];

const DEFAULT_CONFIG = {
  gameId: 'gravity-prism',
  seed: 20261216,
  durationSec: 48,
  title: '1 Orb → 64 Laser Orbs! Can It Shatter The Prism Core?',
  subtitle: 'Nano Banana 3 Art · Lyria 4 Beat-Sync · Veo 3.1 · NotebookLM Mods',
  params: {
    maxOrbs: 64,
    shieldCount: 5,
    gravity: 390,
    surgeStartRatio: 0.64,
    splitterCount: 3,
    bumperRows: 3,
  },
};

function drawRegularPolygon(ctx, cx, cy, radius, sides, rotation = 0) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rotation + (i * Math.PI * 2) / sides;
    const x = cx + Math.cos(a) * radius;
    const y = cy + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

// Preload real Nano Banana 3 game sprites & backdrop BEFORE registering harness so frame 0 is crisp!
const preloadedUltra = await preloadUltraAssets();
const isCaptureMode = new URLSearchParams(window.location.search).get('capture') === '1';
const ultra = createUltraRuntime({
  manifest: preloadedUltra.manifest,
  sprites: preloadedUltra.sprites,
  isCapture: isCaptureMode,
});

export function createGravityPrismSpec() {
  return {
    id: 'gravity-prism',
    name: 'Neon Prism Breaker (Ultra Edition)',
    startPausedInteractive: true,
    manualEndLoop: true,
    defaultConfig: DEFAULT_CONFIG,

    createInstance(config, rng, emitNote) {
      ultra.hideRunOutcome();
      const width = config.width;
      const height = config.height;
      const durationSec = config.durationSec || 48;
      const params = { ...DEFAULT_CONFIG.params, ...(config.params || {}) };
      const layout = getLayoutMetrics(width, height, true);
      const scale = layout.scale;
      const isPortrait = height > width;
      const isWide = !isPortrait && width / height >= 1.35;

      // Chamber bounds: leave symmetrical flank space for HUD cards in 16:9
      const sideInset = isWide ? Math.round(184 * scale) : Math.round(14 * scale);
      const chamberX = layout.playArea.x + sideInset;
      const chamberW = Math.max(220 * scale, layout.playArea.width - sideInset * 2);
      const chamberY = layout.playArea.y + (isPortrait ? 6 * scale : 2 * scale);
      const chamberH = Math.max(240 * scale, layout.playArea.height - (isPortrait ? 12 * scale : 6 * scale));
      const chamberCx = chamberX + chamberW * 0.5;

      const baseMaxOrbs = clamp(Math.round(params.maxOrbs || 64), 8, 96);
      const getEffectiveMaxOrbs = () => (ultra.state.modifiers.triSplitters ? Math.max(81, baseMaxOrbs) : baseMaxOrbs);
      const shieldCount = clamp(Math.round(params.shieldCount || 5), 3, 7);
      const gravity = (params.gravity || 390) * scale;
      const surgeStartSec = durationSec * clamp(params.surgeStartRatio || 0.64, 0.45, 0.8);
      const BAR_124_BPM_SEC = (4 * 60) / 124; // 1.9355s per 4-beat bar for NotebookLM Rule #2

      // Core positioned cleanly in lower-center of chamber
      const coreX = chamberCx;
      const coreY = chamberY + chamberH * (isPortrait ? 0.81 : 0.78);
      const coreBaseRadius = Math.min(chamberW, chamberH) * (isPortrait ? 0.145 : 0.165);

      // Calibrate total shield HP so shields shatter steadily across the episode with a dramatic climax at ~86-94%
      const shieldBaseHps = [];
      for (let i = 0; i < shieldCount; i++) {
        const base = Math.round(95 + Math.pow(i + 1, 2.55) * 62 * (durationSec / 48));
        shieldBaseHps.push(base);
      }

      const shields = shieldBaseHps.map((hp, idx) => ({
        index: idx,
        maxHp: hp,
        hp,
        radius: coreBaseRadius * (1.58 - idx * 0.14),
        sides: 6 + (idx % 2) * 2,
        rotation: rng.range(0, Math.PI * 2),
        rotSpeed: (idx % 2 === 0 ? 1 : -1) * (0.42 + idx * 0.14),
        color: PRISM_PALETTE[idx % PRISM_PALETTE.length],
        broken: false,
        flash: 0,
      }));
      let activeShieldIdx = 0;
      let coreShattered = false;
      let coreShatteredAtSec = null;
      let corePulse = 0;

      // Build rotating hexagonal crystal bumpers in 3 balanced pachinko tiers
      const bumpers = [];
      const bumperRadius = Math.max(16 * scale, Math.min(chamberW, chamberH) * 0.046);
      const tierConfigs = isPortrait
        ? [
            { yFrac: 0.22, cols: 3, spread: 0.62 },
            { yFrac: 0.39, cols: 4, spread: 0.78 },
            { yFrac: 0.56, cols: 3, spread: 0.66 },
          ]
        : [
            { yFrac: 0.23, cols: 4, spread: 0.68 },
            { yFrac: 0.41, cols: 5, spread: 0.82 },
            { yFrac: 0.57, cols: 4, spread: 0.68 },
          ];

      let bumperCounter = 0;
      for (let rowIdx = 0; rowIdx < tierConfigs.length; rowIdx++) {
        const tier = tierConfigs[rowIdx];
        const y = chamberY + chamberH * tier.yFrac;
        const usableW = chamberW * tier.spread;
        for (let c = 0; c < tier.cols; c++) {
          const frac = tier.cols === 1 ? 0.5 : c / (tier.cols - 1);
          const x = chamberCx - usableW * 0.5 + usableW * frac;
          bumpers.push({
            id: bumperCounter,
            x,
            y,
            radius: bumperRadius * (rowIdx === 1 ? 1.05 : 0.94),
            sides: 6,
            rotation: rng.range(0, Math.PI),
            rotSpeed: ((rowIdx + c) % 2 === 0 ? 1 : -1) * rng.range(0.55, 1.05),
            color: PRISM_PALETTE[bumperCounter % PRISM_PALETTE.length],
            flash: 0,
            hits: 0,
            isPlayerPlaced: false,
          });
          bumperCounter += 1;
        }
      }

      // Build moving Prism Splitter Portals (×2 default, upgrades to ×3 Tri-Splitters with NotebookLM Rule #1)
      const splitters = [];
      const gateHalfW = Math.max(30 * scale, chamberW * (isPortrait ? 0.115 : 0.095));
      const gateYFracs = [0.31, 0.49];
      if ((params.splitterCount || 3) >= 3) {
        gateYFracs.push(0.15);
      }
      gateYFracs.forEach((yFrac, idx) => {
        const travel = chamberW * (idx === 2 ? 0.24 : 0.31);
        splitters.push({
          id: idx,
          baseX: chamberCx,
          x: chamberCx + (idx === 0 ? -travel * 0.45 : idx === 1 ? travel * 0.45 : 0),
          y: chamberY + chamberH * yFrac,
          halfW: gateHalfW,
          halfH: 13 * scale,
          travel,
          speed: (idx % 2 === 0 ? 1 : -1) * (0.75 + idx * 0.22),
          phase: rng.range(0, Math.PI * 2),
          color: idx === 0 ? '#00f5ff' : idx === 1 ? '#ff2bd6' : '#ffb800',
          flash: 0,
          splits: 0,
        });
      });

      // Entities & VFX collections
      const orbs = [];
      const laserArcs = [];
      const particles = [];
      const shards = [];
      const shockwaves = [];
      const popups = [];
      const playerBumpers = [];

      const emitterX = chamberCx;
      const emitterY = chamberY + 26 * scale;
      const baseOrbRadius = Math.max(6.5 * scale, Math.min(chamberW, chamberH) * 0.0155);

      let elapsedSec = 0;
      let totalBounces = 0;
      let totalSplits = 0;
      let totalLaserArcs = 0;
      let notesPlayed = 0;
      let melodyIdx = 0;
      let score = 0;
      let maxOrbsSeen = 1;
      let shieldsBroken = 0;
      let surgeTriggered = false;
      let lastNoteSec = -1;
      let lastChordSec = -1;
      let shakeMag = 0;
      let bgPulse = 0;
      let bannerState = null;
      let bannerTimeoutSec = 0;
      let finaleBannerLocked = false;
      let orbIdCounter = 1;
      let fireworkTimer = 0;
      let dripSpawnTimer = 0;
      let outcomeShown = false;
      const MAX_PLAYER_REDIRECTORS = 5;

      // NotebookLM Modifier runtime trackers
      let gravityDir = 1;
      let lastFlipBar = 0;
      let flipFlash = 0;
      let vortexChainTimer = 0;

      function createOrb(x, y, vx, vy, color, hyper = false, chargeLevel = 0) {
        return {
          id: orbIdCounter++,
          x,
          y,
          vx,
          vy,
          radius: baseOrbRadius * (hyper ? 1.15 : 1.0),
          color: color || PRISM_PALETTE[orbIdCounter % PRISM_PALETTE.length],
          hyper,
          chargeLevel: hyper ? 2 : chargeLevel,
          splitCooldown: 0.55,
          coreCooldown: 0.14,
          trail: [{ x, y }],
          flash: 1,
        };
      }

      // Drop the first glowing Master Orb aimed cleanly toward the top ×2 Prism Gate so causality is instant!
      const topGate = splitters[splitters.length - 1] || splitters[0];
      const aimDx = topGate ? clamp(topGate.x - emitterX, -110 * scale, 110 * scale) : 45 * scale;
      orbs.push(createOrb(emitterX, emitterY + 12 * scale, aimDx * 1.15, 170 * scale, '#00f5ff', false, 1));

      function spawnParticles(x, y, color, count, minSpd, maxSpd, minLife = 0.25, maxLife = 0.65) {
        const cap = 260;
        for (let i = 0; i < count; i++) {
          if (particles.length >= cap) particles.shift();
          const ang = rng.range(0, Math.PI * 2);
          const spd = rng.range(minSpd, maxSpd) * scale;
          const life = rng.range(minLife, maxLife);
          particles.push({
            x,
            y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            size: rng.range(2.2, 5.2) * scale,
            color,
            life,
            maxLife: life,
          });
        }
      }

      function spawnShards(x, y, radius, color, count = 20) {
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2 + rng.range(-0.15, 0.15);
          const spd = rng.range(110, 340) * scale;
          const life = rng.range(0.55, 1.15);
          shards.push({
            x: x + Math.cos(ang) * radius,
            y: y + Math.sin(ang) * radius,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd - 40 * scale,
            angle: ang,
            vAngle: rng.range(-9, 9),
            length: rng.range(12, 26) * scale,
            color,
            life,
            maxLife: life,
          });
        }
      }

      function spawnShockwave(x, y, startR, maxR, color, life = 0.36, lineWidth = 2.6) {
        shockwaves.push({
          x,
          y,
          radius: startR,
          maxRadius: maxR,
          color,
          life,
          age: 0,
          lineWidth: lineWidth * scale,
        });
      }

      function spawnPopup(x, y, text, color, big = false) {
        if (popups.length > 14) popups.shift();
        popups.push({
          x: clamp(x, chamberX + 46 * scale, chamberX + chamberW - 46 * scale),
          y: clamp(y, chamberY + 26 * scale, chamberY + chamberH - 26 * scale),
          vy: (big ? -46 : -34) * scale,
          text,
          color,
          big,
          age: 0,
          life: big ? 1.15 : 0.78,
        });
      }

      function spawnLaserArc(x1, y1, x2, y2, color, widthPx = 2.6) {
        if (laserArcs.length > 56) laserArcs.shift();
        totalLaserArcs += 1;
        laserArcs.push({
          x1,
          y1,
          x2,
          y2,
          color,
          width: widthPx * scale,
          age: 0,
          life: 0.24,
          jitter: rng.range(-18, 18) * scale,
        });
      }

      function playMusicalHit(currentT, instrument = 'pluck', velocity = 0.7, octaveShift = 0) {
        if (currentT - lastNoteSec < 0.042) return;
        lastNoteSec = currentT;
        const baseMidi = MELODY_NOTES[melodyIdx % MELODY_NOTES.length];
        melodyIdx += 1;
        notesPlayed += 1;
        const overclockPitch = ultra.state.modifiers.hyperOverclock ? shieldsBroken * 2 : 0;
        emitNote({
          timeSec: currentT,
          midi: clamp(baseMidi + octaveShift + overclockPitch, 48, 96),
          durationSec: instrument === 'bell' ? 0.34 : 0.19,
          velocity,
          instrument,
        });
      }

      function playChordBurst(currentT, chordIdx) {
        if (currentT - lastChordSec < 0.22) return;
        lastChordSec = currentT;
        const chord = SHIELD_CHORDS[chordIdx % SHIELD_CHORDS.length];
        emitNote({
          timeSec: currentT,
          midi: chord.bass,
          durationSec: 0.62,
          velocity: 0.88,
          instrument: 'bass',
        });
        chord.notes.forEach((midi, idx) => {
          notesPlayed += 1;
          emitNote({
            timeSec: currentT + idx * 0.045,
            midi,
            durationSec: 0.48,
            velocity: 0.78,
            instrument: 'bell',
          });
        });
      }

      function showBanner(headline, subline, accentColor, secondaryColor, holdSec = 2.0, lock = false) {
        if (finaleBannerLocked && !lock) return;
        bannerState = {
          headline,
          subline,
          accentColor,
          secondaryColor,
          startSec: elapsedSec,
        };
        bannerTimeoutSec = lock ? Infinity : elapsedSec + holdSec;
        if (lock) finaleBannerLocked = true;
      }

      function damageCore(amount, hitX, hitY, color, currentT) {
        if (coreShattered) {
          score += Math.round(amount * 15);
          return;
        }
        const sh = shields[activeShieldIdx];
        if (!sh) return;

        const lateRatio = clamp((elapsedSec - surgeStartSec) / Math.max(1, durationSec - surgeStartSec), 0, 1);
        const finalPush = elapsedSec >= durationSec * 0.84 ? 1.8 : 1.0;
        const surgeBoost = (surgeTriggered ? 1.35 + lateRatio * 1.65 : 0.92) * finalPush;
        const finalDmg = amount * surgeBoost;

        sh.hp -= finalDmg;
        sh.flash = 1;
        corePulse = 1;
        score += Math.round(finalDmg * 25);

        if (sh.hp <= 0) {
          sh.hp = 0;
          sh.broken = true;
          shieldsBroken += 1;
          shakeMag = Math.max(shakeMag, 9.5 * scale);
          bgPulse = 1;

          spawnShards(coreX, coreY, sh.radius, sh.color, 26);
          spawnParticles(coreX, coreY, sh.color, 34, 90, 340, 0.35, 0.9);
          spawnShockwave(coreX, coreY, sh.radius * 0.7, sh.radius * 2.7, sh.color, 0.52, 4.2);
          playChordBurst(currentT, activeShieldIdx);

          if (ultra.state.modifiers.hyperOverclock) {
            spawnPopup(coreX, coreY - sh.radius - 34 * scale, `⚡ OVERCLOCK +${shieldsBroken * 8}%`, '#ffb800', false);
          }

          activeShieldIdx += 1;
          if (activeShieldIdx >= shields.length) {
            coreShattered = true;
            coreShatteredAtSec = currentT;
            shakeMag = 15 * scale;
            score += 5000;
            PRISM_PALETTE.forEach((col, i) => {
              spawnShards(coreX, coreY, coreBaseRadius * (0.6 + i * 0.12), col, 14);
              spawnShockwave(coreX, coreY, 12 * scale, coreBaseRadius * (2.6 + i * 0.45), col, 0.65 + i * 0.08, 3.6);
            });
            spawnPopup(coreX, coreY - 24 * scale, 'CORE SHATTERED!', '#ffe97d', true);
            const isNearEnd = durationSec - elapsedSec <= 5.5;
            showBanner(
              'PRISM CORE SHATTERED!',
              `${maxOrbsSeen} Laser Orbs • ${totalSplits} Splits • ${score.toLocaleString('en-US')} PTS`,
              '#00f5ff',
              '#ffb800',
              isNearEnd ? Infinity : 2.6,
              isNearEnd
            );
            if (!isCaptureMode && !outcomeShown) {
              outcomeShown = true;
              const clearSec = elapsedSec;
              const rank = clearSec < 40 ? 'S' : 'A';
              setTimeout(() => {
                ultra.showRunOutcome({
                  victory: true,
                  rank,
                  clearSec,
                  shieldsBroken,
                  totalShields: shieldCount,
                  maxOrbs: maxOrbsSeen,
                  totalSplits,
                  score,
                  seed: config.seed,
                });
              }, 1100);
            }
          } else {
            spawnPopup(
              coreX,
              coreY - sh.radius - 10 * scale,
              `PHASE ${shieldsBroken + 1}/5 — SHIELD BROKEN!`,
              sh.color,
              true
            );
          }
        } else {
          spawnParticles(hitX, hitY, color, 6, 60, 190, 0.18, 0.42);
          playMusicalHit(currentT, 'pluck', 0.66, 0);
        }
      }

      // Live feedback popup when user toggles NotebookLM modifiers in the Ultra Drawer
      ultra.onModifierChange((modId, enabled) => {
        const names = {
          triSplitters: '×3 TRI-SPLITTERS (81 ORBS)',
          gravityFlip: '124 BPM GRAVITY FLIP',
          hyperOverclock: 'HYPER OVERCLOCK (+8%/SHIELD)',
          laserVortex: 'LASER VORTEX SLINGSHOT',
        };
        if (!enabled && modId === 'gravityFlip') gravityDir = 1;
        spawnPopup(
          chamberCx,
          chamberY + chamberH * 0.34,
          `${enabled ? '✦ ON:' : '○ OFF:'} ${names[modId] || modId}`,
          enabled ? '#00f5ff' : '#94a3b8',
          true
        );
      });

      function stepSub(subDt, currentT) {
        const mods = ultra.state.modifiers;
        const maxOrbs = getEffectiveMaxOrbs();
        const overclockMul = mods.hyperOverclock ? Math.pow(1.08, shieldsBroken) : 1.0;

        // NotebookLM Rule #2: 124 BPM Gravity Flip on every 4-beat bar drop
        if (mods.gravityFlip) {
          const barIdx = Math.floor(currentT / BAR_124_BPM_SEC);
          if (barIdx > lastFlipBar) {
            lastFlipBar = barIdx;
            gravityDir *= -1;
            flipFlash = 1;
            bgPulse = Math.max(bgPulse, 0.55);
            spawnPopup(chamberCx, chamberY + 62 * scale, gravityDir < 0 ? '▲ ANTI-GRAVITY!' : '▼ GRAVITY DROP!', '#ff2bd6', false);
            emitNote({ timeSec: currentT, midi: gravityDir < 0 ? 48 : 43, durationSec: 0.45, velocity: 0.85, instrument: 'bass' });
          }
        } else {
          gravityDir = 1;
        }

        // Animate rotating crystal bumpers
        const allBumpers = [...bumpers, ...playerBumpers];
        for (const b of allBumpers) {
          b.rotation += b.rotSpeed * (1 + b.flash * 1.4) * overclockMul * subDt;
          b.flash = Math.max(0, b.flash - subDt * 3.8);
        }

        // Animate shields
        for (const s of shields) {
          s.rotation += s.rotSpeed * (surgeTriggered ? 1.55 : 1) * overclockMul * subDt;
          s.flash = Math.max(0, s.flash - subDt * 4.5);
        }

        // Animate moving Prism Splitter Portals
        for (const gate of splitters) {
          gate.phase += gate.speed * (surgeTriggered ? 1.3 : 1) * subDt;
          gate.x = gate.baseX + Math.sin(gate.phase) * gate.travel;
          gate.flash = Math.max(0, gate.flash - subDt * 3.6);
        }

        const minX = chamberX + baseOrbRadius + 4 * scale;
        const maxX = chamberX + chamberW - baseOrbRadius - 4 * scale;
        const minY = chamberY + baseOrbRadius + 4 * scale;
        const maxY = chamberY + chamberH - baseOrbRadius - 4 * scale;
        const activeShield = activeShieldIdx < shields.length ? shields[activeShieldIdx] : null;
        const coreHitRadius = activeShield ? activeShield.radius : coreBaseRadius * 0.55;
        const vortexOuterR = coreBaseRadius * 3.1;

        const newOrbs = [];

        for (let i = 0; i < orbs.length; i++) {
          const orb = orbs[i];
          orb.splitCooldown = Math.max(0, orb.splitCooldown - subDt);
          orb.coreCooldown = Math.max(0, orb.coreCooldown - subDt);
          orb.flash = Math.max(0, orb.flash - subDt * 3.2);

          // Gravity (supports NotebookLM 124 BPM Gravity Flip)
          orb.vy += gravity * gravityDir * subDt;

          // NotebookLM Rule #4: Laser Vortex orbital slingshot field around Core
          if (mods.laserVortex && !coreShattered) {
            const vdx = coreX - orb.x;
            const vdy = coreY - orb.y;
            const vDist = Math.hypot(vdx, vdy) || 1;
            if (vDist < vortexOuterR && vDist > coreHitRadius * 0.9) {
              const pull = (1 - vDist / vortexOuterR) * 440 * scale;
              // Radial inward + tangential swirl -> orbital slingshot!
              const rx = vdx / vDist;
              const ry = vdy / vDist;
              const tx = -ry;
              const ty = rx;
              orb.vx += (rx * pull * 0.45 + tx * pull * 0.95) * subDt;
              orb.vy += (ry * pull * 0.45 + ty * pull * 0.95) * subDt;
            }
          }

          if (surgeTriggered && orb.y > chamberY + chamberH * 0.48 && !coreShattered) {
            const toCoreX = coreX - orb.x;
            const toCoreY = coreY - orb.y;
            const dCore = Math.hypot(toCoreX, toCoreY) || 1;
            orb.vx += (toCoreX / dCore) * 185 * scale * subDt;
            orb.vy += (toCoreY / dCore) * 140 * scale * subDt;
          }

          // Clamp speed (scaled by NotebookLM Rule #3 Hyper Overclock)
          const spd = Math.hypot(orb.vx, orb.vy);
          const maxSpd = (surgeTriggered ? 780 : 660) * scale * overclockMul;
          const minSpd = 210 * scale * overclockMul;
          if (spd > maxSpd) {
            const k = maxSpd / spd;
            orb.vx *= k;
            orb.vy *= k;
          } else if (spd < minSpd && spd > 1) {
            const k = minSpd / spd;
            orb.vx *= k;
            orb.vy *= k;
          }

          orb.x += orb.vx * subDt;
          orb.y += orb.vy * subDt;

          // Chamber walls
          if (orb.x < minX) {
            orb.x = minX;
            orb.vx = Math.abs(orb.vx) * 0.98 + 25 * scale;
            totalBounces += 1;
          } else if (orb.x > maxX) {
            orb.x = maxX;
            orb.vx = -Math.abs(orb.vx) * 0.98 - 25 * scale;
            totalBounces += 1;
          }

          if (orb.y < minY) {
            orb.y = minY;
            orb.vy = Math.abs(orb.vy) * (gravityDir < 0 ? 1.12 : 0.96) + 35 * scale;
            totalBounces += 1;
          } else if (orb.y > maxY) {
            orb.y = maxY;
            orb.vy = -clamp(Math.abs(orb.vy) * 1.18 * overclockMul, 430 * scale, 720 * scale * overclockMul);
            orb.vx += rng.range(-85, 85) * scale;
            totalBounces += 1;
            spawnParticles(orb.x, maxY, orb.color, 4, 40, 140, 0.16, 0.35);
          }

          // Collisions with hexagonal crystal bumpers
          for (let j = 0; j < allBumpers.length; j++) {
            const b = allBumpers[j];
            const dx = orb.x - b.x;
            const dy = orb.y - b.y;
            const minDist = orb.radius + b.radius;
            const distSq = dx * dx + dy * dy;
            if (distSq < minDist * minDist) {
              const dist = Math.sqrt(distSq) || 0.001;
              const nx = dx / dist;
              const ny = dy / dist;
              orb.x = b.x + nx * (minDist + 0.6);
              orb.y = b.y + ny * (minDist + 0.6);

              const vn = orb.vx * nx + orb.vy * ny;
              if (vn < 0) {
                orb.vx -= 2 * vn * nx;
                orb.vy -= 2 * vn * ny;
              }
              const postSpd = Math.hypot(orb.vx, orb.vy);
              const targetSpd = clamp(postSpd * (1.045 * overclockMul), 290 * scale, maxSpd);
              if (postSpd > 0.1) {
                orb.vx = (orb.vx / postSpd) * targetSpd;
                orb.vy = (orb.vy / postSpd) * targetSpd;
              }

              b.flash = 1;
              b.hits += 1;
              orb.color = b.color;
              orb.flash = 0.85;
              totalBounces += 1;

              // Clear causal gameplay logic:
              // - Player-placed Crystal Redirectors SUPERCHARGE any orb (chargeLevel = 2) and fire aimed laser beams!
              // - Charged orbs hitting Crystal Hex Bumpers fire refracted laser arcs straight into the Mega Core!
              if (b.isPlayerPlaced) {
                orb.chargeLevel = 2;
                orb.color = '#ffe97d';
                score += 40;
                if (!coreShattered) {
                  spawnLaserArc(b.x, b.y, coreX, coreY, '#ffe97d', 3.4);
                  damageCore(2.2, b.x, b.y, '#ffe97d', currentT);
                }
              } else {
                score += orb.chargeLevel >= 2 ? 25 : orb.chargeLevel >= 1 ? 15 : 10;
                if (!coreShattered && (orb.hyper || orb.chargeLevel >= 2 || (orb.chargeLevel >= 1 && b.hits % 3 === 0))) {
                  spawnLaserArc(b.x, b.y, coreX, coreY, b.color, orb.chargeLevel >= 2 ? 3.0 : 2.1);
                  damageCore(orb.chargeLevel >= 2 ? 1.55 : 0.75, b.x, b.y, b.color, currentT);
                }
              }

              spawnParticles(b.x + nx * b.radius, b.y + ny * b.radius, b.color, 5, 55, 195, 0.18, 0.42);
              playMusicalHit(currentT, 'pluck', 0.62, orb.chargeLevel >= 2 ? 12 : 0);
              break;
            }
          }

          // Collisions with moving Prism Splitter Portals (×2 default or NotebookLM Rule #1 ×3 Tri-Splitters)
          if (orb.splitCooldown <= 0) {
            const widthMul = (surgeTriggered ? 1.24 : 1.0) * (mods.triSplitters ? 0.75 : 1.0);
            for (let g = 0; g < splitters.length; g++) {
              const gate = splitters[g];
              const effHalfW = gate.halfW * widthMul;
              if (
                Math.abs(orb.x - gate.x) <= effHalfW + orb.radius * 0.6 &&
                Math.abs(orb.y - gate.y) <= gate.halfH + orb.radius * 0.7
              ) {
                orb.splitCooldown = surgeTriggered ? 0.65 : 1.25;
                gate.flash = 1;
                gate.splits += 1;
                totalSplits += 1;

                const currentCount = orbs.length + newOrbs.length;
                if (currentCount < maxOrbs) {
                  const baseAng = Math.atan2(orb.vy, orb.vx);
                  const speed = clamp(Math.hypot(orb.vx, orb.vy) * 1.08, 320 * scale, maxSpd);
                  const extraSpawns = mods.triSplitters ? 2 : 1;
                  const spread = mods.triSplitters ? 0.44 : 0.38;

                  orb.vx = Math.cos(baseAng - spread) * speed;
                  orb.vy = Math.sin(baseAng - spread) * speed;
                  orb.color = gate.color;
                  orb.chargeLevel = Math.max(orb.chargeLevel, 1);
                  orb.flash = 1;

                  for (let k = 0; k < extraSpawns && orbs.length + newOrbs.length < maxOrbs; k++) {
                    const angOffset = extraSpawns === 2 ? (k === 0 ? 0 : spread) : spread;
                    const nextCol = PRISM_PALETTE[(totalSplits + g + k) % PRISM_PALETTE.length];
                    const twin = createOrb(
                      orb.x,
                      orb.y,
                      Math.cos(baseAng + angOffset) * speed,
                      Math.sin(baseAng + angOffset) * speed,
                      nextCol,
                      false,
                      1
                    );
                    twin.splitCooldown = orb.splitCooldown;
                    newOrbs.push(twin);
                  }

                  const newTotal = orbs.length + newOrbs.length;
                  if (newTotal > maxOrbsSeen) maxOrbsSeen = newTotal;

                  score += mods.triSplitters ? 90 : 60;
                  bgPulse = Math.max(bgPulse, 0.35);
                  spawnShockwave(gate.x, gate.y, 8 * scale, 48 * scale, gate.color, 0.3, 2.4);
                  spawnParticles(gate.x, gate.y, gate.color, 10, 75, 230, 0.22, 0.55);
                  playMusicalHit(currentT, 'bell', 0.82, 12);

                  if (newTotal === 2 || newTotal === 3 || newTotal === 9 || newTotal === 16 || newTotal === 32 || newTotal === 64 || newTotal === maxOrbs) {
                    spawnPopup(gate.x, gate.y - 16 * scale, `${newTotal}× ORBS!`, gate.color, newTotal >= 16);
                    shakeMag = Math.max(shakeMag, (newTotal >= 32 ? 6.5 : 3.5) * scale);
                  }
                } else {
                  orb.hyper = true;
                  orb.radius = baseOrbRadius * 1.18;
                  orb.color = '#ffe97d';
                  orb.flash = 1;
                  score += 80;
                  if (!coreShattered) {
                    spawnLaserArc(orb.x, orb.y, coreX, coreY, '#ffe97d', 3.4);
                    damageCore(2.2, orb.x, orb.y, '#ffe97d', currentT);
                  }
                  spawnShockwave(gate.x, gate.y, 6 * scale, 38 * scale, '#ffe97d', 0.25, 2.2);
                }
                break;
              }
            }
          }

          // Collision with Mega Crystal Core & its Shields
          if (orb.coreCooldown <= 0) {
            const cdx = orb.x - coreX;
            const cdy = orb.y - coreY;
            const cMinDist = orb.radius + coreHitRadius;
            const cDistSq = cdx * cdx + cdy * cdy;
            if (cDistSq < cMinDist * cMinDist) {
              const dist = Math.sqrt(cDistSq) || 0.001;
              const nx = cdx / dist;
              const ny = cdy / dist;
              orb.x = coreX + nx * (cMinDist + 1);
              orb.y = coreY + ny * (cMinDist + 1);

              const bounceSpd = clamp(Math.hypot(orb.vx, orb.vy) * 1.12 * overclockMul, 420 * scale, maxSpd);
              const upBiasY = Math.min(ny, -0.58);
              const normLen = Math.hypot(nx, upBiasY) || 1;
              orb.vx = (nx / normLen) * bounceSpd + rng.range(-55, 55) * scale;
              orb.vy = (upBiasY / normLen) * bounceSpd;
              orb.coreCooldown = 0.15;
              totalBounces += 1;

              const hitX = coreX + nx * coreHitRadius;
              const hitY = coreY + ny * coreHitRadius;
              spawnLaserArc(hitX, hitY, orb.x, orb.y, orb.color, 2.5);
              damageCore(orb.hyper ? 2.4 : 1.15, hitX, hitY, orb.color, currentT);
            }
          }
        }

        if (newOrbs.length > 0) {
          orbs.push(...newOrbs);
        }
      }

      function step(dt) {
        const substeps = Math.max(4, Math.ceil(dt * 180));
        const subDt = dt / substeps;
        for (let s = 0; s < substeps; s++) {
          stepSub(subDt, elapsedSec + s * subDt);
        }
        elapsedSec += dt;

        const maxOrbs = getEffectiveMaxOrbs();

        // NotebookLM Rule #4: Periodic orb-to-orb chaining laser arcs in Laser Vortex mode
        if (ultra.state.modifiers.laserVortex && !coreShattered && orbs.length >= 2) {
          vortexChainTimer += dt;
          if (vortexChainTimer >= 0.18) {
            vortexChainTimer = 0;
            const proxSq = Math.pow(115 * scale, 2);
            let chains = 0;
            for (let a = 0; a < orbs.length && chains < 4; a++) {
              for (let b = a + 1; b < orbs.length && chains < 4; b++) {
                const dx = orbs[a].x - orbs[b].x;
                const dy = orbs[a].y - orbs[b].y;
                if (dx * dx + dy * dy < proxSq) {
                  spawnLaserArc(orbs[a].x, orbs[a].y, orbs[b].x, orbs[b].y, '#8b5cf6', 2.4);
                  damageCore(0.45, orbs[a].x, orbs[a].y, '#8b5cf6', elapsedSec);
                  chains += 1;
                }
              }
            }
          }
        }

        // Logical Phase 4 Overdrive trigger: activates when Shield 3 shatters OR at 64% timer fallback
        if (!surgeTriggered && (shieldsBroken >= 3 || elapsedSec >= surgeStartSec)) {
          surgeTriggered = true;
          shakeMag = 8.5 * scale;
          bgPulse = 1;
          playChordBurst(elapsedSec, 3);
          showBanner(
            '⚡ PHASE 4: PRISM OVERDRIVE!',
            'Wide Prism Gates + Homing Laser Surge',
            '#ff2bd6',
            '#00f5ff',
            2.1,
            false
          );
          for (let k = 0; k < 4 && orbs.length < maxOrbs; k++) {
            const ang = Math.PI * 0.32 + (k / 3) * Math.PI * 0.36;
            orbs.push(
              createOrb(
                emitterX,
                emitterY + 10 * scale,
                Math.cos(ang) * 320 * scale,
                Math.sin(ang) * 320 * scale,
                PRISM_PALETTE[k % PRISM_PALETTE.length],
                true
              )
            );
            if (orbs.length > maxOrbsSeen) maxOrbsSeen = orbs.length;
          }
        }

        dripSpawnTimer += dt;
        if (dripSpawnTimer >= 2.2 && orbs.length < maxOrbs && (orbs.length < 16 || surgeTriggered)) {
          dripSpawnTimer = 0;
          const vx = rng.range(-180, 180) * scale;
          orbs.push(createOrb(emitterX, emitterY + 8 * scale, vx, 190 * scale, PRISM_PALETTE[orbs.length % PRISM_PALETTE.length], surgeTriggered));
          if (orbs.length > maxOrbsSeen) maxOrbsSeen = orbs.length;
        }

        if (coreShattered) {
          fireworkTimer += dt;
          if (fireworkTimer >= 0.36) {
            fireworkTimer = 0;
            const fx = chamberX + rng.range(0.14, 0.86) * chamberW;
            const fy = chamberY + rng.range(0.16, 0.78) * chamberH;
            const col = PRISM_PALETTE[rng.int(0, PRISM_PALETTE.length - 1)];
            spawnParticles(fx, fy, col, 18, 70, 230, 0.32, 0.78);
            spawnShockwave(fx, fy, 6 * scale, 64 * scale, col, 0.42, 2.3);
          }
        }

        const maxTrailLen = orbs.length > 36 ? 7 : orbs.length > 16 ? 10 : 16;
        for (const orb of orbs) {
          orb.trail.push({ x: orb.x, y: orb.y });
          while (orb.trail.length > maxTrailLen) orb.trail.shift();
        }

        for (let i = laserArcs.length - 1; i >= 0; i--) {
          laserArcs[i].age += dt;
          if (laserArcs[i].age >= laserArcs[i].life) laserArcs.splice(i, 1);
        }

        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= Math.pow(0.16, dt);
          p.vy *= Math.pow(0.16, dt);
          p.life -= dt;
          if (p.life <= 0) particles.splice(i, 1);
        }

        for (let i = shards.length - 1; i >= 0; i--) {
          const sh = shards[i];
          sh.x += sh.vx * dt;
          sh.y += sh.vy * dt;
          sh.vy += 180 * scale * dt;
          sh.angle += sh.vAngle * dt;
          sh.life -= dt;
          if (sh.life <= 0) shards.splice(i, 1);
        }

        for (let i = shockwaves.length - 1; i >= 0; i--) {
          shockwaves[i].age += dt;
          if (shockwaves[i].age >= shockwaves[i].life) shockwaves.splice(i, 1);
        }

        for (let i = popups.length - 1; i >= 0; i--) {
          const pop = popups[i];
          pop.y += pop.vy * dt;
          pop.age += dt;
          if (pop.age >= pop.life) popups.splice(i, 1);
        }

        if (bannerState && !finaleBannerLocked && elapsedSec >= bannerTimeoutSec) {
          bannerState = null;
        }

        if (!finaleBannerLocked && elapsedSec >= durationSec - 1.9) {
          showBanner(
            coreShattered ? 'PRISM CORE SHATTERED!' : `${maxOrbsSeen} LASER ORBS UNLEASHED!`,
            `${shieldsBroken}/${shieldCount} Shields Broken • ${totalSplits} Splits • ${score.toLocaleString('en-US')} PTS`,
            '#00f5ff',
            coreShattered ? '#ffb800' : '#ff2bd6',
            Infinity,
            true
          );
        }

        if (!isCaptureMode && !outcomeShown && elapsedSec >= durationSec) {
          outcomeShown = true;
          ultra.showRunOutcome({
            victory: coreShattered,
            rank: coreShattered ? 'A' : 'B',
            clearSec: coreShatteredAtSec ?? durationSec,
            shieldsBroken,
            totalShields: shieldCount,
            maxOrbs: maxOrbsSeen,
            totalSplits,
            score,
            seed: config.seed,
          });
        }

        shakeMag *= Math.pow(0.004, dt);
        if (shakeMag < 0.15) shakeMag = 0;
        bgPulse = Math.max(0, bgPulse - dt * 2.3);
        corePulse = Math.max(0, corePulse - dt * 4.2);
        flipFlash = Math.max(0, flipFlash - dt * 2.5);
      }

      function drawRightShieldTracker(ctx, audioEnergy) {
        if (!isWide) return;
        const panelW = Math.round(154 * scale);
        const rowH = Math.round(40 * scale);
        const pad = Math.round(14 * scale);
        const panelH = shieldCount * rowH + pad * 2 + 70 * scale;
        const x = width - layout.padX - panelW;
        const y = Math.round((height - panelH) * 0.5);

        ctx.save();
        drawRoundedRect(ctx, x, y, panelW, panelH, 16 * scale);
        ctx.fillStyle = 'rgba(8, 13, 30, 0.78)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(130, 175, 255, 0.34)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.font = `800 ${Math.round(10.5 * scale)}px "Inter", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(195, 215, 248, 0.92)';
        ctx.fillText('PRISM CORE SHIELDS', x + panelW * 0.5, y + 20 * scale);

        for (let i = 0; i < shields.length; i++) {
          const s = shields[i];
          const ry = y + 38 * scale + i * rowH;
          const isCurrent = i === activeShieldIdx && !coreShattered;
          const pct = clamp(s.hp / s.maxHp, 0, 1);

          drawRoundedRect(ctx, x + 12 * scale, ry, panelW - 24 * scale, rowH - 8 * scale, 9 * scale);
          ctx.fillStyle = s.broken
            ? hexToRgba(s.color, 0.12)
            : isCurrent
              ? hexToRgba(s.color, 0.22)
              : 'rgba(255, 255, 255, 0.04)';
          ctx.fill();
          ctx.strokeStyle = isCurrent ? s.color : hexToRgba(s.color, s.broken ? 0.25 : 0.35);
          ctx.lineWidth = isCurrent ? 1.8 : 1;
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.font = `800 ${Math.round(10.5 * scale)}px "JetBrains Mono", monospace`;
          ctx.fillStyle = s.broken ? hexToRgba(s.color, 0.65) : '#ffffff';
          ctx.fillText(`S${i + 1}`, x + 20 * scale, ry + 11 * scale);

          ctx.textAlign = 'right';
          ctx.font = `800 ${Math.round(9.5 * scale)}px "Inter", sans-serif`;
          ctx.fillStyle = s.broken ? '#10f9a0' : isCurrent ? s.color : 'rgba(175, 196, 232, 0.72)';
          ctx.fillText(
            s.broken ? 'SHATTERED' : `${Math.ceil(pct * 100)}%`,
            x + panelW - 18 * scale,
            ry + 11 * scale
          );

          const bx = x + 20 * scale;
          const by = ry + 21 * scale;
          const bw = panelW - 40 * scale;
          const bh = 5 * scale;
          drawRoundedRect(ctx, bx, by, bw, bh, bh * 0.5);
          ctx.fillStyle = 'rgba(255,255,255,0.1)';
          ctx.fill();
          if (pct > 0) {
            drawRoundedRect(ctx, bx, by, Math.max(bh, bw * pct), bh, bh * 0.5);
            ctx.fillStyle = s.color;
            ctx.fill();
          }
        }

        // Lyria 4 + Ultra Live Indicator inside side tracker
        const footerY = y + panelH - 36 * scale;
        ctx.textAlign = 'center';
        ctx.font = `800 ${Math.round(10.5 * scale)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = surgeTriggered ? '#ff2bd6' : '#00f5ff';
        ctx.fillText(
          surgeTriggered ? '⚡ OVERDRIVE ON' : `SPLITS: ${totalSplits}`,
          x + panelW * 0.5,
          footerY
        );

        ctx.font = `700 ${Math.round(9 * scale)}px "Inter", sans-serif`;
        ctx.fillStyle = audioEnergy.playing ? '#ffe07d' : 'rgba(162, 188, 232, 0.8)';
        ctx.fillText(
          audioEnergy.playing ? '♫ LYRIA 4 BEAT-SYNC' : '✦ NANO BANANA 3 ART',
          x + panelW * 0.5,
          footerY + 17 * scale
        );
        ctx.restore();
      }

      function render(ctx, meta = {}) {
        const isCapture = Boolean(meta.isCapture);
        const activeShield = activeShieldIdx < shields.length ? shields[activeShieldIdx] : null;
        const accentColor = coreShattered ? '#ffb800' : activeShield ? activeShield.color : '#00f5ff';
        const audioEnergy = ultra.getAudioEnergy();
        const beatBoost = audioEnergy.bass * 0.9;
        const useNB = ultra.state.useNanoBananaArt;
        const { backdrop, coreSprite, bumperSprite } = ultra.sprites;

        const shakeX = shakeMag > 0 ? Math.sin(elapsedSec * 93.7) * shakeMag : 0;
        const shakeY = shakeMag > 0 ? Math.cos(elapsedSec * 79.3) * shakeMag : 0;

        drawNeonBackground(ctx, width, height, elapsedSec, {
          accentColor,
          secondaryColor: surgeTriggered ? '#ffb800' : '#ff2bd6',
          pulse: clamp(bgPulse + beatBoost * 0.45, 0, 1.3),
        });

        ctx.save();
        ctx.translate(shakeX, shakeY);

        // Glowing Chamber Frame + Nano Banana 3 Cybernetic Chamber Backdrop
        ctx.save();
        drawRoundedRect(ctx, chamberX, chamberY, chamberW, chamberH, 20 * scale);
        ctx.fillStyle = 'rgba(4, 8, 22, 0.72)';
        ctx.fill();
        if (useNB && backdrop) {
          ctx.save();
          ctx.clip();
          const imgRatio = backdrop.width / backdrop.height;
          const boxRatio = chamberW / chamberH;
          let dw = chamberW;
          let dh = chamberH;
          if (imgRatio > boxRatio) {
            dh = chamberH * 1.08;
            dw = dh * imgRatio;
          } else {
            dw = chamberW * 1.08;
            dh = dw / imgRatio;
          }
          const driftX = Math.sin(elapsedSec * 0.4) * 14 * scale;
          const driftY = Math.cos(elapsedSec * 0.3) * 10 * scale;
          ctx.globalAlpha = clamp(0.27 + beatBoost * 0.16 + bgPulse * 0.1, 0.22, 0.5);
          ctx.drawImage(
            backdrop,
            chamberX + (chamberW - dw) * 0.5 + driftX,
            chamberY + (chamberH - dh) * 0.5 + driftY,
            dw,
            dh
          );
          // Subtle dark readability veil so orbs & laser arcs stay ultra-crisp
          ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(4, 7, 20, 0.42)';
          ctx.fillRect(chamberX, chamberY, chamberW, chamberH);
          ctx.restore();
        }
        ctx.restore();

        // Chamber glowing border
        drawRoundedRect(ctx, chamberX, chamberY, chamberW, chamberH, 20 * scale);
        const frameGrad = ctx.createLinearGradient(chamberX, chamberY, chamberX + chamberW, chamberY + chamberH);
        frameGrad.addColorStop(0, hexToRgba('#00f5ff', 0.72));
        frameGrad.addColorStop(0.5, hexToRgba('#8b5cf6', 0.45 + beatBoost * 0.35));
        frameGrad.addColorStop(1, hexToRgba('#ff2bd6', 0.72));
        ctx.strokeStyle = frameGrad;
        ctx.lineWidth = (2.2 + beatBoost * 1.4) * scale;
        ctx.shadowColor = hexToRgba(accentColor, 0.42);
        ctx.shadowBlur = (14 + beatBoost * 12) * scale;
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Gravity-Flip horizontal neon scanline flash (NotebookLM Rule #2)
        if (flipFlash > 0.02) {
          ctx.save();
          const scanY = gravityDir < 0 ? chamberY + chamberH * (1 - flipFlash) : chamberY + chamberH * flipFlash;
          ctx.strokeStyle = hexToRgba('#ff2bd6', flipFlash * 0.9);
          ctx.lineWidth = 4 * scale;
          ctx.shadowColor = '#ff2bd6';
          ctx.shadowBlur = 18 * scale;
          ctx.beginPath();
          ctx.moveTo(chamberX + 10 * scale, scanY);
          ctx.lineTo(chamberX + chamberW - 10 * scale, scanY);
          ctx.stroke();
          ctx.restore();
        }

        // Bottom Neon Bounce Trampoline Strip
        const trampGrad = ctx.createLinearGradient(chamberX + 24 * scale, 0, chamberX + chamberW - 24 * scale, 0);
        trampGrad.addColorStop(0, 'rgba(0, 245, 255, 0)');
        trampGrad.addColorStop(0.5, surgeTriggered ? '#ffb800' : '#00f5ff');
        trampGrad.addColorStop(1, 'rgba(255, 43, 214, 0)');
        ctx.strokeStyle = trampGrad;
        ctx.lineWidth = (4 + beatBoost * 2.5) * scale;
        ctx.beginPath();
        ctx.moveTo(chamberX + 20 * scale, chamberY + chamberH - 2 * scale);
        ctx.lineTo(chamberX + chamberW - 20 * scale, chamberY + chamberH - 2 * scale);
        ctx.stroke();

        // Top Master Orb Emitter Nozzle
        ctx.save();
        ctx.translate(emitterX, emitterY);
        const emitPulse = 1 + Math.sin(elapsedSec * 6) * 0.1 + beatBoost * 0.16;
        drawRegularPolygon(ctx, 0, 0, 15 * scale * emitPulse, 6, elapsedSec * 1.2);
        ctx.fillStyle = 'rgba(0, 245, 255, 0.22)';
        ctx.strokeStyle = '#00f5ff';
        ctx.lineWidth = 2.2 * scale;
        ctx.shadowColor = '#00f5ff';
        ctx.shadowBlur = 16 * scale;
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // NotebookLM Rule #4: Swirling Laser Vortex Orbital Field around Core
        if (ultra.state.modifiers.laserVortex && !coreShattered) {
          ctx.save();
          ctx.translate(coreX, coreY);
          const vR = coreBaseRadius * (2.6 + beatBoost * 0.25);
          ctx.rotate(elapsedSec * 1.6);
          ctx.setLineDash([14 * scale, 10 * scale]);
          ctx.beginPath();
          ctx.arc(0, 0, vR, 0, Math.PI * 2);
          ctx.strokeStyle = hexToRgba('#8b5cf6', 0.45 + beatBoost * 0.35);
          ctx.lineWidth = 2.2 * scale;
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }

        // Draw Moving Prism Splitter Portals (×2 or ×3 Tri-Prism)
        const maxOrbs = getEffectiveMaxOrbs();
        const isTri = ultra.state.modifiers.triSplitters;
        const gateWidthMul = (surgeTriggered ? 1.24 : 1.0) * (isTri ? 0.75 : 1.0);
        for (const gate of splitters) {
          const effW = gate.halfW * gateWidthMul;
          const glowBoost = 1 + gate.flash * 0.8 + beatBoost * 0.35;
          ctx.save();
          ctx.translate(gate.x, gate.y);

          drawRoundedRect(ctx, -effW, -gate.halfH, effW * 2, gate.halfH * 2, gate.halfH);
          const gGrad = ctx.createLinearGradient(-effW, 0, effW, 0);
          gGrad.addColorStop(0, hexToRgba(gate.color, 0.16 + gate.flash * 0.35));
          gGrad.addColorStop(0.5, hexToRgba('#ffffff', 0.24 + gate.flash * 0.45));
          gGrad.addColorStop(1, hexToRgba(gate.color, 0.16 + gate.flash * 0.35));
          ctx.fillStyle = gGrad;
          ctx.fill();

          ctx.strokeStyle = isTri ? '#ffb800' : gate.color;
          ctx.lineWidth = (2.4 + gate.flash * 1.8) * scale;
          ctx.shadowColor = isTri ? '#ffb800' : gate.color;
          ctx.shadowBlur = 16 * scale * glowBoost;
          ctx.stroke();

          [-effW, effW].forEach((px) => {
            drawRegularPolygon(ctx, px, 0, 7 * scale, 4, Math.PI / 4);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
          });

          ctx.shadowBlur = 10 * scale;
          ctx.font = `900 ${Math.round(13 * scale)}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(
            orbs.length >= maxOrbs ? '⚡HYPER' : isTri ? '×3 TRI' : '×2 PRISM',
            0,
            0.5
          );
          ctx.restore();
        }

        // Draw Rotating Hexagonal Crystal Bumpers — powered by real Nano Banana 3 Sprite!
        const allBumpers = [...bumpers, ...playerBumpers];
        for (const b of allBumpers) {
          ctx.save();
          ctx.translate(b.x, b.y);
          const pop = 1 + b.flash * 0.2 + beatBoost * 0.08;

          if (useNB && bumperSprite) {
            // Additive Nano Banana 3 holographic hex crystal sprite (pure #000 bg vanishes cleanly!)
            ctx.save();
            ctx.rotate(b.rotation);
            ctx.globalCompositeOperation = 'lighter';
            const spriteSize = b.radius * 2.55 * pop;
            ctx.globalAlpha = clamp(0.86 + b.flash * 0.14, 0, 1);
            ctx.drawImage(bumperSprite, -spriteSize * 0.5, -spriteSize * 0.5, spriteSize, spriteSize);
            ctx.restore();

            // Color-coded neon outline halo so each bumper retains its faction/tier color accent
            drawRegularPolygon(ctx, 0, 0, b.radius * 1.02 * pop, b.sides, b.rotation);
            ctx.strokeStyle = b.flash > 0.35 ? '#ffffff' : hexToRgba(b.color, 0.82);
            ctx.lineWidth = (b.isPlayerPlaced ? 2.8 : 1.8) * scale;
            ctx.shadowColor = b.color;
            ctx.shadowBlur = (10 + b.flash * 16) * scale;
            ctx.stroke();
          } else {
            drawRegularPolygon(ctx, 0, 0, b.radius * pop, b.sides, b.rotation);
            ctx.fillStyle = hexToRgba(b.color, 0.16 + b.flash * 0.48);
            ctx.fill();
            ctx.strokeStyle = b.flash > 0.35 ? '#ffffff' : b.color;
            ctx.lineWidth = (b.isPlayerPlaced ? 3.0 : 2.4) * scale;
            ctx.shadowColor = b.color;
            ctx.shadowBlur = (12 + b.flash * 16) * scale;
            ctx.stroke();

            drawRegularPolygon(ctx, 0, 0, b.radius * 0.48 * pop, b.sides, -b.rotation * 1.4);
            ctx.strokeStyle = hexToRgba('#ffffff', 0.55 + b.flash * 0.45);
            ctx.lineWidth = 1.4 * scale;
            ctx.shadowBlur = 0;
            ctx.stroke();
          }
          ctx.restore();
        }

        // Draw Mega Crystal Core (Nano Banana 3 3D Diamond Core Sprite + 5 Concentric Shields)
        ctx.save();
        ctx.translate(coreX, coreY);
        if (!coreShattered) {
          const auraR = coreBaseRadius * (2.25 + beatBoost * 0.35);
          const aura = ctx.createRadialGradient(0, 0, 4, 0, 0, auraR);
          aura.addColorStop(0, hexToRgba(accentColor, 0.36 + corePulse * 0.22 + beatBoost * 0.16));
          aura.addColorStop(0.6, hexToRgba(accentColor, 0.08));
          aura.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(0, 0, auraR, 0, Math.PI * 2);
          ctx.fill();

          // Concentric shields
          for (let i = activeShieldIdx; i < shields.length; i++) {
            const s = shields[i];
            const isCurrent = i === activeShieldIdx;
            const hpPct = clamp(s.hp / s.maxHp, 0, 1);
            drawRegularPolygon(ctx, 0, 0, s.radius * (1 + s.flash * 0.06 + beatBoost * 0.03), s.sides, s.rotation);
            ctx.fillStyle = hexToRgba(s.color, isCurrent ? 0.04 + s.flash * 0.1 : 0.02);
            ctx.fill();
            ctx.strokeStyle = isCurrent && s.flash > 0.45 ? '#ffffff' : hexToRgba(s.color, isCurrent ? 0.95 : 0.42);
            ctx.lineWidth = (isCurrent ? 4.2 : 2.2) * scale;
            ctx.shadowColor = s.color;
            ctx.shadowBlur = (isCurrent ? 18 + s.flash * 14 : 6) * scale;
            ctx.stroke();

            if (isCurrent) {
              ctx.shadowBlur = 0;
              ctx.beginPath();
              ctx.arc(0, 0, s.radius + 7 * scale, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * hpPct);
              ctx.strokeStyle = '#ffffff';
              ctx.lineWidth = 2.6 * scale;
              ctx.stroke();
            }
          }

          // Inner Mega Crystal Core — real Nano Banana 3 faceted diamond sprite (screen blend preserves jewel facets!)
          if (useNB && coreSprite) {
            ctx.save();
            ctx.rotate(-elapsedSec * 0.75);
            ctx.globalCompositeOperation = 'screen';
            const coreSize = coreBaseRadius * (2.25 + corePulse * 0.24 + beatBoost * 0.22);
            ctx.drawImage(coreSprite, -coreSize * 0.5, -coreSize * 0.5, coreSize, coreSize);
            ctx.restore();
          } else {
            const innerR = coreBaseRadius * (0.48 + corePulse * 0.09 + beatBoost * 0.1);
            drawRegularPolygon(ctx, 0, 0, innerR, 8, -elapsedSec * 1.1);
            ctx.fillStyle = '#ffffff';
            ctx.shadowColor = accentColor;
            ctx.shadowBlur = 24 * scale;
            ctx.fill();
          }

          // Crisp remaining-shield badge centered inside Core
          ctx.shadowBlur = 8 * scale;
          ctx.shadowColor = '#050816';
          ctx.font = `900 ${Math.round(14 * scale)}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(`${shieldCount - shieldsBroken}`, 0, 0.5);
        } else {
          const spin = elapsedSec * 2.5;
          drawRegularPolygon(ctx, 0, 0, coreBaseRadius * 0.65, 6, spin);
          ctx.strokeStyle = hexToRgba('#ffe97d', 0.55);
          ctx.lineWidth = 2.5 * scale;
          ctx.shadowColor = '#ffe97d';
          ctx.shadowBlur = 22 * scale;
          ctx.stroke();
        }
        ctx.restore();

        // Draw Refracted Laser Arcs
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const arc of laserArcs) {
          const alpha = clamp(1 - arc.age / arc.life, 0, 1);
          const midX = (arc.x1 + arc.x2) * 0.5 + arc.jitter * (1 - alpha);
          const midY = (arc.y1 + arc.y2) * 0.5 - arc.jitter * 0.5;
          ctx.beginPath();
          ctx.moveTo(arc.x1, arc.y1);
          ctx.quadraticCurveTo(midX, midY, arc.x2, arc.y2);
          ctx.strokeStyle = hexToRgba(arc.color, alpha * 0.9);
          ctx.lineWidth = arc.width * alpha;
          ctx.shadowColor = arc.color;
          ctx.shadowBlur = 14 * scale;
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(arc.x1, arc.y1);
          ctx.quadraticCurveTo(midX, midY, arc.x2, arc.y2);
          ctx.strokeStyle = hexToRgba('#ffffff', alpha * 0.8);
          ctx.lineWidth = Math.max(1, arc.width * 0.4 * alpha);
          ctx.shadowBlur = 0;
          ctx.stroke();
        }
        ctx.restore();

        // Draw Shards & Shockwaves
        for (const sh of shards) {
          const alpha = clamp(sh.life / sh.maxLife, 0, 1);
          ctx.save();
          ctx.translate(sh.x, sh.y);
          ctx.rotate(sh.angle);
          ctx.strokeStyle = hexToRgba(sh.color, alpha);
          ctx.lineWidth = 3.8 * scale * alpha;
          ctx.lineCap = 'round';
          ctx.shadowColor = sh.color;
          ctx.shadowBlur = 10 * scale;
          ctx.beginPath();
          ctx.moveTo(-sh.length * 0.5, 0);
          ctx.lineTo(sh.length * 0.5, 0);
          ctx.stroke();
          ctx.restore();
        }

        for (const sw of shockwaves) {
          const t = easeOutCubic(sw.age / sw.life);
          const alpha = 1 - t;
          const rad = sw.radius + (sw.maxRadius - sw.radius) * t;
          ctx.save();
          ctx.beginPath();
          ctx.arc(sw.x, sw.y, rad, 0, Math.PI * 2);
          ctx.strokeStyle = hexToRgba(sw.color, alpha * 0.85);
          ctx.lineWidth = Math.max(1, sw.lineWidth * alpha);
          ctx.shadowColor = sw.color;
          ctx.shadowBlur = 12 * scale * alpha;
          ctx.stroke();
          ctx.restore();
        }

        // Spark Particles
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const p of particles) {
          const alpha = clamp(p.life / p.maxLife, 0, 1);
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
          ctx.fillStyle = hexToRgba(p.color, alpha);
          ctx.fill();
        }
        ctx.restore();

        // Laser Orbs & Ribbon Trails
        for (const orb of orbs) {
          if (orb.trail.length > 1) {
            ctx.save();
            ctx.lineCap = 'round';
            for (let tIdx = 1; tIdx < orb.trail.length; tIdx++) {
              const p0 = orb.trail[tIdx - 1];
              const p1 = orb.trail[tIdx];
              const frac = tIdx / orb.trail.length;
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(p1.x, p1.y);
              ctx.strokeStyle = hexToRgba(orb.color, frac * frac * 0.65);
              ctx.lineWidth = orb.radius * 1.45 * frac;
              ctx.stroke();
            }
            ctx.restore();
          }

          ctx.save();
          const rVis = orb.radius * (1 + orb.flash * 0.25 + beatBoost * 0.1);
          ctx.beginPath();
          ctx.arc(orb.x, orb.y, rVis * 1.9, 0, Math.PI * 2);
          ctx.fillStyle = hexToRgba(orb.color, 0.28);
          ctx.fill();

          ctx.beginPath();
          ctx.arc(orb.x, orb.y, rVis, 0, Math.PI * 2);
          ctx.fillStyle = orb.color;
          ctx.shadowColor = orb.color;
          ctx.shadowBlur = (orb.hyper ? 18 : 11) * scale;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(orb.x, orb.y, rVis * 0.54, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.shadowBlur = 0;
          ctx.fill();
          ctx.restore();
        }

        // Floating Popups
        for (const pop of popups) {
          const t = pop.age / pop.life;
          const alpha = t < 0.18 ? t / 0.18 : clamp(1 - (t - 0.38) / 0.62, 0, 1);
          const popScale = t < 0.22 ? easeOutBack(t / 0.22) : 1;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(pop.x, pop.y);
          ctx.scale(popScale, popScale);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `900 ${Math.round((pop.big ? 22 : 15) * scale)}px "Inter", sans-serif`;
          ctx.fillStyle = '#ffffff';
          ctx.shadowColor = pop.color;
          ctx.shadowBlur = 14 * scale;
          ctx.fillText(pop.text, 0, 0);
          ctx.restore();
        }

        ctx.restore(); // End camera shake

        // HUD Overlays
        const activeModTags = ultra.getActiveModifierNames();
        const dynamicSubtitle = activeModTags.length > 0
          ? `NotebookLM Active: ${activeModTags.join(' · ')}`
          : config.subtitle;

        drawTopHud(ctx, {
          width,
          height,
          title: config.title,
          subtitle: dynamicSubtitle,
          accentColor,
          secondaryColor: '#ff2bd6',
          progress: clamp(elapsedSec / durationSec, 0, 1),
          isCapture,
        });

        const timeLeft = Math.max(0, durationSec - elapsedSec);
        drawMetricPills(ctx, {
          width,
          height,
          isCapture,
          layoutMode: 'auto',
          metrics: [
            { label: 'Orbs', value: `${orbs.length}/${maxOrbs}`, color: '#00f5ff' },
            { label: 'Timer', value: `${timeLeft.toFixed(1)}s`, color: timeLeft <= 10 ? '#ff2bd6' : '#ffb800' },
            isCapture
              ? { label: 'Shields', value: `${shieldsBroken}/${shieldCount}`, color: '#10f9a0' }
              : { label: 'Redirectors', value: `${MAX_PLAYER_REDIRECTORS - playerBumpers.length}/${MAX_PLAYER_REDIRECTORS}`, color: '#10f9a0' },
            { label: 'Score', value: score.toLocaleString('en-US'), color: '#ff2bd6' },
          ],
        });

        drawRightShieldTracker(ctx, audioEnergy);

        drawBottomBadge(ctx, {
          width,
          height,
          text: isCapture
            ? 'Nano Banana 3 · Lyria 4 · Veo 3.1 · Play Link in Bio'
            : 'Left-Click: Place Redirector (2.2× Laser)  •  Right-Click: Recall Charge',
          channelText: '@NeonSimArcade',
          accentColor,
          isCapture,
        });

        if (bannerState) {
          const age = Math.max(0, elapsedSec - bannerState.startSec);
          const alpha = clamp(age / 0.3, 0, 1);
          const popScale = easeOutBack(clamp(age / 0.4, 0, 1));
          drawCenterBanner(ctx, {
            width,
            height,
            headline: bannerState.headline,
            subline: bannerState.subline,
            accentColor: bannerState.accentColor,
            secondaryColor: bannerState.secondaryColor,
            alpha,
            popScale,
          });
        }
      }

      function onPointerDown(px, py, opts = {}) {
        if (!ultra.state.lyriaPlaying) {
          ultra.startLyriaBgm();
        }
        const isRightClick = opts.button === 2;
        if (
          px < chamberX + 18 * scale ||
          px > chamberX + chamberW - 18 * scale ||
          py < chamberY + 18 * scale ||
          py > chamberY + chamberH - 18 * scale
        ) {
          return;
        }

        // Check if clicking an existing Player Crystal Redirector
        const hitIdx = playerBumpers.findIndex(
          (b) => Math.hypot(px - b.x, py - b.y) <= b.radius * 1.45
        );
        if (hitIdx >= 0) {
          const existing = playerBumpers[hitIdx];
          if (isRightClick) {
            playerBumpers.splice(hitIdx, 1);
            spawnParticles(existing.x, existing.y, '#94a3b8', 10, 40, 140, 0.2, 0.45);
            spawnPopup(existing.x, existing.y - 12 * scale, '+1 CHARGE RECALLED', '#10f9a0', false);
            return;
          }
          // Left-clicking an existing Redirector pulses a kinetic blast toward nearby orbs!
          existing.flash = 1;
          existing.rotSpeed = -existing.rotSpeed;
          spawnShockwave(existing.x, existing.y, 8 * scale, 62 * scale, '#ffe97d', 0.32, 3.0);
          for (const o of orbs) {
            const d = Math.hypot(o.x - existing.x, o.y - existing.y);
            if (d < 130 * scale && d > 1) {
              o.chargeLevel = 2;
              o.color = '#ffe97d';
              o.vx += ((o.x - existing.x) / d) * 160 * scale;
              o.vy += ((o.y - existing.y) / d) * 160 * scale;
            }
          }
          playMusicalHit(elapsedSec, 'bell', 0.9, 12);
          return;
        }
        if (isRightClick) return;

        // Enforce 5-Redirector strategic budget (recycles oldest if full so player is never stuck)
        const col = '#ffe97d';
        if (playerBumpers.length >= MAX_PLAYER_REDIRECTORS) {
          playerBumpers.shift();
        }
        playerBumpers.push({
          id: 900 + playerBumpers.length,
          x: px,
          y: py,
          radius: bumperRadius * 0.96,
          sides: 6,
          rotation: 0,
          rotSpeed: 1.5,
          color: col,
          flash: 1,
          hits: 0,
          isPlayerPlaced: true,
        });

        spawnShockwave(px, py, 6 * scale, 48 * scale, col, 0.3, 2.6);
        spawnParticles(px, py, col, 12, 60, 200, 0.22, 0.5);
        spawnPopup(px, py - 14 * scale, 'REDIRECTOR SET!', col, false);
        playMusicalHit(elapsedSec, 'bell', 0.85, 12);
      }

      function getState() {
        return {
          activeOrbs: orbs.length,
          maxOrbs: maxOrbsSeen,
          totalSplits,
          totalBounces,
          laserArcs: totalLaserArcs,
          shieldsBroken,
          totalShields: shieldCount,
          coreShattered,
          coreShatteredAtSec: coreShatteredAtSec !== null ? Number(coreShatteredAtSec.toFixed(3)) : null,
          notesPlayed,
          score,
          ultraAssetsLoaded: ultra.sprites.loadedCount,
          activeModifiers: ultra.getActiveModifierNames(),
          winner: coreShattered
            ? `CORE SHATTERED (${maxOrbsSeen} ORBS)`
            : `${shieldsBroken}/${shieldCount} SHIELDS (${maxOrbsSeen} ORBS)`,
        };
      }

      return {
        step,
        render,
        getState,
        onPointerDown,
      };
    },
  };
}

mountGame(createGravityPrismSpec);
