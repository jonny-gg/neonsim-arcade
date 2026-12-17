import { createWebSynth } from './synth.js';

/**
 * Deterministic PRNG using Mulberry32.
 * Returns a callable rng() in [0, 1) with helper methods attached.
 */
export function createRng(seed = 1) {
  const normalized = (Number.isFinite(Number(seed)) ? Math.floor(Number(seed)) : 1) >>> 0;
  let state = normalized || 0x9e3779b9;

  function rng() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  rng.seed = normalized;
  rng.range = (min, max) => min + rng() * (max - min);
  rng.int = (min, max) => Math.floor(min + rng() * (max - min + 1));
  rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
  rng.chance = (p) => rng() < p;
  return rng;
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function easeOutCubic(t) {
  const u = clamp(t, 0, 1);
  return 1 - Math.pow(1 - u, 3);
}

export function easeOutBack(t) {
  const u = clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2);
}

export function normalizeAngle(angle) {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

export function hexToRgba(hex, alpha = 1) {
  const clean = String(hex || '#00f5ff').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

/**
 * Compute responsive layout regions that look crisp in both 16:9 (1280x720)
 * and 9:16 vertical Shorts (720x1280) as well as interactive browser viewports.
 */
export function getLayoutMetrics(width, height, isCapture = false) {
  const isPortrait = height > width;
  const minDim = Math.min(width, height);
  const scale = clamp(minDim / 720, 0.55, 1.45);
  const padX = Math.round((isPortrait ? 26 : 32) * scale);
  const topY = Math.round((isPortrait ? 44 : 18) * scale);
  const headerHeight = Math.round((isPortrait ? 104 : 78) * scale);
  const bottomReserve = Math.round(
    isCapture
      ? (isPortrait ? 118 : 48) * scale
      : (isPortrait ? 108 : 88) * scale
  );

  const playTop = topY + headerHeight + Math.round((isPortrait ? 68 : 16) * scale);
  const playBottom = height - bottomReserve;
  const playHeight = Math.max(160, playBottom - playTop);
  const playWidth = Math.max(160, width - padX * 2);

  return {
    width,
    height,
    isPortrait,
    minDim,
    scale,
    padX,
    topY,
    headerHeight,
    bottomReserve,
    playArea: {
      x: padX,
      y: playTop,
      width: playWidth,
      height: playHeight,
      cx: width * 0.5,
      cy: playTop + playHeight * 0.5,
    },
  };
}

export function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Draw atmospheric dark-neon radial backdrop with subtle animated blueprint grid.
 * Driven strictly by elapsedSec for 100% deterministic frame rendering.
 */
export function drawNeonBackground(ctx, width, height, elapsedSec = 0, options = {}) {
  const accent = options.accentColor || '#00f5ff';
  const secondary = options.secondaryColor || '#ff2bd6';
  const pulse = options.pulse || 0;

  // Base deep midnight gradient
  const bg = ctx.createRadialGradient(
    width * 0.5,
    height * 0.45,
    Math.min(width, height) * 0.04,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.8
  );
  bg.addColorStop(0, '#0e1635');
  bg.addColorStop(0.55, '#070b1e');
  bg.addColorStop(1, '#03050d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle drifting ambient neon aura clouds
  const driftX = Math.sin(elapsedSec * 0.35) * width * 0.06;
  const driftY = Math.cos(elapsedSec * 0.27) * height * 0.05;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const g1 = ctx.createRadialGradient(
    width * 0.26 + driftX,
    height * 0.32 + driftY,
    0,
    width * 0.26 + driftX,
    height * 0.32 + driftY,
    Math.min(width, height) * 0.52
  );
  g1.addColorStop(0, hexToRgba(accent, 0.1 + pulse * 0.07));
  g1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, width, height);

  const g2 = ctx.createRadialGradient(
    width * 0.76 - driftX,
    height * 0.7 - driftY,
    0,
    width * 0.76 - driftX,
    height * 0.7 - driftY,
    Math.min(width, height) * 0.54
  );
  g2.addColorStop(0, hexToRgba(secondary, 0.09 + pulse * 0.06));
  g2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  // Subtle crisp synthwave grid
  const gridSpacing = Math.round(Math.min(width, height) / 14);
  const offset = (elapsedSec * 14) % gridSpacing;
  ctx.save();
  ctx.strokeStyle = 'rgba(110, 155, 255, 0.055)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = offset; x < width; x += gridSpacing) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let y = offset; y < height; y += gridSpacing) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  ctx.restore();

  // Soft edge vignette for high contrast
  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.35,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.75
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(2,3,10,0.58)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);
}

/**
 * Draw top hook title pill, subtitle, and integrated episode progress bar.
 */
export function drawTopHud(ctx, options) {
  const {
    width,
    height,
    title = 'NeonSim Arcade',
    subtitle = '',
    accentColor = '#00f5ff',
    secondaryColor = '#ff2bd6',
    progress = 0,
    isCapture = false,
  } = options;

  const layout = getLayoutMetrics(width, height, isCapture);
  const { isPortrait, scale, topY, headerHeight } = layout;

  const maxPillW = isPortrait ? width - 40 * scale : Math.min(width - 64 * scale, 760 * scale);
  const pillX = (width - maxPillW) * 0.5;
  const pillY = topY;
  const pillH = headerHeight;
  const radius = 18 * scale;

  ctx.save();

  // Glass backdrop
  drawRoundedRect(ctx, pillX, pillY, maxPillW, pillH, radius);
  ctx.fillStyle = 'rgba(8, 13, 30, 0.78)';
  ctx.fill();

  // Glowing border gradient
  const borderGrad = ctx.createLinearGradient(pillX, pillY, pillX + maxPillW, pillY + pillH);
  borderGrad.addColorStop(0, hexToRgba(accentColor, 0.78));
  borderGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.35)');
  borderGrad.addColorStop(1, hexToRgba(secondaryColor, 0.78));
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.shadowColor = hexToRgba(accentColor, 0.38);
  ctx.shadowBlur = 14 * scale;
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Auto-sizing title font so long hooks never clip
  const textMaxW = maxPillW - 36 * scale;
  let titleSize = Math.round((isPortrait ? 27 : 25) * scale);
  ctx.font = `800 ${titleSize}px "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif`;
  while (titleSize > 14 && ctx.measureText(title).width > textMaxW) {
    titleSize -= 1;
    ctx.font = `800 ${titleSize}px "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif`;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const titleY = subtitle ? pillY + pillH * 0.38 : pillY + pillH * 0.48;
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = hexToRgba(accentColor, 0.45);
  ctx.shadowBlur = 10 * scale;
  ctx.fillText(title, width * 0.5, titleY);
  ctx.shadowBlur = 0;

  if (subtitle) {
    let subSize = Math.round((isPortrait ? 15 : 13.5) * scale);
    ctx.font = `600 ${subSize}px "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif`;
    while (subSize > 10 && ctx.measureText(subtitle).width > textMaxW) {
      subSize -= 1;
      ctx.font = `600 ${subSize}px "Inter", "SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif`;
    }
    ctx.fillStyle = 'rgba(205, 224, 255, 0.88)';
    ctx.fillText(subtitle, width * 0.5, pillY + pillH * 0.72);
  }

  // Sleek episode progress bar along pill bottom
  const barMargin = 18 * scale;
  const barW = maxPillW - barMargin * 2;
  const barH = Math.max(3, 4 * scale);
  const barX = pillX + barMargin;
  const barY = pillY + pillH - barH - 6 * scale;

  drawRoundedRect(ctx, barX, barY, barW, barH, barH * 0.5);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fill();

  const fillW = Math.max(barH, barW * clamp(progress, 0, 1));
  drawRoundedRect(ctx, barX, barY, fillW, barH, barH * 0.5);
  const progGrad = ctx.createLinearGradient(barX, barY, barX + barW, barY);
  progGrad.addColorStop(0, accentColor);
  progGrad.addColorStop(1, secondaryColor);
  ctx.fillStyle = progGrad;
  ctx.fill();

  ctx.restore();

  return {
    pillX,
    pillY,
    pillW: maxPillW,
    pillH,
    bottomY: pillY + pillH,
  };
}

/**
 * Draw live metric badges (e.g., SPEED / BOUNCES / RINGS).
 * layoutMode: 'auto' | 'row' | 'flank'
 */
export function drawMetricPills(ctx, options) {
  const {
    width,
    height,
    metrics = [],
    isCapture = false,
    layoutMode = 'auto',
    yOverride = null,
  } = options;

  if (!metrics.length) return;
  const layout = getLayoutMetrics(width, height, isCapture);
  const { isPortrait, scale, topY, headerHeight, padX } = layout;

  const useFlank = layoutMode === 'flank' || (layoutMode === 'auto' && !isPortrait && width / height >= 1.35);

  ctx.save();

  if (useFlank) {
    // Left flank cards for clean 16:9 composition leaving full vertical center for arena
    const cardW = Math.round(154 * scale);
    const cardH = Math.round(58 * scale);
    const gap = Math.round(12 * scale);
    const startX = padX;
    const totalH = metrics.length * cardH + (metrics.length - 1) * gap;
    const startY = Math.round((height - totalH) * 0.5);

    metrics.forEach((m, idx) => {
      const y = startY + idx * (cardH + gap);
      const col = m.color || '#00f5ff';
      drawRoundedRect(ctx, startX, y, cardW, cardH, 14 * scale);
      ctx.fillStyle = 'rgba(8, 13, 30, 0.76)';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(col, 0.55);
      ctx.lineWidth = Math.max(1.2, 1.5 * scale);
      ctx.stroke();

      // Left neon accent stripe
      drawRoundedRect(ctx, startX + 7 * scale, y + 10 * scale, 4 * scale, cardH - 20 * scale, 2 * scale);
      ctx.fillStyle = col;
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(10.5 * scale)}px "Inter", sans-serif`;
      ctx.fillStyle = 'rgba(175, 196, 232, 0.85)';
      ctx.fillText(String(m.label || '').toUpperCase(), startX + 20 * scale, y + 19 * scale);

      ctx.font = `800 ${Math.round(21 * scale)}px "JetBrains Mono", "SF Mono", monospace`;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = hexToRgba(col, 0.45);
      ctx.shadowBlur = 8 * scale;
      ctx.fillText(String(m.value ?? ''), startX + 20 * scale, y + 41 * scale);
      ctx.shadowBlur = 0;
    });
  } else {
    // Horizontal centered row (ideal for 9:16 vertical Shorts or compact bar)
    const gap = Math.round(10 * scale);
    const availW = Math.min(width - padX * 2, (isPortrait ? 660 : 620) * scale);
    const pillW = Math.floor((availW - gap * (metrics.length - 1)) / metrics.length);
    const pillH = Math.round(52 * scale);
    const totalW = pillW * metrics.length + gap * (metrics.length - 1);
    const startX = (width - totalW) * 0.5;
    const y = yOverride !== null ? yOverride : topY + headerHeight + Math.round(12 * scale);

    metrics.forEach((m, idx) => {
      const x = startX + idx * (pillW + gap);
      const col = m.color || '#00f5ff';
      drawRoundedRect(ctx, x, y, pillW, pillH, 13 * scale);
      ctx.fillStyle = 'rgba(8, 13, 30, 0.78)';
      ctx.fill();
      ctx.strokeStyle = hexToRgba(col, 0.55);
      ctx.lineWidth = Math.max(1.2, 1.5 * scale);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(10.5 * scale)}px "Inter", sans-serif`;
      ctx.fillStyle = 'rgba(175, 196, 232, 0.86)';
      ctx.fillText(String(m.label || '').toUpperCase(), x + pillW * 0.5, y + 16 * scale);

      ctx.font = `800 ${Math.round(19 * scale)}px "JetBrains Mono", "SF Mono", monospace`;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = hexToRgba(col, 0.45);
      ctx.shadowBlur = 8 * scale;
      ctx.fillText(String(m.value ?? ''), x + pillW * 0.5, y + 36 * scale);
      ctx.shadowBlur = 0;
    });
  }

  ctx.restore();
}

/**
 * Draw animated multi-faction territory percentage bar with leader highlight.
 */
export function drawTerritoryBar(ctx, options) {
  const { x, y, w, h, factions = [], scale = 1 } = options;
  if (!factions.length) return;

  const total = factions.reduce((sum, f) => sum + Math.max(0, f.displayShare ?? f.share ?? 0), 0) || 1;
  let leaderIdx = 0;
  factions.forEach((f, i) => {
    if ((f.share ?? 0) > (factions[leaderIdx].share ?? 0)) leaderIdx = i;
  });

  ctx.save();

  // Outer frame
  const radius = Math.min(12 * scale, h * 0.5);
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.fillStyle = 'rgba(8, 12, 28, 0.88)';
  ctx.fill();

  // Clip segmented bar inside rounded rect
  ctx.save();
  drawRoundedRect(ctx, x + 2, y + 2, w - 4, h - 4, Math.max(4, radius - 2));
  ctx.clip();

  let cursorX = x + 2;
  const innerW = w - 4;
  factions.forEach((f, idx) => {
    const ratio = Math.max(0, (f.displayShare ?? f.share ?? 0)) / total;
    const segW = idx === factions.length - 1 ? (x + w - 2) - cursorX : innerW * ratio;
    if (segW > 0.5) {
      const grad = ctx.createLinearGradient(cursorX, y, cursorX, y + h);
      grad.addColorStop(0, f.glowColor || f.color);
      grad.addColorStop(0.55, f.color);
      grad.addColorStop(1, f.darkColor || f.color);
      ctx.fillStyle = grad;
      ctx.fillRect(cursorX, y + 2, segW + 0.5, h - 4);

      // Subtle glossy highlight strip
      ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.fillRect(cursorX, y + 2, segW, Math.max(2, h * 0.22));

      // Label inside segment if wide enough
      const pct = Math.round((f.share ?? 0) * 100);
      if (segW >= 46 * scale) {
        ctx.font = `800 ${Math.round(13 * scale)}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#040814';
        ctx.fillText(`${pct}%`, cursorX + segW * 0.5, y + h * 0.52);
      }
    }
    cursorX += segW;
  });
  ctx.restore();

  // Crisp glowing border
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.strokeStyle = hexToRgba(factions[leaderIdx].color, 0.72);
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.stroke();

  // Legend row below the bar for crystal clarity even when a faction is tiny
  const legendY = y + h + 15 * scale;
  const itemW = w / factions.length;
  factions.forEach((f, idx) => {
    const cx = x + itemW * (idx + 0.5);
    const pct = ((f.share ?? 0) * 100).toFixed(1);
    const isLeader = idx === leaderIdx;
    const dotR = 4.5 * scale;

    ctx.font = `${isLeader ? 800 : 700} ${Math.round(12 * scale)}px "Inter", sans-serif`;
    const labelText = `${isLeader ? '★ ' : ''}${f.name.toUpperCase()} ${pct}%`;
    const textW = ctx.measureText(labelText).width;
    const dotX = cx - textW * 0.5 - dotR * 2;

    ctx.beginPath();
    ctx.arc(dotX, legendY, dotR, 0, Math.PI * 2);
    ctx.fillStyle = f.color;
    ctx.shadowColor = f.color;
    ctx.shadowBlur = isLeader ? 10 * scale : 4 * scale;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isLeader ? '#ffffff' : 'rgba(205, 220, 245, 0.85)';
    ctx.fillText(labelText, cx + dotR, legendY);
  });

  ctx.restore();
}

/**
 * Draw subtle bottom CTA badge ("Play this game -> Link in Bio").
 */
export function drawBottomBadge(ctx, options) {
  const {
    width,
    height,
    text = 'Play this game → Link in Bio',
    channelText = '@NeonSimArcade',
    accentColor = '#00f5ff',
    isCapture = false,
  } = options;

  const layout = getLayoutMetrics(width, height, isCapture);
  const { isPortrait, scale } = layout;

  // Position cleanly above YouTube Shorts overlay or interactive control bar
  const badgeY = isCapture
    ? (isPortrait ? height - 74 * scale : height - 26 * scale)
    : (isPortrait ? height - 86 * scale : height - 72 * scale);

  const fontSize = Math.round((isPortrait ? 14 : 12.5) * scale);
  ctx.save();
  ctx.font = `700 ${fontSize}px "Inter", -apple-system, sans-serif`;
  const combined = `${text}   •   ${channelText}`;
  const textW = ctx.measureText(combined).width;
  const pillW = Math.min(width - 32 * scale, textW + 34 * scale);
  const pillH = Math.round(32 * scale);
  const pillX = (width - pillW) * 0.5;
  const pillY = badgeY - pillH * 0.5;

  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH * 0.5);
  ctx.fillStyle = 'rgba(7, 11, 26, 0.72)';
  ctx.fill();
  ctx.strokeStyle = hexToRgba(accentColor, 0.36);
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(232, 244, 255, 0.9)';
  ctx.fillText(combined, width * 0.5, badgeY + 0.5);
  ctx.restore();
}

/**
 * Draw dramatic center callout banner for surges, breakouts, and winners.
 */
export function drawCenterBanner(ctx, options) {
  const {
    width,
    height,
    headline,
    subline = '',
    accentColor = '#00f5ff',
    secondaryColor = '#ff2bd6',
    alpha = 1,
    popScale = 1,
  } = options;

  if (alpha <= 0.01 || !headline) return;
  const scale = clamp(Math.min(width, height) / 720, 0.55, 1.45);
  const cx = width * 0.5;
  const cy = height * 0.5;

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.translate(cx, cy);
  ctx.scale(popScale, popScale);

  const boxW = Math.min(width * 0.84, 520 * scale);
  const boxH = Math.round((subline ? 116 : 82) * scale);

  drawRoundedRect(ctx, -boxW * 0.5, -boxH * 0.5, boxW, boxH, 22 * scale);
  ctx.fillStyle = 'rgba(6, 10, 26, 0.88)';
  ctx.shadowColor = hexToRgba(accentColor, 0.55);
  ctx.shadowBlur = 28 * scale;
  ctx.fill();
  ctx.shadowBlur = 0;

  const grad = ctx.createLinearGradient(-boxW * 0.5, 0, boxW * 0.5, 0);
  grad.addColorStop(0, accentColor);
  grad.addColorStop(1, secondaryColor);
  ctx.strokeStyle = grad;
  ctx.lineWidth = 2.5 * scale;
  ctx.stroke();

  let headSize = Math.round(32 * scale);
  ctx.font = `900 ${headSize}px "Inter", -apple-system, sans-serif`;
  while (headSize > 16 && ctx.measureText(headline).width > boxW - 40 * scale) {
    headSize -= 1;
    ctx.font = `900 ${headSize}px "Inter", -apple-system, sans-serif`;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = hexToRgba(accentColor, 0.65);
  ctx.shadowBlur = 14 * scale;
  ctx.fillText(headline, 0, subline ? -14 * scale : 0);
  ctx.shadowBlur = 0;

  if (subline) {
    ctx.font = `700 ${Math.round(16 * scale)}px "Inter", -apple-system, sans-serif`;
    ctx.fillStyle = 'rgba(214, 232, 255, 0.92)';
    ctx.fillText(subline, 0, 24 * scale);
  }

  ctx.restore();
}

function parseQueryOverrides() {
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

/**
 * Dual-mode game harness.
 * - Headless capture mode (?capture=1): hides interactive UI, no rAF, exposes window.__GAME_HARNESS__.
 * - Interactive browser mode: rAF loop, live WebAudio synth on user gesture, toggleable floating control bar.
 */
export function mountGame(gameFactory) {
  const spec = typeof gameFactory === 'function' ? gameFactory() : gameFactory;
  const { isCapture, overrides } = parseQueryOverrides();

  document.body.classList.add('game-page');
  if (isCapture) {
    document.body.classList.add('capture-mode');
  }

  let canvas = document.getElementById('game-canvas');
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'game-canvas';
    document.body.appendChild(canvas);
  }

  const ctx = canvas.getContext('2d', { alpha: false });
  const synth = isCapture ? null : createWebSynth();

  let currentConfig = null;
  let rng = null;
  let instance = null;
  let noteEvents = [];
  let simTimeSec = 0;
  let ready = false;
  let dpr = 1;

  function buildMergedConfig(rawConfig = {}) {
    const base = spec.defaultConfig || {};
    const mergedParams = {
      ...(base.params || {}),
      ...(rawConfig.params || {}),
    };
    const defaultW = isCapture ? 1280 : Math.max(320, window.innerWidth || 1280);
    const defaultH = isCapture ? 720 : Math.max(320, window.innerHeight || 720);

    return {
      gameId: rawConfig.gameId || spec.id || base.gameId || 'unknown',
      seed: Number.isFinite(Number(rawConfig.seed)) ? Math.floor(Number(rawConfig.seed)) : (base.seed ?? 202601),
      width: Number.isFinite(Number(rawConfig.width)) ? Math.floor(Number(rawConfig.width)) : defaultW,
      height: Number.isFinite(Number(rawConfig.height)) ? Math.floor(Number(rawConfig.height)) : defaultH,
      durationSec: Number.isFinite(Number(rawConfig.durationSec)) && Number(rawConfig.durationSec) > 0
        ? Number(rawConfig.durationSec)
        : (base.durationSec ?? 18),
      title: rawConfig.title ?? base.title ?? spec.name ?? 'NeonSim Arcade',
      subtitle: rawConfig.subtitle ?? base.subtitle ?? '',
      params: mergedParams,
    };
  }

  function resizeCanvas(width, height) {
    if (isCapture) {
      dpr = 1;
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    } else {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function emitNote(evt) {
    if (!evt || !Number.isFinite(evt.midi)) return;
    const eventTime = Number.isFinite(evt.timeSec) ? evt.timeSec : simTimeSec;
    const normalized = {
      timeSec: Number(Math.max(0, eventTime).toFixed(4)),
      midi: Math.round(evt.midi),
      durationSec: Number(clamp(evt.durationSec ?? 0.22, 0.04, 3.0).toFixed(4)),
      velocity: Number(clamp(evt.velocity ?? 0.72, 0.05, 1.0).toFixed(3)),
      instrument: evt.instrument || 'pluck',
    };
    noteEvents.push(normalized);

    if (!isCapture && synth && synth.isUnlocked() && !synth.isMuted()) {
      const delaySec = Math.max(0, normalized.timeSec - simTimeSec);
      synth.playNote(normalized, delaySec);
    }
  }

  function initSimulation(config = {}) {
    currentConfig = buildMergedConfig(config);
    resizeCanvas(currentConfig.width, currentConfig.height);
    rng = createRng(currentConfig.seed);
    noteEvents = [];
    simTimeSec = 0;

    instance = spec.createInstance(currentConfig, rng, emitNote);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    instance.render(ctx, {
      isCapture,
      width: currentConfig.width,
      height: currentConfig.height,
      elapsedSec: simTimeSec,
    });
    return getState();
  }

  function stepSimulation(dt) {
    if (!instance) {
      initSimulation(overrides);
    }
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 1 / 30;
    instance.step(safeDt, simTimeSec);
    simTimeSec += safeDt;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    instance.render(ctx, {
      isCapture,
      width: currentConfig.width,
      height: currentConfig.height,
      elapsedSec: simTimeSec,
    });
    return getState();
  }

  function getNoteEvents() {
    return noteEvents.map((e) => ({ ...e }));
  }

  function getState() {
    const inner = instance && typeof instance.getState === 'function' ? instance.getState() : {};
    return {
      gameId: currentConfig?.gameId || spec.id,
      seed: currentConfig?.seed ?? 0,
      width: currentConfig?.width ?? canvas.width,
      height: currentConfig?.height ?? canvas.height,
      elapsedSec: Number(simTimeSec.toFixed(4)),
      durationSec: currentConfig?.durationSec ?? 18,
      finished: simTimeSec + 1e-6 >= (currentConfig?.durationSec ?? 18),
      noteCount: noteEvents.length,
      ...inner,
    };
  }

  function isReady() {
    return ready;
  }

  const harness = {
    init: initSimulation,
    step: stepSimulation,
    getState,
    getNoteEvents,
    isReady,
  };

  window.__GAME_HARNESS__ = harness;

  // Render initial frame 0 with defaults (in capture mode, caller will invoke harness.init(config))
  initSimulation(overrides);
  ready = true;

  if (isCapture) {
    return harness;
  }

  // --- Interactive Browser Mode ---
  const speeds = [0.5, 1, 1.5, 2];
  let speedIdx = 1;
  let paused = Boolean(spec.startPausedInteractive);
  let controlsVisible = true;
  let holdAfterEndSec = 0;

  const wrap = document.createElement('div');
  wrap.className = 'ns-controls-wrap';

  const soundHint = document.createElement('button');
  soundHint.type = 'button';
  soundHint.className = 'ns-sound-hint';
  soundHint.textContent = '🔊 Click anywhere to unlock live synth audio';
  wrap.appendChild(soundHint);

  const bar = document.createElement('div');
  bar.className = 'ns-control-bar';

  const seedTag = document.createElement('span');
  seedTag.className = 'ns-seed-tag';
  const updateSeedBadge = () => {
    seedTag.textContent = `SEED #${currentConfig.seed}`;
  };
  updateSeedBadge();

  const restartBtn = document.createElement('button');
  restartBtn.type = 'button';
  restartBtn.className = 'ns-btn primary';
  restartBtn.textContent = '↻ Restart';

  const randomSeedBtn = document.createElement('button');
  randomSeedBtn.type = 'button';
  randomSeedBtn.className = 'ns-btn';
  randomSeedBtn.textContent = '🎲 Random Seed';

  const speedBtn = document.createElement('button');
  speedBtn.type = 'button';
  speedBtn.className = 'ns-btn';
  speedBtn.textContent = `⚡ ${speeds[speedIdx]}x`;

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'ns-btn';
  muteBtn.textContent = '🔊 Sound';

  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'ns-btn';
  pauseBtn.textContent = paused ? '▶ Play' : '⏸ Pause';
  pauseBtn.classList.toggle('active', paused);

  function setPausedState(nextPaused) {
    paused = Boolean(nextPaused);
    pauseBtn.textContent = paused ? '▶ Play' : '⏸ Pause';
    pauseBtn.classList.toggle('active', paused);
  }

  harness.setPaused = setPausedState;
  harness.isPaused = () => paused;
  harness.startFresh = (extraConfig = {}) => {
    tryUnlockAudio();
    holdAfterEndSec = 0;
    setPausedState(false);
    initSimulation({
      ...currentConfig,
      ...extraConfig,
      width: Math.max(320, window.innerWidth),
      height: Math.max(320, window.innerHeight),
    });
    updateSeedBadge();
  };

  const hubLink = document.createElement('a');
  hubLink.className = 'ns-btn';
  hubLink.href = '../index.html';
  hubLink.textContent = '← Arcade Hub';

  bar.append(seedTag, restartBtn, randomSeedBtn, speedBtn, pauseBtn, muteBtn, hubLink);
  wrap.appendChild(bar);
  document.body.appendChild(wrap);

  const toggleFab = document.createElement('button');
  toggleFab.type = 'button';
  toggleFab.className = 'ns-toggle-fab';
  toggleFab.textContent = 'Hide UI';
  document.body.appendChild(toggleFab);

  async function tryUnlockAudio() {
    if (!synth) return;
    const ok = await synth.unlock();
    if (ok) {
      soundHint.classList.add('hidden');
    }
  }

  function updateMuteLabel() {
    if (!synth) return;
    const isMuted = synth.isMuted();
    muteBtn.textContent = isMuted ? '🔇 Muted' : '🔊 Sound';
    muteBtn.classList.toggle('active', isMuted);
  }

  soundHint.addEventListener('click', () => {
    tryUnlockAudio();
  });

  restartBtn.addEventListener('click', () => {
    tryUnlockAudio();
    holdAfterEndSec = 0;
    paused = false;
    pauseBtn.textContent = '⏸ Pause';
    initSimulation({ ...currentConfig, width: window.innerWidth, height: window.innerHeight });
    updateSeedBadge();
  });

  randomSeedBtn.addEventListener('click', () => {
    tryUnlockAudio();
    holdAfterEndSec = 0;
    paused = false;
    pauseBtn.textContent = '⏸ Pause';
    const nextSeed = Math.floor(100000 + Math.random() * 899999);
    initSimulation({
      ...currentConfig,
      seed: nextSeed,
      width: window.innerWidth,
      height: window.innerHeight,
    });
    updateSeedBadge();
  });

  speedBtn.addEventListener('click', () => {
    tryUnlockAudio();
    speedIdx = (speedIdx + 1) % speeds.length;
    speedBtn.textContent = `⚡ ${speeds[speedIdx]}x`;
  });

  pauseBtn.addEventListener('click', () => {
    tryUnlockAudio();
    paused = !paused;
    pauseBtn.textContent = paused ? '▶ Play' : '⏸ Pause';
    pauseBtn.classList.toggle('active', paused);
  });

  muteBtn.addEventListener('click', async () => {
    await tryUnlockAudio();
    synth.setMuted(!synth.isMuted());
    updateMuteLabel();
  });

  toggleFab.addEventListener('click', () => {
    controlsVisible = !controlsVisible;
    bar.classList.toggle('collapsed', !controlsVisible);
    toggleFab.textContent = controlsVisible ? 'Hide UI' : 'Controls';
  });

  canvas.addEventListener('contextmenu', (e) => {
    if (instance && typeof instance.onPointerDown === 'function') {
      e.preventDefault();
    }
  });

  canvas.addEventListener('pointerdown', (e) => {
    tryUnlockAudio();
    if (instance && typeof instance.onPointerDown === 'function') {
      const rect = canvas.getBoundingClientRect();
      instance.onPointerDown(e.clientX - rect.left, e.clientY - rect.top, { button: e.button });
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      paused = !paused;
      pauseBtn.textContent = paused ? '▶ Play' : '⏸ Pause';
      pauseBtn.classList.toggle('active', paused);
    } else if (e.key === 'r' || e.key === 'R') {
      restartBtn.click();
    } else if (e.key === 'm' || e.key === 'M') {
      muteBtn.click();
    }
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      holdAfterEndSec = 0;
      initSimulation({
        ...currentConfig,
        width: Math.max(320, window.innerWidth),
        height: Math.max(320, window.innerHeight),
      });
    }, 120);
  });

  let lastFrameMs = performance.now();
  function loop(nowMs) {
    const rawDt = Math.min(0.05, Math.max(0, (nowMs - lastFrameMs) / 1000));
    lastFrameMs = nowMs;

    if (!paused && rawDt > 0) {
      const stepDt = rawDt * speeds[speedIdx];
      if (simTimeSec < currentConfig.durationSec) {
        stepSimulation(stepDt);
      } else {
        // Keep finale celebration animating briefly; only auto-loop if spec doesn't manage its own end screen
        stepSimulation(stepDt * 0.5);
        holdAfterEndSec += rawDt;
        if (!spec.manualEndLoop && holdAfterEndSec >= 3.8) {
          holdAfterEndSec = 0;
          const nextSeed = ((currentConfig.seed + 7919) % 899999) + 100000;
          initSimulation({
            ...currentConfig,
            seed: nextSeed,
            width: Math.max(320, window.innerWidth),
            height: Math.max(320, window.innerHeight),
          });
          updateSeedBadge();
        }
      }
    }

    window.requestAnimationFrame(loop);
  }

  window.requestAnimationFrame(loop);
  return harness;
}
