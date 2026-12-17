import {
  clamp,
  easeOutBack,
  easeOutCubic,
  hexToRgba,
  lerp,
  getLayoutMetrics,
  drawNeonBackground,
  drawTopHud,
  drawTerritoryBar,
  drawBottomBadge,
  drawCenterBanner,
  drawRoundedRect,
  mountGame,
} from '../shared/engine.js';

const FACTIONS = [
  {
    id: 0,
    key: 'cyan',
    name: 'Cyan',
    color: '#00f5ff',
    tileFill: '#084f68',
    tileRim: '#00d9ee',
    darkColor: '#053245',
    glowColor: '#8cfbff',
    notes: [76, 79, 81, 84], // E5, G5, A5, C6
    instrument: 'pluck',
  },
  {
    id: 1,
    key: 'magenta',
    name: 'Magenta',
    color: '#ff2bd6',
    tileFill: '#611054',
    tileRim: '#ec24c6',
    darkColor: '#3f0836',
    glowColor: '#ff96ec',
    notes: [72, 74, 76, 79], // C5, D5, E5, G5
    instrument: 'pluck',
  },
  {
    id: 2,
    key: 'amber',
    name: 'Amber',
    color: '#ffb800',
    tileFill: '#664800',
    tileRim: '#f0a900',
    darkColor: '#422e00',
    glowColor: '#ffe382',
    notes: [69, 72, 74, 76], // A4, C5, D5, E5
    instrument: 'pluck',
  },
  {
    id: 3,
    key: 'emerald',
    name: 'Emerald',
    color: '#10f9a0',
    tileFill: '#09593b',
    tileRim: '#0de08e',
    darkColor: '#053825',
    glowColor: '#8affd2',
    notes: [64, 67, 69, 72], // E4, G4, A4, C5
    instrument: 'pluck',
  },
];

const POWERUP_TYPES = [
  { type: 'overdrive', label: '2X FIRE', color: '#00f5ff' },
  { type: 'nova', label: 'NOVA', color: '#ff2bd6' },
  { type: 'hyper', label: 'HYPER', color: '#ffb800' },
];

const DEFAULT_CONFIG = {
  gameId: 'territory-clash',
  seed: 202602,
  durationSec: 18,
  title: '4 Neon Factions — Who Claims The Grid?',
  subtitle: 'Pick your color before the final surge!',
  params: {
    colsLandscape: 30,
    rowsLandscape: 16,
    colsShorts: 18,
    rowsShorts: 24,
    baseFireIntervalSec: 0.34,
    projectileSpeed: 430,
    powerupIntervalSec: 3.2,
    surgeStartRatio: 0.65,
  },
};

export function createTerritoryClashSpec() {
  return {
    id: 'territory-clash',
    name: 'Pixel Territory Clash',
    defaultConfig: DEFAULT_CONFIG,

    createInstance(config, rng, emitNote) {
      const width = config.width;
      const height = config.height;
      const durationSec = config.durationSec || 18;
      const params = { ...DEFAULT_CONFIG.params, ...(config.params || {}) };
      const layout = getLayoutMetrics(width, height, true);
      const scale = layout.scale;
      const isPortrait = height > width;

      // Grid dimensions adapted cleanly to 16:9 or 9:16
      const cols = isPortrait
        ? clamp(Math.round(params.colsShorts || 18), 10, 32)
        : clamp(Math.round(params.colsLandscape || 30), 14, 44);
      const rows = isPortrait
        ? clamp(Math.round(params.rowsShorts || 24), 12, 36)
        : clamp(Math.round(params.rowsLandscape || 16), 10, 28);
      const totalTiles = cols * rows;

      // Territory bar sits cleanly beneath Top HUD; grid fills the remaining center area
      const barW = Math.min(width - layout.padX * 2, (isPortrait ? 656 : 760) * scale);
      const barX = (width - barW) * 0.5;
      const barY = layout.topY + layout.headerHeight + Math.round(12 * scale);
      const barH = Math.round(24 * scale);

      const gridAreaTop = barY + barH + Math.round(34 * scale);
      const gridAreaBottom = height - layout.bottomReserve - Math.round(12 * scale);
      const gridAreaH = Math.max(140, gridAreaBottom - gridAreaTop);
      const gridAreaW = Math.max(140, width - layout.padX * 2);

      const cellSize = Math.floor(Math.min(gridAreaW / cols, gridAreaH / rows));
      const gridW = cols * cellSize;
      const gridH = rows * cellSize;
      const gridX = Math.round((width - gridW) * 0.5);
      const gridY = Math.round(gridAreaTop + (gridAreaH - gridH) * 0.5);

      // Initialize balanced 4-quadrant ownership
      const owner = new Uint8Array(totalTiles);
      const tileFlash = new Float32Array(totalTiles);
      const counts = [0, 0, 0, 0];
      const halfC = cols * 0.5;
      const halfR = rows * 0.5;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const fId = (r < halfR ? 0 : 2) + (c < halfC ? 0 : 1);
          owner[r * cols + c] = fId;
          counts[fId] += 1;
        }
      }

      const displayShares = [0.25, 0.25, 0.25, 0.25];
      const baseFireInterval = params.baseFireIntervalSec || 0.34;
      const baseProjSpeed = (params.projectileSpeed || 430) * (cellSize / 26);

      // Corner turrets
      const turretInset = cellSize * 1.1;
      const turrets = [
        {
          factionId: 0,
          col: 0,
          row: 0,
          x: gridX + turretInset,
          y: gridY + turretInset,
          minAngle: 0.14,
          maxAngle: Math.PI * 0.5 - 0.14,
          angle: Math.PI * 0.25,
          sweepPhase: rng.range(0, Math.PI * 2),
          sweepFreq: rng.range(1.35, 1.85),
          cooldown: rng.range(0.05, 0.2),
          recoil: 0,
          overdriveLeft: 0,
          alive: true,
        },
        {
          factionId: 1,
          col: cols - 1,
          row: 0,
          x: gridX + gridW - turretInset,
          y: gridY + turretInset,
          minAngle: Math.PI * 0.5 + 0.14,
          maxAngle: Math.PI - 0.14,
          angle: Math.PI * 0.75,
          sweepPhase: rng.range(0, Math.PI * 2),
          sweepFreq: rng.range(1.35, 1.85),
          cooldown: rng.range(0.05, 0.2),
          recoil: 0,
          overdriveLeft: 0,
          alive: true,
        },
        {
          factionId: 2,
          col: 0,
          row: rows - 1,
          x: gridX + turretInset,
          y: gridY + gridH - turretInset,
          minAngle: -Math.PI * 0.5 + 0.14,
          maxAngle: -0.14,
          angle: -Math.PI * 0.25,
          sweepPhase: rng.range(0, Math.PI * 2),
          sweepFreq: rng.range(1.35, 1.85),
          cooldown: rng.range(0.05, 0.2),
          recoil: 0,
          overdriveLeft: 0,
          alive: true,
        },
        {
          factionId: 3,
          col: cols - 1,
          row: rows - 1,
          x: gridX + gridW - turretInset,
          y: gridY + gridH - turretInset,
          minAngle: -Math.PI + 0.14,
          maxAngle: -Math.PI * 0.5 - 0.14,
          angle: -Math.PI * 0.75,
          sweepPhase: rng.range(0, Math.PI * 2),
          sweepFreq: rng.range(1.35, 1.85),
          cooldown: rng.range(0.05, 0.2),
          recoil: 0,
          overdriveLeft: 0,
          alive: true,
        },
      ];

      const projectiles = [];
      const powerups = [];
      const particles = [];
      const shockwaves = [];
      const popups = [];

      let elapsedSec = 0;
      let captures = 0;
      let powerupsClaimed = 0;
      let surgeTriggered = false;
      let victoryTriggered = false;
      let powerupTimer = 1.65; // First powerup appears quickly to build action!
      let lastCaptureNoteSec = -1;
      let noteStepCounter = 0;
      let shakeMag = 0;
      let bgPulse = 0;
      let surgeBanner = null;
      let victoryBanner = null;
      let eliminatedFactions = [];

      function setTileOwner(c, r, newFactionId, flashVal = 1.0) {
        if (c < 0 || c >= cols || r < 0 || r >= rows) return false;
        const idx = r * cols + c;
        const prev = owner[idx];
        if (prev === newFactionId) return false;

        // Protect corner 1x1 turret anchor unless defender has <= 6 tiles left
        const defenderTurret = turrets[prev];
        if (
          defenderTurret &&
          defenderTurret.alive &&
          c === defenderTurret.col &&
          r === defenderTurret.row &&
          counts[prev] > 6
        ) {
          return false;
        }

        owner[idx] = newFactionId;
        tileFlash[idx] = flashVal;
        counts[prev] -= 1;
        counts[newFactionId] += 1;
        captures += 1;

        // Check turret elimination if its anchor tile was finally conquered
        if (
          defenderTurret &&
          defenderTurret.alive &&
          c === defenderTurret.col &&
          r === defenderTurret.row
        ) {
          defenderTurret.alive = false;
          eliminatedFactions.push(FACTIONS[prev].name);
          const col = FACTIONS[prev].color;
          spawnParticles(defenderTurret.x, defenderTurret.y, col, 34, 90, 320, 0.45, 1.0);
          shockwaves.push({
            x: defenderTurret.x,
            y: defenderTurret.y,
            radius: cellSize * 0.6,
            maxRadius: cellSize * 5.2,
            color: col,
            lineWidth: 4.5 * scale,
            age: 0,
            life: 0.6,
          });
          spawnPopup(
            defenderTurret.x,
            defenderTurret.y,
            `${FACTIONS[prev].name.toUpperCase()} ELIMINATED!`,
            col,
            true
          );
          shakeMag = Math.max(shakeMag, 10 * scale);
        }

        return true;
      }

      function spawnParticles(x, y, color, count, minSpd, maxSpd, minLife = 0.25, maxLife = 0.6) {
        for (let i = 0; i < count; i++) {
          const ang = rng.range(0, Math.PI * 2);
          const spd = rng.range(minSpd, maxSpd) * scale;
          particles.push({
            x,
            y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            size: rng.range(2.2, 4.8) * scale,
            color,
            life: rng.range(minLife, maxLife),
            maxLife,
          });
        }
      }

      function spawnPopup(x, y, text, color, big = false) {
        const clampedX = clamp(x, gridX + 95 * scale, gridX + gridW - 95 * scale);
        const clampedY = clamp(y, gridY + 34 * scale, gridY + gridH - 34 * scale);
        popups.push({
          x: clampedX,
          y: clampedY,
          vy: -44 * scale,
          text,
          color,
          big,
          age: 0,
          life: big ? 1.35 : 0.95,
        });
      }

      function emitCaptureNote(factionId, eventTime) {
        const minGap = surgeTriggered ? 0.085 : 0.115;
        if (eventTime - lastCaptureNoteSec < minGap) return;
        lastCaptureNoteSec = eventTime;

        const faction = FACTIONS[factionId];
        const midi = faction.notes[noteStepCounter % faction.notes.length];
        emitNote({
          timeSec: eventTime,
          midi,
          durationSec: surgeTriggered ? 0.14 : 0.19,
          velocity: surgeTriggered ? 0.72 : 0.6,
          instrument: faction.instrument,
        });

        // Subtle rhythmic pulse bass every 6th capture note
        if (noteStepCounter % 6 === 0) {
          const bassCycle = [45, 41, 48, 43]; // A2, F2, C3, G2
          emitNote({
            timeSec: eventTime,
            midi: bassCycle[Math.floor(noteStepCounter / 6) % bassCycle.length],
            durationSec: 0.34,
            velocity: 0.65,
            instrument: 'bass',
          });
        }
        noteStepCounter += 1;
      }

      function fireProjectile(turret, angleOffset = 0, options = {}) {
        const speedMult = options.speedMult || 1;
        const isSuper = Boolean(options.isSuper);
        const ang = turret.angle + angleOffset;
        const barrelLen = cellSize * 0.9;
        const startX = clamp(
          turret.x + Math.cos(ang) * barrelLen,
          gridX + 6,
          gridX + gridW - 6
        );
        const startY = clamp(
          turret.y + Math.sin(ang) * barrelLen,
          gridY + 6,
          gridY + gridH - 6
        );
        const spd = baseProjSpeed * speedMult * (surgeTriggered ? 1.24 : 1.0);
        projectiles.push({
          x: startX,
          y: startY,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          factionId: turret.factionId,
          radius: Math.max(4.5, cellSize * (isSuper ? 0.34 : 0.24)),
          hitsLeft: isSuper ? 9 : (surgeTriggered ? 6 : 5),
          isSuper,
          age: 0,
          maxAge: 6.5,
          trail: [],
        });
      }

      function spawnPowerup() {
        if (powerups.length >= 2) return;
        // Prefer contested frontier cells near center-grid
        const candidates = [];
        for (let r = 2; r < rows - 2; r++) {
          for (let c = 2; c < cols - 2; c++) {
            const o = owner[r * cols + c];
            if (
              owner[r * cols + (c + 1)] !== o ||
              owner[(r + 1) * cols + c] !== o
            ) {
              candidates.push({ c, r });
            }
          }
        }
        const pick = candidates.length
          ? rng.pick(candidates)
          : { c: rng.int(3, cols - 4), r: rng.int(3, rows - 4) };
        const def = rng.pick(POWERUP_TYPES);
        powerups.push({
          x: gridX + (pick.c + 0.5) * cellSize,
          y: gridY + (pick.r + 0.5) * cellSize,
          radius: Math.max(12, cellSize * 0.56),
          type: def.type,
          label: def.label,
          color: def.color,
          age: 0,
        });
      }

      function triggerPowerup(pw, factionId, eventTime) {
        powerupsClaimed += 1;
        const faction = FACTIONS[factionId];
        const turret = turrets[factionId];
        bgPulse = 0.7;
        shakeMag = Math.max(shakeMag, 6.5 * scale);

        shockwaves.push({
          x: pw.x,
          y: pw.y,
          radius: pw.radius,
          maxRadius: cellSize * 4.5,
          color: faction.color,
          lineWidth: 3.5 * scale,
          age: 0,
          life: 0.48,
        });
        spawnParticles(pw.x, pw.y, faction.color, 24, 90, 290, 0.35, 0.8);
        spawnPopup(pw.x, pw.y - 10 * scale, `${faction.name.toUpperCase()}: ${pw.label}!`, faction.color, true);

        // Sparkling powerup chime
        emitNote({ timeSec: eventTime, midi: 57, durationSec: 0.14, velocity: 0.78, instrument: 'hit' });
        faction.notes.slice(0, 3).forEach((m, i) => {
          emitNote({
            timeSec: eventTime + i * 0.032,
            midi: m + 12,
            durationSec: 0.4,
            velocity: 0.82,
            instrument: 'bell',
          });
        });

        if (pw.type === 'overdrive') {
          if (turret && turret.alive) {
            turret.overdriveLeft = Math.max(turret.overdriveLeft, 3.6);
          }
        } else if (pw.type === 'nova') {
          // Circular territory shockwave capture + 8 radial plasma bolts
          const centerC = Math.floor((pw.x - gridX) / cellSize);
          const centerR = Math.floor((pw.y - gridY) / cellSize);
          const radCells = 3;
          for (let dr = -radCells; dr <= radCells; dr++) {
            for (let dc = -radCells; dc <= radCells; dc++) {
              if (dc * dc + dr * dr <= radCells * radCells + 0.5) {
                setTileOwner(centerC + dc, centerR + dr, factionId, 1.0);
              }
            }
          }
          for (let k = 0; k < 8; k++) {
            const ang = (k / 8) * Math.PI * 2 + rng.range(-0.1, 0.1);
            const spd = baseProjSpeed * 1.15;
            projectiles.push({
              x: pw.x,
              y: pw.y,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              factionId,
              radius: Math.max(4.8, cellSize * 0.25),
              hitsLeft: 5,
              isSuper: false,
              age: 0,
              maxAge: 5.0,
              trail: [],
            });
          }
        } else if (pw.type === 'hyper') {
          if (turret && turret.alive) {
            [-0.18, 0, 0.18].forEach((offset) => {
              fireProjectile(turret, offset, { isSuper: true, speedMult: 1.22 });
            });
          }
        }
      }

      function getLeaderInfo() {
        let bestIdx = 0;
        for (let i = 1; i < 4; i++) {
          if (counts[i] > counts[bestIdx]) bestIdx = i;
        }
        return {
          faction: FACTIONS[bestIdx],
          percent: Number(((counts[bestIdx] / totalTiles) * 100).toFixed(1)),
        };
      }

      function stepSub(subDt, currentT) {
        // Update turrets & fire bouncing bolts
        for (const t of turrets) {
          if (!t.alive) continue;
          t.recoil = Math.max(0, t.recoil - subDt * 6);
          t.overdriveLeft = Math.max(0, t.overdriveLeft - subDt);

          // Organic sweep across quadrant + gentle bias toward active powerup
          const sweepT = 0.5 + 0.5 * Math.sin(currentT * t.sweepFreq + t.sweepPhase);
          let targetAngle = lerp(t.minAngle, t.maxAngle, sweepT);
          if (powerups.length > 0) {
            const pw = powerups[0];
            const toPw = Math.atan2(pw.y - t.y, pw.x - t.x);
            if (toPw >= t.minAngle && toPw <= t.maxAngle) {
              targetAngle = lerp(targetAngle, toPw, 0.32);
            }
          }
          t.angle = targetAngle;

          t.cooldown -= subDt;
          if (t.cooldown <= 0) {
            const boosted = t.overdriveLeft > 0;
            const lastStand = counts[t.factionId] / totalTiles < 0.14;
            const intervalMult =
              (surgeTriggered ? 0.56 : 1.0) *
              (boosted ? 0.52 : 1.0) *
              (lastStand ? 0.78 : 1.0);
            t.cooldown = baseFireInterval * intervalMult * rng.range(0.86, 1.14);
            t.recoil = 1.0;

            if (boosted || (surgeTriggered && rng.chance(0.38))) {
              fireProjectile(t, -0.09, { speedMult: 1.08 });
              fireProjectile(t, 0.09, { speedMult: 1.08 });
            } else {
              fireProjectile(t, rng.range(-0.04, 0.04), { speedMult: 1.0 });
            }
          }
        }

        // Advance projectiles & handle wall/tile bounces + powerups
        for (let i = projectiles.length - 1; i >= 0; i--) {
          const p = projectiles[i];
          const prevC = clamp(Math.floor((p.x - gridX) / cellSize), 0, cols - 1);
          const prevR = clamp(Math.floor((p.y - gridY) / cellSize), 0, rows - 1);

          p.x += p.vx * subDt;
          p.y += p.vy * subDt;
          p.age += subDt;

          // Outer arena wall bounce
          if (p.x - p.radius < gridX) {
            p.x = gridX + p.radius;
            p.vx = Math.abs(p.vx);
          } else if (p.x + p.radius > gridX + gridW) {
            p.x = gridX + gridW - p.radius;
            p.vx = -Math.abs(p.vx);
          }
          if (p.y - p.radius < gridY) {
            p.y = gridY + p.radius;
            p.vy = Math.abs(p.vy);
          } else if (p.y + p.radius > gridY + gridH) {
            p.y = gridY + gridH - p.radius;
            p.vy = -Math.abs(p.vy);
          }

          // Check powerup pickup
          for (let j = powerups.length - 1; j >= 0; j--) {
            const pw = powerups[j];
            if (Math.hypot(p.x - pw.x, p.y - pw.y) <= p.radius + pw.radius) {
              powerups.splice(j, 1);
              triggerPowerup(pw, p.factionId, currentT);
              break;
            }
          }

          // Grid tile capture & breakout-style reflection
          const c = clamp(Math.floor((p.x - gridX) / cellSize), 0, cols - 1);
          const r = clamp(Math.floor((p.y - gridY) / cellSize), 0, rows - 1);
          const cellOwner = owner[r * cols + c];

          if (cellOwner !== p.factionId) {
            const captured = setTileOwner(c, r, p.factionId, 1.0);
            if (captured && p.isSuper) {
              // Hyper bolt splashes 1 adjacent tile!
              const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
              const [dc, dr] = rng.pick(dirs);
              setTileOwner(c + dc, r + dr, p.factionId, 0.9);
            }

            // Bounce off the boundary entered
            if (c !== prevC && r === prevR) {
              p.vx = -p.vx;
            } else if (r !== prevR && c === prevC) {
              p.vy = -p.vy;
            } else {
              if (Math.abs(p.vx) > Math.abs(p.vy)) p.vx = -p.vx;
              else p.vy = -p.vy;
            }

            // Slight angle kick to keep bounces lively
            const kick = rng.range(-0.08, 0.08);
            const cs = Math.cos(kick);
            const sn = Math.sin(kick);
            const nvx = p.vx * cs - p.vy * sn;
            const nvy = p.vx * sn + p.vy * cs;
            p.vx = nvx;
            p.vy = nvy;

            const fColor = FACTIONS[p.factionId].color;
            spawnParticles(p.x, p.y, fColor, p.isSuper ? 8 : 4, 55, 175, 0.18, 0.42);
            emitCaptureNote(p.factionId, currentT);

            p.hitsLeft -= 1;
          }

          if (p.hitsLeft <= 0 || p.age >= p.maxAge) {
            spawnParticles(p.x, p.y, FACTIONS[p.factionId].color, 5, 45, 135, 0.15, 0.35);
            projectiles.splice(i, 1);
          }
        }
      }

      function step(dt) {
        // Trigger late-game Overdrive Surge
        const surgeTime = durationSec * (params.surgeStartRatio || 0.65);
        if (!surgeTriggered && elapsedSec >= surgeTime) {
          surgeTriggered = true;
          bgPulse = 1.0;
          shakeMag = Math.max(shakeMag, 9 * scale);
          surgeBanner = {
            headline: '⚡ OVERDRIVE SURGE!',
            subline: 'Double Fire Rate • Hyper Projectiles Unlocked',
            accentColor: '#ff2bd6',
            secondaryColor: '#ffb800',
            startSec: elapsedSec,
            duration: 1.65,
          };
          spawnPowerup();
          // Dramatic surge audio cue
          emitNote({ timeSec: elapsedSec, midi: 45, durationSec: 0.7, velocity: 0.94, instrument: 'bass' });
          emitNote({ timeSec: elapsedSec, midi: 55, durationSec: 0.2, velocity: 0.9, instrument: 'hit' });
          [69, 76, 81].forEach((m, i) => {
            emitNote({
              timeSec: elapsedSec + i * 0.04,
              midi: m,
              durationSec: 0.55,
              velocity: 0.86,
              instrument: 'bell',
            });
          });
        }

        // Periodic powerup spawning
        powerupTimer -= dt;
        if (powerupTimer <= 0 && elapsedSec < durationSec - 2.2) {
          spawnPowerup();
          powerupTimer = (params.powerupIntervalSec || 3.2) * (surgeTriggered ? 0.72 : 1.0);
        }

        // Sub-step combat physics
        const substeps = Math.max(3, Math.ceil(dt * 180));
        const subDt = dt / substeps;
        for (let s = 0; s < substeps; s++) {
          stepSub(subDt, elapsedSec + s * subDt);
        }
        elapsedSec += dt;

        // Update projectile trails
        for (const p of projectiles) {
          p.trail.push({ x: p.x, y: p.y });
          if (p.trail.length > 9) p.trail.shift();
        }

        // Update tile capture flashes
        for (let i = 0; i < totalTiles; i++) {
          if (tileFlash[i] > 0) {
            tileFlash[i] = Math.max(0, tileFlash[i] - dt * 3.4);
          }
        }

        // Smooth territory bar interpolation
        for (let i = 0; i < 4; i++) {
          const target = counts[i] / totalTiles;
          displayShares[i] = lerp(displayShares[i], target, clamp(dt * 10, 0, 1));
        }

        // Update powerup age
        for (const pw of powerups) {
          pw.age += dt;
        }

        // Update particles, shockwaves, popups
        for (let i = particles.length - 1; i >= 0; i--) {
          const pt = particles[i];
          pt.x += pt.vx * dt;
          pt.y += pt.vy * dt;
          pt.vx *= Math.pow(0.15, dt);
          pt.vy *= Math.pow(0.15, dt);
          pt.life -= dt;
          if (pt.life <= 0) particles.splice(i, 1);
        }

        for (let i = shockwaves.length - 1; i >= 0; i--) {
          const sw = shockwaves[i];
          sw.age += dt;
          if (sw.age >= sw.life) shockwaves.splice(i, 1);
        }

        for (let i = popups.length - 1; i >= 0; i--) {
          const pop = popups[i];
          pop.y += pop.vy * dt;
          pop.age += dt;
          if (pop.age >= pop.life) popups.splice(i, 1);
        }

        shakeMag *= Math.pow(0.004, dt);
        if (shakeMag < 0.15) shakeMag = 0;
        bgPulse = Math.max(0, bgPulse - dt * 2.2);

        // Finale winner banner
        if (!victoryTriggered && elapsedSec >= durationSec - 1.65) {
          victoryTriggered = true;
          const { faction, percent } = getLeaderInfo();
          victoryBanner = {
            headline: `${faction.name.toUpperCase()} WINS!`,
            subline: `${percent}% Grid Control • ${captures} Captures`,
            accentColor: faction.color,
            secondaryColor: '#ffffff',
            startSec: elapsedSec,
          };
          // Victory fanfare
          emitNote({ timeSec: elapsedSec, midi: 45, durationSec: 0.75, velocity: 0.92, instrument: 'bass' });
          faction.notes.forEach((m, i) => {
            emitNote({
              timeSec: elapsedSec + i * 0.06,
              midi: m,
              durationSec: 0.62,
              velocity: 0.88,
              instrument: 'bell',
            });
          });
        }
      }

      function render(ctx, meta = {}) {
        const isCapture = Boolean(meta.isCapture);
        const leader = getLeaderInfo();

        const shakeX = shakeMag > 0 ? Math.sin(elapsedSec * 93.7) * shakeMag : 0;
        const shakeY = shakeMag > 0 ? Math.cos(elapsedSec * 79.3) * shakeMag : 0;

        drawNeonBackground(ctx, width, height, elapsedSec, {
          accentColor: leader.faction.color,
          secondaryColor: surgeTriggered ? '#ffb800' : '#ff2bd6',
          pulse: bgPulse + (surgeTriggered ? 0.25 : 0),
        });

        ctx.save();
        ctx.translate(shakeX, shakeY);

        // Outer neon battle-board bezel
        const pad = Math.round(7 * scale);
        drawRoundedRect(ctx, gridX - pad, gridY - pad, gridW + pad * 2, gridH + pad * 2, 16 * scale);
        ctx.fillStyle = 'rgba(5, 8, 22, 0.92)';
        ctx.shadowColor = hexToRgba(leader.faction.color, 0.38);
        ctx.shadowBlur = 24 * scale;
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.strokeStyle = surgeTriggered
          ? hexToRgba('#ffb800', 0.85)
          : hexToRgba(leader.faction.color, 0.65);
        ctx.lineWidth = Math.max(2, 2.5 * scale);
        ctx.stroke();

        // Render pixel territory grid
        const gap = Math.max(1.2, cellSize * 0.075);
        const tileR = Math.max(2, cellSize * 0.14);

        for (let r = 0; r < rows; r++) {
          const ty = gridY + r * cellSize + gap * 0.5;
          const th = cellSize - gap;
          for (let c = 0; c < cols; c++) {
            const idx = r * cols + c;
            const f = FACTIONS[owner[idx]];
            const flash = tileFlash[idx];
            const tx = gridX + c * cellSize + gap * 0.5;
            const tw = cellSize - gap;

            // Main vibrant tile fill
            drawRoundedRect(ctx, tx, ty, tw, th, tileR);
            ctx.fillStyle = f.tileFill;
            ctx.fill();

            // Subtle inner neon bevel rim
            ctx.fillStyle = hexToRgba(f.tileRim, 0.32);
            ctx.fillRect(tx + 1.5, ty + 1.5, tw - 3, Math.max(2, th * 0.22));

            ctx.strokeStyle = hexToRgba(f.color, 0.42);
            ctx.lineWidth = 1;
            ctx.stroke();

            // Bright capture wave flash overlay
            if (flash > 0.01) {
              drawRoundedRect(ctx, tx, ty, tw, th, tileR);
              ctx.fillStyle = hexToRgba(f.color, flash * 0.78);
              ctx.fill();
              if (flash > 0.45) {
                ctx.fillStyle = hexToRgba('#ffffff', (flash - 0.45) * 1.45);
                ctx.fill();
              }
            }
          }
        }

        // Draw pulsing powerup orbs
        for (const pw of powerups) {
          const pulse = 1 + Math.sin(pw.age * 7.5) * 0.12;
          const pr = pw.radius * pulse;
          ctx.save();
          ctx.translate(pw.x, pw.y);

          // Glowing diamond/hex aura
          const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, pr * 2.4);
          aura.addColorStop(0, hexToRgba('#ffffff', 0.85));
          aura.addColorStop(0.4, hexToRgba(pw.color, 0.55));
          aura.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(0, 0, pr * 2.4, 0, Math.PI * 2);
          ctx.fill();

          // Rotating hexagon frame
          ctx.save();
          ctx.rotate(pw.age * 1.9);
          ctx.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = (k / 6) * Math.PI * 2;
            const hx = Math.cos(a) * pr;
            const hy = Math.sin(a) * pr;
            if (k === 0) ctx.moveTo(hx, hy);
            else ctx.lineTo(hx, hy);
          }
          ctx.closePath();
          ctx.fillStyle = 'rgba(8, 12, 28, 0.9)';
          ctx.fill();
          ctx.strokeStyle = pw.color;
          ctx.lineWidth = 2.4 * scale;
          ctx.shadowColor = pw.color;
          ctx.shadowBlur = 12 * scale;
          ctx.stroke();
          ctx.restore();

          ctx.font = `900 ${Math.max(8, Math.round(9.5 * scale))}px "JetBrains Mono", monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(pw.label, 0, 0.5);
          ctx.restore();
        }

        // Draw corner turrets (rotating neon cannons)
        for (const t of turrets) {
          if (!t.alive) continue;
          const f = FACTIONS[t.factionId];
          const baseR = cellSize * 0.74;
          const recoilOffset = t.recoil * cellSize * 0.22;

          ctx.save();
          ctx.translate(t.x, t.y);

          // Overdrive glowing ring around turret
          if (t.overdriveLeft > 0 || surgeTriggered) {
            ctx.beginPath();
            ctx.arc(0, 0, baseR * (1.28 + Math.sin(elapsedSec * 14) * 0.08), 0, Math.PI * 2);
            ctx.strokeStyle = hexToRgba(t.overdriveLeft > 0 ? '#ffffff' : f.color, 0.8);
            ctx.lineWidth = 2.2 * scale;
            ctx.stroke();
          }

          // Rotating cannon barrel
          ctx.save();
          ctx.rotate(t.angle);
          const barrelW = cellSize * 0.92;
          const barrelH = cellSize * 0.44;
          drawRoundedRect(ctx, -recoilOffset, -barrelH * 0.5, barrelW, barrelH, barrelH * 0.35);
          ctx.fillStyle = '#0a1026';
          ctx.fill();
          ctx.strokeStyle = f.color;
          ctx.lineWidth = 2.2 * scale;
          ctx.shadowColor = f.color;
          ctx.shadowBlur = 10 * scale;
          ctx.stroke();

          // Barrel glowing muzzle tip
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(barrelW - recoilOffset - 4 * scale, -barrelH * 0.28, 4 * scale, barrelH * 0.56);
          ctx.restore();

          // Turret circular hub
          ctx.beginPath();
          ctx.arc(0, 0, baseR * 0.78, 0, Math.PI * 2);
          ctx.fillStyle = '#090f24';
          ctx.fill();
          ctx.strokeStyle = f.color;
          ctx.lineWidth = 2.8 * scale;
          ctx.shadowColor = f.color;
          ctx.shadowBlur = 14 * scale;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(0, 0, baseR * 0.34, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.shadowBlur = 0;
          ctx.fill();
          ctx.restore();
        }

        // Draw glowing projectiles & trails
        for (const p of projectiles) {
          const f = FACTIONS[p.factionId];
          if (p.trail.length > 1) {
            ctx.save();
            ctx.lineCap = 'round';
            for (let k = 1; k < p.trail.length; k++) {
              const frac = k / p.trail.length;
              ctx.beginPath();
              ctx.moveTo(p.trail[k - 1].x, p.trail[k - 1].y);
              ctx.lineTo(p.trail[k].x, p.trail[k].y);
              ctx.strokeStyle = hexToRgba(f.color, frac * 0.65);
              ctx.lineWidth = p.radius * 1.45 * frac;
              ctx.stroke();
            }
            ctx.restore();
          }

          ctx.save();
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fillStyle = f.color;
          ctx.shadowColor = f.color;
          ctx.shadowBlur = (p.isSuper ? 20 : 12) * scale;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius * 0.55, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.shadowBlur = 0;
          ctx.fill();
          ctx.restore();
        }

        // Draw shockwaves
        for (const sw of shockwaves) {
          const t = easeOutCubic(sw.age / sw.life);
          const alpha = 1 - t;
          const rad = sw.radius + (sw.maxRadius - sw.radius) * t;
          ctx.save();
          ctx.beginPath();
          ctx.arc(sw.x, sw.y, rad, 0, Math.PI * 2);
          ctx.strokeStyle = hexToRgba(sw.color, alpha * 0.9);
          ctx.lineWidth = Math.max(1, sw.lineWidth * alpha);
          ctx.shadowColor = sw.color;
          ctx.shadowBlur = 12 * scale * alpha;
          ctx.stroke();
          ctx.restore();
        }

        // Draw spark particles
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const pt of particles) {
          const alpha = clamp(pt.life / pt.maxLife, 0, 1);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.size * alpha, 0, Math.PI * 2);
          ctx.fillStyle = hexToRgba(pt.color, alpha);
          ctx.fill();
        }
        ctx.restore();

        // Draw floating event popups
        for (const pop of popups) {
          const t = pop.age / pop.life;
          const alpha = t < 0.18 ? t / 0.18 : clamp(1 - (t - 0.35) / 0.65, 0, 1);
          const popScale = t < 0.25 ? easeOutBack(t / 0.25) : 1;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(pop.x, pop.y);
          ctx.scale(popScale, popScale);
          ctx.font = `900 ${Math.round((pop.big ? 21 : 15) * scale)}px "Inter", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#ffffff';
          ctx.shadowColor = pop.color;
          ctx.shadowBlur = 14 * scale;
          ctx.fillText(pop.text, 0, 0);
          ctx.restore();
        }

        ctx.restore(); // end shake

        // Top HUD
        drawTopHud(ctx, {
          width,
          height,
          title: config.title,
          subtitle: config.subtitle,
          accentColor: leader.faction.color,
          secondaryColor: surgeTriggered ? '#ffb800' : '#ff2bd6',
          progress: clamp(elapsedSec / durationSec, 0, 1),
          isCapture,
        });

        // Live animated 4-color Territory Percentage Bar
        drawTerritoryBar(ctx, {
          x: barX,
          y: barY,
          w: barW,
          h: barH,
          scale,
          factions: FACTIONS.map((f, idx) => ({
            ...f,
            share: counts[idx] / totalTiles,
            displayShare: displayShares[idx],
          })),
        });

        // Subtle live status tag in upper-right of grid bezel
        ctx.save();
        const phaseLabel = victoryTriggered
          ? 'FINAL'
          : surgeTriggered
            ? '⚡ OVERDRIVE SURGE'
            : `CAPTURES ${captures}`;
        ctx.font = `800 ${Math.round(11 * scale)}px "JetBrains Mono", monospace`;
        const tagW = ctx.measureText(phaseLabel).width + 20 * scale;
        const tagH = 22 * scale;
        const tagX = gridX + gridW - tagW - 6 * scale;
        const tagY = gridY + 6 * scale;
        drawRoundedRect(ctx, tagX, tagY, tagW, tagH, tagH * 0.5);
        ctx.fillStyle = 'rgba(6, 10, 26, 0.8)';
        ctx.fill();
        ctx.strokeStyle = surgeTriggered ? '#ffb800' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = surgeTriggered ? '#ffe382' : '#eef5ff';
        ctx.fillText(phaseLabel, tagX + tagW * 0.5, tagY + tagH * 0.5 + 0.5);
        ctx.restore();

        // Bottom CTA Badge
        drawBottomBadge(ctx, {
          width,
          height,
          text: 'Play this game → Link in Bio',
          channelText: '@NeonSimArcade',
          accentColor: leader.faction.color,
          isCapture,
        });

        // Temporary Surge Announcement Banner
        if (surgeBanner && !victoryBanner) {
          const age = elapsedSec - surgeBanner.startSec;
          if (age >= 0 && age < surgeBanner.duration) {
            const fadeIn = clamp(age / 0.25, 0, 1);
            const fadeOut = clamp((surgeBanner.duration - age) / 0.35, 0, 1);
            drawCenterBanner(ctx, {
              width,
              height,
              headline: surgeBanner.headline,
              subline: surgeBanner.subline,
              accentColor: surgeBanner.accentColor,
              secondaryColor: surgeBanner.secondaryColor,
              alpha: Math.min(fadeIn, fadeOut),
              popScale: easeOutBack(clamp(age / 0.35, 0, 1)),
            });
          }
        }

        // Finale Victory Banner
        if (victoryBanner) {
          const age = Math.max(0, elapsedSec - victoryBanner.startSec);
          drawCenterBanner(ctx, {
            width,
            height,
            headline: victoryBanner.headline,
            subline: victoryBanner.subline,
            accentColor: victoryBanner.accentColor,
            secondaryColor: victoryBanner.secondaryColor,
            alpha: clamp(age / 0.3, 0, 1),
            popScale: easeOutBack(clamp(age / 0.42, 0, 1)),
          });
        }
      }

      function onPointerDown(px, py) {
        // Clicking inside the grid spawns a fun powerup at click location during interactive play!
        if (px >= gridX && px <= gridX + gridW && py >= gridY && py <= gridY + gridH) {
          const def = rng.pick(POWERUP_TYPES);
          powerups.push({
            x: px,
            y: py,
            radius: Math.max(12, cellSize * 0.56),
            type: def.type,
            label: def.label,
            color: def.color,
            age: 0,
          });
          spawnParticles(px, py, def.color, 12, 50, 160, 0.25, 0.5);
        }
      }

      function getState() {
        const leader = getLeaderInfo();
        const territories = {};
        FACTIONS.forEach((f, idx) => {
          territories[f.key] = Number(((counts[idx] / totalTiles) * 100).toFixed(1));
        });
        return {
          captures,
          powerupsClaimed,
          surgeActive: surgeTriggered,
          eliminatedFactions: [...eliminatedFactions],
          territories,
          leader: leader.faction.name,
          leaderPercent: leader.percent,
          winner: leader.faction.name,
          gridCols: cols,
          gridRows: rows,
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

mountGame(createTerritoryClashSpec);
