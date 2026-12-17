import {
  clamp,
  easeOutBack,
  easeOutCubic,
  hexToRgba,
  normalizeAngle,
  getLayoutMetrics,
  drawNeonBackground,
  drawTopHud,
  drawMetricPills,
  drawBottomBadge,
  drawCenterBanner,
  drawRoundedRect,
  mountGame,
} from '../shared/engine.js';

const RING_PALETTE = [
  '#00f5ff', // Electric Cyan
  '#ff2bd6', // Hot Magenta
  '#8b5cf6', // Ultraviolet
  '#ffb800', // Solar Amber
  '#10f9a0', // Neon Emerald
  '#ff4d79', // Plasma Coral
  '#ffe97d', // Radiant Gold
  '#38bdf8', // Sky Laser
];

// Catchy 32-step A-minor synthwave melody (Am -> F -> C -> G)
const SYNTHWAVE_MELODY = [
  69, 72, 76, 81, 79, 76, 72, 76, // Am
  65, 69, 72, 77, 76, 72, 69, 72, // F
  67, 72, 76, 79, 77, 76, 74, 76, // C
  67, 71, 74, 79, 76, 74, 71, 76, // G
];

const CHORD_PROGRESSION = [
  { bass: 45, bells: [69, 72, 76, 81] }, // Am
  { bass: 41, bells: [65, 69, 72, 77] }, // F
  { bass: 48, bells: [67, 72, 76, 79] }, // C
  { bass: 43, bells: [67, 71, 74, 79] }, // G
];

const DEFAULT_CONFIG = {
  gameId: 'bounce-melody',
  seed: 202601,
  durationSec: 48,
  title: 'Can This Orb Escape All 11 Neon Rings?',
  subtitle: 'Every bounce gets faster + plays a synthwave note',
  params: {
    ringCount: 11,
    gravity: 520,
    speedBoostPerBounce: 1.022,
    maxSpeed: 1060,
    gapAngleDeg: 36,
    ringRotationSpeed: 0.92,
    shrinkRate: 3.4,
    scale: 'a-minor-synthwave',
  },
};

export function createBounceMelodySpec() {
  return {
    id: 'bounce-melody',
    name: 'Neon Bounce Melody',
    defaultConfig: DEFAULT_CONFIG,

    createInstance(config, rng, emitNote) {
      const width = config.width;
      const height = config.height;
      const durationSec = config.durationSec || 18;
      const params = { ...DEFAULT_CONFIG.params, ...(config.params || {}) };
      const layout = getLayoutMetrics(width, height, true);
      const scale = layout.scale;

      const isPortrait = height > width;
      const cx = layout.playArea.cx;
      const cy = layout.playArea.cy + (isPortrait ? 8 * scale : 4 * scale);
      const maxOuterRadius = Math.min(layout.playArea.width, layout.playArea.height) * (isPortrait ? 0.455 : 0.465);

      const ringCount = clamp(Math.round(params.ringCount || 11), 3, 16);
      const orbRadius = Math.max(9, Math.round(13.5 * scale));
      const baseGapRad = ((params.gapAngleDeg || 36) * Math.PI) / 180;
      const gravity = (params.gravity || 520) * scale;
      const speedBoost = params.speedBoostPerBounce || 1.022;
      const maxSpeed = (params.maxSpeed || 1060) * scale;
      const shrinkRate = (params.shrinkRate || 3.4) * scale;
      const baseRotSpeed = params.ringRotationSpeed || 0.92;

      // Build concentric rings from innermost (0) to outermost (ringCount - 1)
      const innerStartRadius = Math.max(orbRadius * 4.8, maxOuterRadius * 0.28);
      const rings = [];
      let wave = 1;
      function buildRingsForWave(waveNum) {
        rings.length = 0;
        const waveRotMul = 1 + (waveNum - 1) * 0.22;
        const waveGapMul = Math.max(0.74, 1 - (waveNum - 1) * 0.12);
        for (let i = 0; i < ringCount; i++) {
          const t = ringCount === 1 ? 1 : i / (ringCount - 1);
          const radius = innerStartRadius + (maxOuterRadius - innerStartRadius) * t;
          const dir = (i + waveNum) % 2 === 0 ? 1 : -1;
          const speedJitter = 0.85 + rng() * 0.4;
          rings.push({
            index: i,
            radius,
            initialRadius: radius,
            minRadius: Math.max(orbRadius * 4.2, radius * 0.62),
            gapAngle: rng.range(-Math.PI, Math.PI),
            gapHalf: baseGapRad * 0.5 * waveGapMul * (1.06 - t * 0.14),
            rotSpeed: dir * baseRotSpeed * waveRotMul * (0.9 + t * 0.45) * speedJitter,
            color: RING_PALETTE[(i + (waveNum - 1) * 3) % RING_PALETTE.length],
            broken: false,
            flash: 0,
            hitAngle: 0,
            bouncesOnRing: 0,
            pulsePhase: rng.range(0, Math.PI * 2),
          });
        }
      }
      buildRingsForWave(1);

      // Initialize glowing physics orb inside ring 0
      const initSpeed = 330 * scale;
      const initAngle = rng.range(-Math.PI * 0.78, -Math.PI * 0.22);
      const orb = {
        x: cx + rng.range(-16, 16) * scale,
        y: cy - innerStartRadius * 0.26,
        vx: Math.cos(initAngle) * initSpeed,
        vy: Math.sin(initAngle) * initSpeed * 0.65,
        radius: orbRadius,
        color: rings[0].color,
        glowFlash: 0,
      };

      const trail = [];
      const MAX_TRAIL = 34;
      const particles = [];
      const shards = [];
      const shockwaves = [];
      const popups = [];

      let activeRingIdx = 0;
      let elapsedSec = 0;
      let bounces = 0;
      let ringsBroken = 0;
      let melodyIdx = 0;
      let maxRecordedSpeed = initSpeed;
      let currentSpeed = initSpeed;
      let escapedAll = false;
      let escapedAtSec = null;
      let lastBounceNoteSec = -1;
      let fireworkTimer = 0;
      let shakeMag = 0;
      let bgPulse = 0;
      let bannerState = null;

      function spawnParticles(x, y, color, count, speedMin, speedMax, lifeMin = 0.35, lifeMax = 0.85) {
        for (let i = 0; i < count; i++) {
          const ang = rng.range(0, Math.PI * 2);
          const spd = rng.range(speedMin, speedMax) * scale;
          particles.push({
            x,
            y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            size: rng.range(2.2, 5.2) * scale,
            color,
            life: rng.range(lifeMin, lifeMax),
            maxLife: lifeMax,
          });
        }
      }

      function spawnPopup(x, y, text, color, big = false) {
        popups.push({
          x,
          y,
          vy: (big ? -68 : -52) * scale,
          text,
          color,
          big,
          age: 0,
          life: big ? 1.25 : 0.85,
        });
      }

      function shatterRing(ring, eventTime) {
        ring.broken = true;
        ringsBroken += 1;
        activeRingIdx += 1;
        shakeMag = Math.max(shakeMag, 12 * scale);
        bgPulse = 1.0;

        // Spawn glowing arc shards flying outward
        const shardCount = 30;
        const solidSpan = Math.PI * 2 - ring.gapHalf * 2;
        const startArc = ring.gapAngle + ring.gapHalf;
        const segArc = solidSpan / shardCount;
        for (let i = 0; i < shardCount; i++) {
          const midA = startArc + (i + 0.5) * segArc;
          const outSpeed = rng.range(160, 380) * scale;
          shards.push({
            x: cx + Math.cos(midA) * ring.radius,
            y: cy + Math.sin(midA) * ring.radius,
            vx: Math.cos(midA) * outSpeed + rng.range(-40, 40) * scale,
            vy: Math.sin(midA) * outSpeed + rng.range(-40, 40) * scale,
            angle: midA + Math.PI * 0.5,
            vAngle: rng.range(-6, 6),
            length: Math.max(10 * scale, ring.radius * segArc * 0.88),
            color: ring.color,
            life: rng.range(0.55, 1.05),
            maxLife: 1.05,
          });
        }

        // Expanding dual shockwave
        shockwaves.push({
          x: cx,
          y: cy,
          radius: ring.radius,
          maxRadius: ring.radius + 170 * scale,
          color: ring.color,
          lineWidth: 5 * scale,
          age: 0,
          life: 0.62,
        });

        spawnParticles(orb.x, orb.y, ring.color, 26, 110, 360, 0.4, 0.95);

        // Musical chord burst on ring break
        const chordIdx = Math.floor(melodyIdx / 8) % CHORD_PROGRESSION.length;
        const chord = CHORD_PROGRESSION[chordIdx];
        emitNote({
          timeSec: eventTime,
          midi: chord.bass,
          durationSec: 0.55,
          velocity: 0.9,
          instrument: 'bass',
        });
        emitNote({
          timeSec: eventTime,
          midi: 57,
          durationSec: 0.16,
          velocity: 0.82,
          instrument: 'hit',
        });
        chord.bells.slice(0, 3).forEach((midi, i) => {
          emitNote({
            timeSec: eventTime + i * 0.035,
            midi: midi + (ringsBroken >= ringCount ? 12 : 0),
            durationSec: 0.52,
            velocity: 0.84,
            instrument: 'bell',
          });
        });

        if (activeRingIdx < rings.length) {
          orb.color = rings[activeRingIdx].color;
          rings[activeRingIdx].flash = 0.85;
          spawnPopup(
            cx,
            cy - ring.radius * 0.35,
            `RING ${ringsBroken} SHATTERED!`,
            ring.color,
            true
          );
        } else if (durationSec - eventTime > 6.5) {
          // Plenty of time left in a 30-60s episode: trigger Overdrive Wave to eliminate dead air!
          wave += 1;
          buildRingsForWave(wave);
          activeRingIdx = 0;
          orb.x = cx;
          orb.y = cy - innerStartRadius * 0.22;
          const waveSpeed = Math.min(maxSpeed * 0.72, Math.max(initSpeed * 1.18, currentSpeed * 0.82));
          const relaunchAng = rng.range(-Math.PI * 0.78, -Math.PI * 0.22);
          orb.vx = Math.cos(relaunchAng) * waveSpeed;
          orb.vy = Math.sin(relaunchAng) * waveSpeed * 0.7;
          orb.color = rings[0].color;
          spawnPopup(cx, cy, `WAVE ${wave} OVERDRIVE!`, '#ffe97d', true);
        } else {
          // Escaped ALL rings near climax!
          escapedAll = true;
          escapedAtSec = eventTime;
          orb.color = '#ffe97d';
          bannerState = {
            headline: `ALL ${ringsBroken} RINGS SHATTERED!`,
            subline: `${bounces} Bounces • Peak ${(maxRecordedSpeed / initSpeed).toFixed(1)}x Speed`,
            accentColor: '#00f5ff',
            secondaryColor: '#ffe97d',
            startSec: eventTime,
          };
          // Grand ascending fanfare
          const fanfare = [69, 72, 76, 79, 81, 88];
          fanfare.forEach((midi, i) => {
            emitNote({
              timeSec: eventTime + 0.06 + i * 0.065,
              midi,
              durationSec: 0.72,
              velocity: 0.9,
              instrument: 'bell',
            });
          });
        }
      }

      function emitBounceMusic(eventTime, speedRatio) {
        if (eventTime - lastBounceNoteSec < 0.048) return;
        lastBounceNoteSec = eventTime;

        const baseMidi = SYNTHWAVE_MELODY[melodyIdx % SYNTHWAVE_MELODY.length];
        const octaveLift = speedRatio > 2.0 && melodyIdx % 4 === 3 ? 12 : 0;
        const vel = clamp(0.58 + (speedRatio - 1) * 0.18, 0.56, 0.94);

        emitNote({
          timeSec: eventTime,
          midi: baseMidi + octaveLift,
          durationSec: clamp(0.28 - (speedRatio - 1) * 0.04, 0.14, 0.28),
          velocity: vel,
          instrument: 'pluck',
        });

        // Subtle warm root bass on every 4th melodic bounce
        if (melodyIdx % 4 === 0) {
          const chordIdx = Math.floor(melodyIdx / 8) % CHORD_PROGRESSION.length;
          emitNote({
            timeSec: eventTime,
            midi: CHORD_PROGRESSION[chordIdx].bass,
            durationSec: 0.38,
            velocity: 0.68,
            instrument: 'bass',
          });
        }

        melodyIdx += 1;
      }

      function stepSub(subDt, currentT) {
        // Rotate all remaining rings; shrink active ring smoothly
        for (let i = activeRingIdx; i < rings.length; i++) {
          const r = rings[i];
          r.gapAngle = normalizeAngle(r.gapAngle + r.rotSpeed * subDt);
          r.flash = Math.max(0, r.flash - subDt * 3.2);
        }

        const activeRing = activeRingIdx < rings.length ? rings[activeRingIdx] : null;
        if (activeRing) {
          const timeLeft = Math.max(0, durationSec - currentT);
          const lateBoost = timeLeft < 3.2 ? 1.55 : 1.0;
          activeRing.radius = Math.max(
            activeRing.minRadius,
            activeRing.radius - shrinkRate * lateBoost * subDt
          );
          // Smoothly widen gap slightly on high bounce counts or final seconds so every seed pops off
          if (timeLeft < 2.8) {
            activeRing.gapHalf = Math.min(Math.PI * 0.44, activeRing.gapHalf + 0.16 * subDt);
          }
        }

        // Apply gravity and advance orb
        orb.vy += gravity * subDt;
        orb.x += orb.vx * subDt;
        orb.y += orb.vy * subDt;
        orb.glowFlash = Math.max(0, orb.glowFlash - subDt * 4.5);

        if (activeRing) {
          const dx = orb.x - cx;
          const dy = orb.y - cy;
          const dist = Math.hypot(dx, dy) || 0.0001;

          if (dist + orb.radius >= activeRing.radius) {
            const theta = Math.atan2(dy, dx);
            const angDiff = Math.abs(normalizeAngle(theta - activeRing.gapAngle));
            const radialDot = (dx * orb.vx + dy * orb.vy) / dist;
            const edgeAllowance = Math.atan2(orb.radius * 0.32, Math.max(24, activeRing.radius));
            const effectiveGapHalf = Math.max(0.14, activeRing.gapHalf - edgeAllowance);

            if (angDiff <= effectiveGapHalf && (radialDot > 0 || dist >= activeRing.radius)) {
              // Escaping through the glowing gap!
              if (dist >= activeRing.radius + orb.radius * 0.05) {
                shatterRing(activeRing, currentT);
              }
            } else if (angDiff <= activeRing.gapHalf && dist >= activeRing.radius + orb.radius * 0.25) {
              shatterRing(activeRing, currentT);
            } else {
              // Bounce cleanly off solid neon arc
              const nx = -dx / dist;
              const ny = -dy / dist;

              // Place orb back inside inner surface
              const safeR = Math.max(orb.radius + 1, activeRing.radius - orb.radius - 0.5);
              orb.x = cx - nx * safeR;
              orb.y = cy - ny * safeR;

              const dot = orb.vx * nx + orb.vy * ny;
              if (dot < 0) {
                orb.vx -= 2 * dot * nx;
                orb.vy -= 2 * dot * ny;
              }

              // Tangential spin transfer from rotating ring + tiny seeded jitter to avoid stale loops
              const tx = -ny;
              const ty = nx;
              const spinKick = activeRing.rotSpeed * 28 * scale;
              orb.vx += tx * spinKick;
              orb.vy += ty * spinKick;

              // Prevent rolling along bottom: enforce strong inward bounce component
              const postInward = orb.vx * nx + orb.vy * ny;
              const curSpd = Math.hypot(orb.vx, orb.vy) || initSpeed;
              const minInward = Math.max(185 * scale, curSpd * 0.44);
              if (postInward < minInward) {
                const add = minInward - postInward;
                orb.vx += nx * add;
                orb.vy += ny * add;
              }

              // Tiny seeded angle perturbation
              const jitter = rng.range(-0.045, 0.045);
              const cosJ = Math.cos(jitter);
              const sinJ = Math.sin(jitter);
              const nvx = orb.vx * cosJ - orb.vy * sinJ;
              const nvy = orb.vx * sinJ + orb.vy * cosJ;

              const minSpeed = (295 + activeRingIdx * 24) * scale;
              const nextSpeed = clamp(Math.hypot(nvx, nvy) * speedBoost, minSpeed, maxSpeed);
              const norm = Math.hypot(nvx, nvy) || 1;
              orb.vx = (nvx / norm) * nextSpeed;
              orb.vy = (nvy / norm) * nextSpeed;

              currentSpeed = nextSpeed;
              if (nextSpeed > maxRecordedSpeed) maxRecordedSpeed = nextSpeed;

              bounces += 1;
              activeRing.bouncesOnRing += 1;
              activeRing.flash = 1.0;
              activeRing.hitAngle = theta;
              orb.glowFlash = 1.0;

              // Gently widen gap after prolonged bounces on the same ring to keep momentum thrilling
              if (activeRing.bouncesOnRing >= 7) {
                activeRing.gapHalf = Math.min(Math.PI * 0.42, activeRing.gapHalf + 0.024);
              }

              const hitX = cx + Math.cos(theta) * activeRing.radius;
              const hitY = cy + Math.sin(theta) * activeRing.radius;
              const spdRatio = nextSpeed / initSpeed;

              shakeMag = Math.max(shakeMag, clamp(2.5 + spdRatio * 1.4, 2.5, 7.5) * scale);
              bgPulse = Math.max(bgPulse, 0.35);

              spawnParticles(hitX, hitY, activeRing.color, 13, 75, 250, 0.25, 0.65);
              shockwaves.push({
                x: hitX,
                y: hitY,
                radius: orb.radius * 0.9,
                maxRadius: (48 + spdRatio * 16) * scale,
                color: activeRing.color,
                lineWidth: 2.6 * scale,
                age: 0,
                life: 0.34,
              });

              if (bounces % 8 === 0) {
                spawnPopup(hitX, hitY - 12 * scale, `${spdRatio.toFixed(1)}x SPEED!`, activeRing.color, false);
              }

              emitBounceMusic(currentT, spdRatio);
            }
          }
        } else {
          // Hyper-escaped free-flight inside play area energy walls
          const minX = layout.playArea.x + orb.radius + 8 * scale;
          const maxX = layout.playArea.x + layout.playArea.width - orb.radius - 8 * scale;
          const minY = layout.playArea.y + orb.radius + 8 * scale;
          const maxY = layout.playArea.y + layout.playArea.height - orb.radius - 8 * scale;
          let wallHit = false;
          if (orb.x < minX) {
            orb.x = minX;
            orb.vx = Math.abs(orb.vx);
            wallHit = true;
          } else if (orb.x > maxX) {
            orb.x = maxX;
            orb.vx = -Math.abs(orb.vx);
            wallHit = true;
          }
          if (orb.y < minY) {
            orb.y = minY;
            orb.vy = Math.abs(orb.vy);
            wallHit = true;
          } else if (orb.y > maxY) {
            orb.y = maxY;
            orb.vy = -Math.max(260 * scale, Math.abs(orb.vy));
            wallHit = true;
          }
          if (wallHit) {
            bounces += 1;
            const col = RING_PALETTE[bounces % RING_PALETTE.length];
            orb.color = col;
            spawnParticles(orb.x, orb.y, col, 16, 90, 260, 0.3, 0.7);
            emitBounceMusic(currentT, maxRecordedSpeed / initSpeed);
          }

          // Celebratory periodic fireworks
          fireworkTimer += subDt;
          if (fireworkTimer >= 0.42) {
            fireworkTimer = 0;
            const fx = cx + rng.range(-maxOuterRadius * 0.75, maxOuterRadius * 0.75);
            const fy = cy + rng.range(-maxOuterRadius * 0.65, maxOuterRadius * 0.65);
            const col = RING_PALETTE[rng.int(0, RING_PALETTE.length - 1)];
            spawnParticles(fx, fy, col, 20, 70, 220, 0.35, 0.8);
            shockwaves.push({
              x: fx,
              y: fy,
              radius: 6 * scale,
              maxRadius: 72 * scale,
              color: col,
              lineWidth: 2.2 * scale,
              age: 0,
              life: 0.42,
            });
          }
        }
      }

      function step(dt) {
        const substeps = Math.max(4, Math.ceil(dt * 240));
        const subDt = dt / substeps;
        for (let s = 0; s < substeps; s++) {
          stepSub(subDt, elapsedSec + s * subDt);
        }
        elapsedSec += dt;
        currentSpeed = Math.hypot(orb.vx, orb.vy);
        if (currentSpeed > maxRecordedSpeed) maxRecordedSpeed = currentSpeed;

        // Append orb trail point
        trail.push({ x: orb.x, y: orb.y, color: orb.color });
        if (trail.length > MAX_TRAIL) trail.shift();

        // Update particles
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vx *= Math.pow(0.18, dt);
          p.vy *= Math.pow(0.18, dt);
          p.life -= dt;
          if (p.life <= 0) particles.splice(i, 1);
        }

        // Update ring shards
        for (let i = shards.length - 1; i >= 0; i--) {
          const sh = shards[i];
          sh.x += sh.vx * dt;
          sh.y += sh.vy * dt;
          sh.vx *= Math.pow(0.32, dt);
          sh.vy *= Math.pow(0.32, dt);
          sh.angle += sh.vAngle * dt;
          sh.life -= dt;
          if (sh.life <= 0) shards.splice(i, 1);
        }

        // Update shockwaves
        for (let i = shockwaves.length - 1; i >= 0; i--) {
          const sw = shockwaves[i];
          sw.age += dt;
          if (sw.age >= sw.life) shockwaves.splice(i, 1);
        }

        // Update floating popups
        for (let i = popups.length - 1; i >= 0; i--) {
          const pop = popups[i];
          pop.y += pop.vy * dt;
          pop.age += dt;
          if (pop.age >= pop.life) popups.splice(i, 1);
        }

        // Decay screen shake and background pulse
        shakeMag *= Math.pow(0.004, dt);
        if (shakeMag < 0.15) shakeMag = 0;
        bgPulse = Math.max(0, bgPulse - dt * 2.4);

        // If episode reaches near end and hasn't broken all rings, prepare crisp closing summary banner
        if (!bannerState && elapsedSec >= durationSec - 1.55) {
          bannerState = {
            headline: ringsBroken > 0 ? `${ringsBroken} / ${ringCount} RINGS BROKEN!` : `${bounces} NEON BOUNCES!`,
            subline: `Peak ${(maxRecordedSpeed / initSpeed).toFixed(1)}x Speed • Try Seed #${config.seed}`,
            accentColor: orb.color,
            secondaryColor: '#ff2bd6',
            startSec: elapsedSec,
          };
        }
      }

      function drawRightRingTracker(ctx) {
        // Balanced right-side visual ring ladder in wide 16:9 mode
        if (isPortrait || width / height < 1.35) return;
        const panelW = Math.round(142 * scale);
        const rowH = Math.round(32 * scale);
        const pad = Math.round(14 * scale);
        const panelH = ringCount * rowH + pad * 2 + 24 * scale;
        const x = width - layout.padX - panelW;
        const y = Math.round((height - panelH) * 0.5);

        ctx.save();
        drawRoundedRect(ctx, x, y, panelW, panelH, 16 * scale);
        ctx.fillStyle = 'rgba(8, 13, 30, 0.72)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(130, 175, 255, 0.28)';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.font = `800 ${Math.round(10.5 * scale)}px "Inter", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(185, 206, 240, 0.86)';
        ctx.fillText('NEON RINGS', x + panelW * 0.5, y + 18 * scale);

        for (let i = 0; i < ringCount; i++) {
          const r = rings[i];
          const ry = y + 36 * scale + i * rowH;
          const isCurrent = i === activeRingIdx;

          drawRoundedRect(ctx, x + 12 * scale, ry, panelW - 24 * scale, rowH - 6 * scale, 8 * scale);
          ctx.fillStyle = r.broken
            ? hexToRgba(r.color, 0.14)
            : isCurrent
              ? hexToRgba(r.color, 0.25)
              : 'rgba(255, 255, 255, 0.04)';
          ctx.fill();
          ctx.strokeStyle = r.broken
            ? hexToRgba(r.color, 0.28)
            : isCurrent
              ? r.color
              : 'rgba(255, 255, 255, 0.12)';
          ctx.lineWidth = isCurrent ? 1.8 : 1;
          ctx.stroke();

          ctx.textAlign = 'left';
          ctx.font = `700 ${Math.round(11 * scale)}px "JetBrains Mono", monospace`;
          ctx.fillStyle = r.broken ? hexToRgba(r.color, 0.65) : '#ffffff';
          ctx.fillText(`R${i + 1}`, x + 22 * scale, ry + (rowH - 6 * scale) * 0.5);

          ctx.textAlign = 'right';
          ctx.font = `800 ${Math.round(10 * scale)}px "Inter", sans-serif`;
          ctx.fillStyle = r.broken ? '#10f9a0' : isCurrent ? r.color : 'rgba(160, 178, 212, 0.65)';
          ctx.fillText(
            r.broken ? 'BROKEN' : isCurrent ? 'ACTIVE' : 'LOCKED',
            x + panelW - 20 * scale,
            ry + (rowH - 6 * scale) * 0.5
          );
        }
        ctx.restore();
      }

      function render(ctx, meta = {}) {
        const isCapture = Boolean(meta.isCapture);
        const activeColor = activeRingIdx < rings.length ? rings[activeRingIdx].color : '#ffe97d';

        // Deterministic micro camera shake from elapsedSec
        const shakeX = shakeMag > 0 ? Math.sin(elapsedSec * 97.3) * shakeMag : 0;
        const shakeY = shakeMag > 0 ? Math.cos(elapsedSec * 83.1) * shakeMag : 0;

        drawNeonBackground(ctx, width, height, elapsedSec, {
          accentColor: activeColor,
          secondaryColor: '#ff2bd6',
          pulse: bgPulse,
        });

        ctx.save();
        ctx.translate(shakeX, shakeY);

        // Subtle center reticle / energy aura behind rings
        const coreGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxOuterRadius * 1.15);
        coreGlow.addColorStop(0, hexToRgba(activeColor, 0.14 + bgPulse * 0.12));
        coreGlow.addColorStop(0.55, hexToRgba(activeColor, 0.04));
        coreGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = coreGlow;
        ctx.beginPath();
        ctx.arc(cx, cy, maxOuterRadius * 1.15, 0, Math.PI * 2);
        ctx.fill();

        // Draw concentric neon rings
        for (let i = rings.length - 1; i >= activeRingIdx; i--) {
          const r = rings[i];
          const isCurrent = i === activeRingIdx;
          const startAngle = r.gapAngle + r.gapHalf;
          const endAngle = r.gapAngle + Math.PI * 2 - r.gapHalf;
          const breathe = isCurrent ? 1 + Math.sin(elapsedSec * 7 + r.pulsePhase) * 0.08 : 1;

          ctx.save();
          ctx.lineCap = 'round';

          // Outer neon bloom pass
          ctx.beginPath();
          ctx.arc(cx, cy, r.radius, startAngle, endAngle);
          ctx.strokeStyle = hexToRgba(r.color, isCurrent ? 0.32 + r.flash * 0.45 : 0.14);
          ctx.lineWidth = (isCurrent ? 14 : 9) * scale * breathe;
          ctx.stroke();

          // Crisp glowing main stroke
          ctx.beginPath();
          ctx.arc(cx, cy, r.radius, startAngle, endAngle);
          ctx.strokeStyle = isCurrent ? r.color : hexToRgba(r.color, 0.42);
          ctx.lineWidth = (isCurrent ? 5.2 : 3.2) * scale;
          ctx.shadowColor = r.color;
          ctx.shadowBlur = (isCurrent ? 18 + r.flash * 14 : 7) * scale;
          ctx.stroke();

          // White-hot inner filament on active ring
          if (isCurrent) {
            ctx.beginPath();
            ctx.arc(cx, cy, r.radius, startAngle, endAngle);
            ctx.strokeStyle = hexToRgba('#ffffff', 0.65 + r.flash * 0.35);
            ctx.lineWidth = 1.8 * scale;
            ctx.shadowBlur = 0;
            ctx.stroke();

            // Glowing beacon caps on both sides of the escape gap
            [startAngle, endAngle].forEach((capA) => {
              const bx = cx + Math.cos(capA) * r.radius;
              const by = cy + Math.sin(capA) * r.radius;
              ctx.beginPath();
              ctx.arc(bx, by, 5.2 * scale, 0, Math.PI * 2);
              ctx.fillStyle = '#ffffff';
              ctx.shadowColor = r.color;
              ctx.shadowBlur = 14 * scale;
              ctx.fill();
            });

            // Impact flash arc along bounce spot
            if (r.flash > 0.02) {
              const arcHalf = 0.24 * r.flash;
              ctx.beginPath();
              ctx.arc(cx, cy, r.radius, r.hitAngle - arcHalf, r.hitAngle + arcHalf);
              ctx.strokeStyle = hexToRgba('#ffffff', r.flash);
              ctx.lineWidth = 9 * scale * r.flash;
              ctx.shadowColor = '#ffffff';
              ctx.shadowBlur = 22 * scale;
              ctx.stroke();
            }
          }

          ctx.restore();
        }

        // Draw shattered ring shards
        for (const sh of shards) {
          const alpha = clamp(sh.life / sh.maxLife, 0, 1);
          ctx.save();
          ctx.translate(sh.x, sh.y);
          ctx.rotate(sh.angle);
          ctx.strokeStyle = hexToRgba(sh.color, alpha);
          ctx.lineWidth = 4.5 * scale * alpha;
          ctx.lineCap = 'round';
          ctx.shadowColor = sh.color;
          ctx.shadowBlur = 12 * scale;
          ctx.beginPath();
          ctx.moveTo(-sh.length * 0.5, 0);
          ctx.lineTo(sh.length * 0.5, 0);
          ctx.stroke();
          ctx.restore();
        }

        // Draw expanding shockwaves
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
          ctx.shadowBlur = 14 * scale * alpha;
          ctx.stroke();
          ctx.restore();
        }

        // Draw tapered neon motion trail
        if (trail.length > 1) {
          ctx.save();
          ctx.lineCap = 'round';
          for (let i = 1; i < trail.length; i++) {
            const p0 = trail[i - 1];
            const p1 = trail[i];
            const frac = i / trail.length;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.strokeStyle = hexToRgba(p1.color, frac * frac * 0.72);
            ctx.lineWidth = orb.radius * 1.55 * frac;
            ctx.stroke();
          }
          ctx.restore();
        }

        // Draw neon spark particles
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

        // Draw the glowing physics orb
        ctx.save();
        const orbScale = 1 + orb.glowFlash * 0.24;
        const rVis = orb.radius * orbScale;

        // Outer additive plasma halo
        const halo = ctx.createRadialGradient(orb.x, orb.y, rVis * 0.2, orb.x, orb.y, rVis * 3.1);
        halo.addColorStop(0, hexToRgba('#ffffff', 0.95));
        halo.addColorStop(0.28, hexToRgba(orb.color, 0.78));
        halo.addColorStop(0.6, hexToRgba(orb.color, 0.22));
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, rVis * 3.1, 0, Math.PI * 2);
        ctx.fill();

        // Crisp neon body + hot core
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, rVis, 0, Math.PI * 2);
        ctx.fillStyle = orb.color;
        ctx.shadowColor = orb.color;
        ctx.shadowBlur = 22 * scale;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(orb.x, orb.y, rVis * 0.56, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.shadowBlur = 0;
        ctx.fill();
        ctx.restore();

        // Floating combo / ring break popups
        for (const pop of popups) {
          const t = pop.age / pop.life;
          const alpha = t < 0.2 ? t / 0.2 : clamp(1 - (t - 0.35) / 0.65, 0, 1);
          const popScale = t < 0.25 ? easeOutBack(t / 0.25) : 1;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(pop.x, pop.y);
          ctx.scale(popScale, popScale);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = `900 ${Math.round((pop.big ? 24 : 16) * scale)}px "Inter", sans-serif`;
          ctx.fillStyle = '#ffffff';
          ctx.shadowColor = pop.color;
          ctx.shadowBlur = 14 * scale;
          ctx.fillText(pop.text, 0, 0);
          ctx.restore();
        }

        ctx.restore(); // end camera shake transform

        // Top HUD + Live Metrics + Bottom CTA Badge
        drawTopHud(ctx, {
          width,
          height,
          title: config.title,
          subtitle: config.subtitle,
          accentColor: activeColor,
          secondaryColor: '#ff2bd6',
          progress: clamp(elapsedSec / durationSec, 0, 1),
          isCapture,
        });

        const speedMult = currentSpeed / initSpeed;
        drawMetricPills(ctx, {
          width,
          height,
          isCapture,
          layoutMode: 'auto',
          metrics: [
            { label: 'Speed', value: `${speedMult.toFixed(1)}x`, color: '#00f5ff' },
            { label: 'Bounces', value: `${bounces}`, color: '#ff2bd6' },
            { label: 'Rings', value: `${ringsBroken}/${ringCount}`, color: '#ffb800' },
          ],
        });

        drawRightRingTracker(ctx);

        drawBottomBadge(ctx, {
          width,
          height,
          text: 'Play this game → Link in Bio',
          channelText: '@NeonSimArcade',
          accentColor: activeColor,
          isCapture,
        });

        // Finale / Full Escape Banner
        if (bannerState) {
          const age = Math.max(0, elapsedSec - bannerState.startSec);
          const alpha = clamp(age / 0.35, 0, 1);
          const popScale = easeOutBack(clamp(age / 0.45, 0, 1));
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

      function onPointerDown(px, py) {
        // Fun interactive impulse toward click when humans play in browser
        const dx = px - orb.x;
        const dy = py - orb.y;
        const dist = Math.hypot(dx, dy) || 1;
        orb.vx += (dx / dist) * 140 * scale;
        orb.vy += (dy / dist) * 140 * scale;
        spawnParticles(px, py, orb.color, 10, 60, 180, 0.25, 0.5);
      }

      function getState() {
        return {
          bounces,
          ringsBroken,
          totalRings: ringCount,
          maxSpeed: Math.round(maxRecordedSpeed),
          currentSpeed: Math.round(currentSpeed),
          speedMultiplier: Number((maxRecordedSpeed / initSpeed).toFixed(2)),
          escapedAll,
          escapedAtSec: escapedAtSec !== null ? Number(escapedAtSec.toFixed(3)) : null,
          winner: escapedAll ? 'ORB ESCAPED' : `RING ${ringsBroken}/${ringCount}`,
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

mountGame(createBounceMelodySpec);
