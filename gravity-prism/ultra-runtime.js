/**
 * Google AI Ultra In-Game Runtime for Neon Prism Breaker
 * Wires all 6 Google AI Ultra tools directly into live gameplay:
 *  1. Nano Banana 3   -> Preloaded 3D crystalline sprites & chamber backdrop
 *  2. Flow Music Lyria 4 -> Real looped soundtrack ("Neon Orbs") + live Web Audio FFT beat analyzer
 *  3. Flow Veo 3.1    -> Interactive 4s cinematic intro & Core-Shatter climax cutscene
 *  4. NotebookLM      -> 4 live toggleable physics modifier rules sourced from Gemini Notebook
 *  5. Pillowfort      -> Live preview card & direct portal to "Neon Prism Cascade"
 *  6. Project Genie   -> Live preview card & direct portal to "Neon Prism Breaker" 3D World
 */

const FALLBACK_MANIFEST = {
  assets: {
    nanoBanana: {
      backdrop: './assets/nano-banana-bg.jpg',
      coreSprite: './assets/core-sprite.jpg',
      bumperSprite: './assets/bumper-sprite.jpg',
    },
    flowMusic: {
      title: 'Neon Orbs',
      bpm: 124,
      audio: './assets/lyria4-bgm.mp3',
      sessionUrl: 'https://www.flowmusic.app/session/1e9bdc93-060a-4981-9d31-a673b35b2ab5',
    },
    flowVeo: {
      video: './assets/veo-intro.mp4',
      projectUrl: 'https://flow.google.com/project/b823632d-eb73-41a7-93f9-4aac729e2231/chat/d4725378-f3bd-4c4e-b667-8957020aac3b',
    },
    pillowfort: {
      title: 'Neon Prism Cascade',
      url: 'https://labs.google.com/pillowfort/game/fe89e385-5650-4f27-a0d6-51d345be1836',
      preview: './assets/pillowfort-card.jpg',
    },
    projectGenie: {
      title: 'Neon Prism Breaker 3D World',
      url: 'https://labs.google/fx/projectgenie/zh/tools/projectgenie/vg?model=a&experienceId=f03d5544-c031-4a55-b3b1-6b42956f8e8a',
      preview: './assets/genie-card.jpg',
    },
    notebooklm: {
      url: 'https://notebook.google.com/notebook/46b0fa2b-de62-4c70-9089-c65e31ed50aa',
      modifiers: [
        { id: 'triSplitters', name: '×3 Tri-Splitters', short: '×3 Gates · 81 Orbs', desc: 'Upgrades ×2 portals to ×3 Tri-Splitters (-25% width) & lifts cap to 81 orbs.' },
        { id: 'gravityFlip', name: '124 BPM Gravity Flip', short: 'Beat-Synced Flip', desc: 'Inverts gravity every 4th beat (1.94s bar drop) synced to Lyria 4.' },
        { id: 'hyperOverclock', name: 'Hyper Overclock', short: '+8% Speed / Shield', desc: 'Boosts orb speed & bounce kick +8% per broken Core shield.' },
        { id: 'laserVortex', name: 'Laser Vortex', short: 'Orbital Slingshot', desc: 'Swirling Core gravity slingshot + orb-to-orb chaining laser arcs.' },
      ],
    },
  },
};

function loadImageWithTimeout(src, timeoutMs = 4000) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      if (typeof img.decode === 'function') {
        img.decode().then(() => done(img)).catch(() => done(img));
      } else {
        done(img);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    img.src = src;
  });
}

export async function preloadUltraAssets() {
  let manifest = FALLBACK_MANIFEST;
  try {
    const resp = await fetch('./assets/ultra-manifest.json');
    if (resp.ok) manifest = await resp.json();
  } catch {
    // Use embedded fallback manifest
  }

  const nb = manifest.assets?.nanoBanana || FALLBACK_MANIFEST.assets.nanoBanana;
  const [backdrop, coreSprite, bumperSprite] = await Promise.all([
    loadImageWithTimeout(nb.backdrop),
    loadImageWithTimeout(nb.coreSprite),
    loadImageWithTimeout(nb.bumperSprite),
  ]);

  return {
    manifest,
    sprites: {
      backdrop,
      coreSprite,
      bumperSprite,
      loadedCount: [backdrop, coreSprite, bumperSprite].filter(Boolean).length,
    },
  };
}

/**
 * Create the live interactive Ultra runtime (Lyria 4 FFT BGM + Veo 3.1 cutscene + NotebookLM modifier dock).
 * In headless `?capture=1` mode, returns a zero-DOM passive state controller with Nano Banana 3 art enabled.
 */
export function createUltraRuntime({ manifest, sprites, isCapture }) {
  const params = new URLSearchParams(window.location.search);
  const rawMods = (params.get('mods') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const state = {
    useNanoBananaArt: params.get('art') !== 'vector',
    modifiers: {
      triSplitters: rawMods.includes('triSplitters'),
      gravityFlip: rawMods.includes('gravityFlip'),
      hyperOverclock: rawMods.includes('hyperOverclock'),
      laserVortex: rawMods.includes('laserVortex'),
    },
    lyriaPlaying: false,
    lyriaMuted: false,
    veoActive: false,
    drawerOpen: false,
  };

  // --- Lyria 4 Real Audio + Live FFT Analyzer ---
  let audioEl = null;
  let audioCtx = null;
  let analyser = null;
  let gainNode = null;
  let fftBins = null;

  function ensureLyriaGraph() {
    if (isCapture || audioEl) return;
    const src = manifest.assets?.flowMusic?.audio || './assets/lyria4-bgm.mp3';
    audioEl = new Audio(src);
    audioEl.loop = true;
    audioEl.preload = 'auto';
    audioEl.crossOrigin = 'anonymous';
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
        const mediaSrc = audioCtx.createMediaElementSource(audioEl);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.78;
        fftBins = new Uint8Array(analyser.frequencyBinCount);
        gainNode = audioCtx.createGain();
        gainNode.gain.value = 0.62;
        mediaSrc.connect(analyser);
        analyser.connect(gainNode);
        gainNode.connect(audioCtx.destination);
      }
    } catch {
      // Fallback: play HTMLAudioElement directly without analyser
    }
  }

  async function startLyriaBgm() {
    if (isCapture) return false;
    ensureLyriaGraph();
    if (!audioEl) return false;
    try {
      if (audioCtx && audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      if (gainNode) {
        gainNode.gain.value = state.lyriaMuted ? 0 : 0.62;
      } else {
        audioEl.muted = state.lyriaMuted;
        audioEl.volume = 0.62;
      }
      await audioEl.play();
      state.lyriaPlaying = true;
      updateUiBadges();
      return true;
    } catch {
      return false;
    }
  }

  function toggleLyriaBgm() {
    if (!audioEl || audioEl.paused) {
      state.lyriaMuted = false;
      startLyriaBgm();
    } else {
      audioEl.pause();
      state.lyriaPlaying = false;
      updateUiBadges();
    }
  }

  function getAudioEnergy() {
    if (isCapture || !analyser || !fftBins || !state.lyriaPlaying || state.lyriaMuted) {
      return { bass: 0, mid: 0, treble: 0, playing: false };
    }
    analyser.getByteFrequencyData(fftBins);
    let bassSum = 0;
    for (let i = 0; i < 8; i++) bassSum += fftBins[i];
    let midSum = 0;
    for (let i = 8; i < 24; i++) midSum += fftBins[i];
    let trebleSum = 0;
    for (let i = 24; i < 48; i++) trebleSum += fftBins[i];
    return {
      bass: bassSum / (8 * 255),
      mid: midSum / (16 * 255),
      treble: trebleSum / (24 * 255),
      playing: true,
    };
  }

  // --- Interactive DOM Overlay (Veo 3.1 Cutscene + Ultra Suite Drawer) ---
  let uiRefs = {};
  let onModifierChangeCb = null;

  function updateUiBadges() {
    if (!uiRefs.lyriaBtn) return;
    uiRefs.lyriaBtn.textContent = state.lyriaPlaying ? '🎵 Lyria 4: PLAYING' : '🎵 Play Lyria 4 BGM';
    uiRefs.lyriaBtn.classList.toggle('active', state.lyriaPlaying);
    if (uiRefs.artBtn) {
      uiRefs.artBtn.textContent = state.useNanoBananaArt ? '🎨 Nano Banana 3: ON' : '🎨 Vector Mode';
      uiRefs.artBtn.classList.toggle('active', state.useNanoBananaArt);
    }
    if (uiRefs.modChips) {
      for (const [id, chip] of Object.entries(uiRefs.modChips)) {
        chip.classList.toggle('active', Boolean(state.modifiers[id]));
      }
    }
    const activeModCount = Object.values(state.modifiers).filter(Boolean).length;
    if (uiRefs.dockToggle) {
      uiRefs.dockToggle.textContent = activeModCount > 0
        ? `✦ Ultra Suite (${activeModCount} Mods)`
        : '✦ Ultra Suite (6/6)';
    }
  }

  function playVeoCutscene({ autoFadeSec = 4.2, onFinish } = {}) {
    if (isCapture || !uiRefs.veoLayer || !uiRefs.veoVideo) {
      if (typeof onFinish === 'function') onFinish();
      return;
    }
    const vid = uiRefs.veoVideo;
    uiRefs.veoLayer.classList.remove('hidden');
    vid.muted = false;
    vid.currentTime = 0;
    state.veoActive = true;
    let timerId = null;
    const finish = () => {
      if (!state.veoActive) return;
      state.veoActive = false;
      if (timerId) clearTimeout(timerId);
      uiRefs.veoLayer.classList.add('hidden');
      vid.pause();
      if (typeof onFinish === 'function') onFinish();
    };
    uiRefs.veoFinishCb = finish;
    vid.onended = finish;
    vid.play().catch(() => finish());
    timerId = setTimeout(finish, Math.round(autoFadeSec * 1000));
  }

  function showRunOutcome(summary) {
    if (isCapture || !uiRefs.outcomeWrap) return;
    const {
      victory,
      rank,
      clearSec,
      shieldsBroken,
      totalShields,
      maxOrbs,
      totalSplits,
      score,
      seed,
    } = summary;
    uiRefs.outcomeWrap.innerHTML = `
      <div class="ultra-outcome-card">
        <div class="ultra-rank-badge ${victory ? 'win' : 'lose'}">${victory ? `RANK ${rank}` : 'TIME UP'}</div>
        <h2 class="ultra-outcome-title">${victory ? 'PRISM CORE SHATTERED!' : 'REACTOR LOCKED'}</h2>
        <p class="ultra-outcome-sub">
          ${victory
            ? `All ${totalShields} Mega Core shields shattered in <strong>${clearSec.toFixed(1)}s</strong> (Seed #${seed})`
            : `Reached <strong>${shieldsBroken}/${totalShields}</strong> shields before the 48s countdown ended. Place Crystal Redirectors to steer orbs into ×2 Prism Gates!`}
        </p>
        <div class="ultra-outcome-stats">
          <div><span>PEAK ORBS</span><strong>${maxOrbs}</strong></div>
          <div><span>SPLITS</span><strong>${totalSplits}</strong></div>
          <div><span>SCORE</span><strong>${Number(score || 0).toLocaleString('en-US')}</strong></div>
        </div>
        <div class="ultra-outcome-actions">
          <button id="u-out-replay" type="button" class="ultra-cta-main">↻ Replay Seed #${seed}</button>
          <button id="u-out-next" type="button" class="ultra-cta-sec">🎲 Next Challenge Seed</button>
        </div>
      </div>
    `;
    uiRefs.outcomeWrap.classList.remove('hidden');
    uiRefs.outcomeWrap.querySelector('#u-out-replay').addEventListener('click', () => {
      hideRunOutcome();
      window.__GAME_HARNESS__?.startFresh({ seed });
    });
    uiRefs.outcomeWrap.querySelector('#u-out-next').addEventListener('click', () => {
      hideRunOutcome();
      const nextSeed = Math.floor(100000 + Math.random() * 899999);
      window.__GAME_HARNESS__?.startFresh({ seed: nextSeed });
    });
  }

  function hideRunOutcome() {
    if (!uiRefs.outcomeWrap) return;
    uiRefs.outcomeWrap.classList.add('hidden');
  }

  function mountInteractiveUi() {
    if (isCapture) return;

    const style = document.createElement('style');
    style.textContent = `
      .ultra-launch-backdrop {
        position: fixed; inset: 0; z-index: 60;
        display: flex; align-items: center; justify-content: center;
        background: radial-gradient(circle at 50% 42%, rgba(12, 22, 54, 0.86), rgba(3, 5, 14, 0.94));
        backdrop-filter: blur(12px);
        transition: opacity 0.35s ease;
      }
      .ultra-launch-backdrop.hidden { opacity: 0; pointer-events: none; }
      .ultra-launch-card {
        width: min(540px, 92vw);
        border-radius: 22px;
        padding: 26px 26px 22px;
        background: rgba(8, 13, 30, 0.92);
        border: 1.5px solid rgba(0, 245, 255, 0.48);
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.72), 0 0 42px rgba(0, 245, 255, 0.2);
        text-align: center;
        color: #eef6ff;
        font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;
      }
      .ultra-pill-strip {
        display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-bottom: 14px;
      }
      .ultra-mini-pill {
        font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 999px;
        background: rgba(0, 245, 255, 0.12); border: 1px solid rgba(0, 245, 255, 0.34); color: #8af7ff;
      }
      .ultra-mini-pill.mag { background: rgba(255, 43, 214, 0.12); border-color: rgba(255, 43, 214, 0.36); color: #ff9be9; }
      .ultra-mini-pill.gold { background: rgba(255, 184, 0, 0.12); border-color: rgba(255, 184, 0, 0.38); color: #ffe07d; }
      .ultra-launch-title {
        margin: 0 0 8px; font-size: 28px; font-weight: 900; letter-spacing: -0.02em;
        background: linear-gradient(120deg, #fff 15%, #7ff8ff 55%, #ff85e6 92%);
        -webkit-background-clip: text; background-clip: text; color: transparent;
      }
      .ultra-launch-sub {
        margin: 0 0 18px; font-size: 13.5px; line-height: 1.5; color: #b7cae8;
      }
      .ultra-launch-actions { display: flex; flex-direction: column; gap: 10px; }
      .ultra-cta-main {
        cursor: pointer; border: none; border-radius: 13px; padding: 13px 18px;
        font-size: 15px; font-weight: 900; color: #050816;
        background: linear-gradient(135deg, #00f5ff 0%, #68f5ff 48%, #ffb800 100%);
        box-shadow: 0 10px 28px rgba(0, 245, 255, 0.35);
      }
      .ultra-cta-main:hover { filter: brightness(1.08); }
      .ultra-cta-sec {
        cursor: pointer; border-radius: 11px; padding: 9px 14px; font-size: 13px; font-weight: 700;
        color: #cfe0ff; background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.18);
      }
      .ultra-veo-layer {
        position: fixed; inset: 0; z-index: 55; background: #03050d;
        display: flex; align-items: center; justify-content: center;
        transition: opacity 0.45s ease;
      }
      .ultra-veo-layer.hidden { opacity: 0; pointer-events: none; }
      .ultra-veo-layer.climax {
        background: transparent; mix-blend-mode: screen; opacity: 0.65; pointer-events: none;
      }
      .ultra-veo-layer video {
        width: 100%; height: 100%; object-fit: cover;
      }
      .ultra-veo-badge {
        position: absolute; top: 18px; left: 18px;
        padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 800;
        color: #fff; background: rgba(5, 9, 24, 0.72); border: 1px solid rgba(0, 245, 255, 0.5);
      }
      .ultra-veo-skip {
        position: absolute; bottom: 26px; right: 26px; cursor: pointer;
        padding: 8px 16px; border-radius: 999px; font-size: 13px; font-weight: 800;
        color: #fff; background: rgba(8, 13, 30, 0.8); border: 1px solid rgba(255, 255, 255, 0.35);
      }
      .ultra-dock-toggle {
        position: fixed; top: 14px; right: 14px; z-index: 45; cursor: pointer;
        padding: 8px 14px; border-radius: 999px; font-size: 12px; font-weight: 800;
        color: #050816; background: linear-gradient(135deg, #00f5ff, #ff85e6);
        border: none; box-shadow: 0 6px 20px rgba(0, 245, 255, 0.35);
      }
      .ultra-drawer {
        position: fixed; top: 56px; right: 14px; z-index: 45;
        width: min(336px, 92vw); max-height: calc(100vh - 130px); overflow-y: auto;
        border-radius: 18px; padding: 14px 14px 16px;
        background: rgba(7, 12, 28, 0.92);
        border: 1px solid rgba(0, 245, 255, 0.38);
        box-shadow: 0 18px 50px rgba(0, 0, 0, 0.65);
        backdrop-filter: blur(12px);
        color: #e6f2ff;
        font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;
        transition: transform 0.2s ease, opacity 0.2s ease;
      }
      .ultra-drawer.hidden { opacity: 0; transform: translateX(16px); pointer-events: none; }
      .ultra-sec-title {
        font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase;
        color: #88a8dc; margin: 10px 0 7px; display: flex; justify-content: space-between; align-items: center;
      }
      .ultra-btn-row { display: flex; gap: 7px; flex-wrap: wrap; }
      .ultra-chip {
        cursor: pointer; flex: 1; min-width: 130px; text-align: left;
        padding: 8px 10px; border-radius: 11px; font-size: 12px; font-weight: 700;
        color: #d6e6ff; background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.14);
        transition: all 0.15s ease;
      }
      .ultra-chip:hover { border-color: rgba(0, 245, 255, 0.55); }
      .ultra-chip.active {
        background: rgba(0, 245, 255, 0.18); border-color: #00f5ff; color: #ffffff;
        box-shadow: 0 0 14px rgba(0, 245, 255, 0.25);
      }
      .ultra-chip small { display: block; font-size: 10.5px; font-weight: 500; color: #9ab5df; margin-top: 2px; }
      .ultra-meter {
        height: 6px; border-radius: 999px; background: rgba(255, 255, 255, 0.1); overflow: hidden; margin-top: 7px;
      }
      .ultra-meter-fill {
        height: 100%; width: 0%; background: linear-gradient(90deg, #00f5ff, #ff2bd6, #ffb800);
        transition: width 0.06s linear;
      }
      .ultra-portal-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px; }
      .ultra-portal-card {
        display: flex; flex-direction: column; text-decoration: none; color: #fff;
        border-radius: 12px; overflow: hidden;
        background: rgba(255, 255, 255, 0.05); border: 1px solid rgba(255, 255, 255, 0.14);
      }
      .ultra-portal-card:hover { border-color: #00f5ff; }
      .ultra-portal-card img { width: 100%; height: 74px; object-fit: cover; display: block; }
      .ultra-launch-rules {
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 0 0 18px; text-align: left;
      }
      .ultra-rule-box {
        padding: 10px 11px; border-radius: 12px;
        background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(130, 175, 255, 0.2);
      }
      .ultra-rule-box strong { display: block; font-size: 12px; color: #7ff8ff; margin-bottom: 3px; }
      .ultra-rule-box span { font-size: 11px; line-height: 1.4; color: #b7cae8; }
      .ultra-outcome-wrap {
        position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center;
        background: rgba(4, 7, 18, 0.52); backdrop-filter: blur(5px);
        transition: opacity 0.25s ease;
      }
      .ultra-outcome-wrap.hidden { opacity: 0; pointer-events: none; }
      .ultra-outcome-card {
        width: min(440px, 90vw); padding: 22px 24px; border-radius: 20px; text-align: center;
        background: rgba(7, 12, 28, 0.94); border: 1.5px solid rgba(0, 245, 255, 0.55);
        box-shadow: 0 22px 60px rgba(0, 0, 0, 0.72), 0 0 36px rgba(0, 245, 255, 0.22);
        color: #eef6ff; font-family: Inter, -apple-system, sans-serif;
      }
      .ultra-rank-badge {
        display: inline-block; padding: 5px 14px; border-radius: 999px; font-size: 12px; font-weight: 900;
        letter-spacing: 0.08em; margin-bottom: 10px;
      }
      .ultra-rank-badge.win { background: rgba(255, 184, 0, 0.2); border: 1px solid #ffb800; color: #ffe07d; }
      .ultra-rank-badge.lose { background: rgba(255, 43, 214, 0.2); border: 1px solid #ff2bd6; color: #ff9be9; }
      .ultra-outcome-title { margin: 0 0 8px; font-size: 26px; font-weight: 900; }
      .ultra-outcome-sub { margin: 0 0 16px; font-size: 13px; line-height: 1.5; color: #b7cae8; }
      .ultra-outcome-stats {
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 16px;
      }
      .ultra-outcome-stats div {
        padding: 9px 6px; border-radius: 11px; background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.12);
      }
      .ultra-outcome-stats span { display: block; font-size: 10px; font-weight: 700; color: #94b2df; }
      .ultra-outcome-stats strong { display: block; font-size: 18px; font-weight: 900; color: #fff; margin-top: 2px; }
      .ultra-outcome-actions { display: flex; flex-direction: column; gap: 8px; }
      .ultra-portal-card span { padding: 6px 8px; font-size: 11px; font-weight: 800; line-height: 1.25; }
    `;
    document.head.appendChild(style);

    // 1. Veo 3.1 Cutscene Layer
    const veoLayer = document.createElement('div');
    veoLayer.className = 'ultra-veo-layer hidden';
    const veoVideo = document.createElement('video');
    veoVideo.src = manifest.assets?.flowVeo?.video || './assets/veo-intro.mp4';
    veoVideo.playsInline = true;
    veoVideo.preload = 'none';
    const veoBadge = document.createElement('div');
    veoBadge.className = 'ultra-veo-badge';
    veoBadge.textContent = '🎬 Google Flow (Veo 3.1) Live Intro Cutscene';
    const veoSkip = document.createElement('button');
    veoSkip.type = 'button';
    veoSkip.className = 'ultra-veo-skip';
    veoSkip.textContent = 'Skip Cutscene →';
    veoSkip.addEventListener('click', () => {
      if (typeof uiRefs.veoFinishCb === 'function') uiRefs.veoFinishCb();
    });
    veoLayer.append(veoVideo, veoBadge, veoSkip);
    document.body.appendChild(veoLayer);

    // 1.5 End-of-Run Outcome Overlay
    const outcomeWrap = document.createElement('div');
    outcomeWrap.className = 'ultra-outcome-wrap hidden';
    document.body.appendChild(outcomeWrap);

    // 2. Launch Overlay (Game stays paused at Frame 0 behind this card until player clicks Start!)
    const launchWrap = document.createElement('div');
    launchWrap.className = 'ultra-launch-backdrop';
    launchWrap.innerHTML = `
      <div class="ultra-launch-card">
        <div class="ultra-pill-strip">
          <span class="ultra-mini-pill">🎨 Nano Banana 3 Art</span>
          <span class="ultra-mini-pill mag">🎵 Lyria 4 BGM</span>
          <span class="ultra-mini-pill gold">🎬 Veo 3.1 Intro</span>
          <span class="ultra-mini-pill">🧠 NotebookLM Mods</span>
        </div>
        <h1 class="ultra-launch-title">Neon Prism Breaker</h1>
        <p class="ultra-launch-sub">
          Shatter all <strong>5 Mega Prism Core Shields</strong> before the <strong>48s</strong> countdown hits zero!
        </p>
        <div class="ultra-launch-rules">
          <div class="ultra-rule-box">
            <strong>1. ×2 Multiply</strong>
            <span>Guide Orb #1 through moving ×2 Prism Gates (1 → 64 Laser Orbs).</span>
          </div>
          <div class="ultra-rule-box">
            <strong>2. Place Redirectors</strong>
            <span>Left-click to place up to 5 Crystal Redirectors (Right-click to recall) to charge &amp; aim orbs.</span>
          </div>
          <div class="ultra-rule-box">
            <strong>3. Break 5 Shields</strong>
            <span>Charged orbs fire refraction lasers on bumper hits — break Shield 3 to unlock Overdrive!</span>
          </div>
        </div>
        <div class="ultra-launch-actions">
          <button id="ultra-launch-full" type="button" class="ultra-cta-main">▶ Play Intro Cutscene (Veo 3.1) + Start at 0:00</button>
          <button id="ultra-launch-fast" type="button" class="ultra-cta-sec">⚡ Drop Orb #1 Immediately (Lyria 4 Music)</button>
        </div>
      </div>
    `;
    document.body.appendChild(launchWrap);

    const unlockEngineSynth = () => {
      const hintBtn = document.querySelector('.ns-sound-hint');
      if (hintBtn) hintBtn.click();
    };
    const beginCleanGameFromZero = () => {
      hideRunOutcome();
      if (window.__GAME_HARNESS__?.startFresh) {
        window.__GAME_HARNESS__.startFresh();
      } else {
        window.__GAME_HARNESS__?.setPaused?.(false);
      }
    };
    launchWrap.querySelector('#ultra-launch-full').addEventListener('click', () => {
      launchWrap.classList.add('hidden');
      setTimeout(() => launchWrap.remove(), 400);
      unlockEngineSynth();
      startLyriaBgm();
      playVeoCutscene({
        autoFadeSec: 4.3,
        onFinish: () => beginCleanGameFromZero(),
      });
    });
    launchWrap.querySelector('#ultra-launch-fast').addEventListener('click', () => {
      launchWrap.classList.add('hidden');
      setTimeout(() => launchWrap.remove(), 400);
      unlockEngineSynth();
      startLyriaBgm();
      beginCleanGameFromZero();
    });

    // 3. Top-right Ultra Suite Dock Toggle + Drawer
    const dockToggle = document.createElement('button');
    dockToggle.type = 'button';
    dockToggle.className = 'ultra-dock-toggle';
    dockToggle.textContent = '✦ Ultra Suite (6/6)';
    document.body.appendChild(dockToggle);

    const drawer = document.createElement('aside');
    drawer.className = 'ultra-drawer hidden';
    const mods = manifest.assets?.notebooklm?.modifiers || FALLBACK_MANIFEST.assets.notebooklm.modifiers;
    const pf = manifest.assets?.pillowfort || FALLBACK_MANIFEST.assets.pillowfort;
    const genie = manifest.assets?.projectGenie || FALLBACK_MANIFEST.assets.projectGenie;
    const nbUrl = manifest.assets?.notebooklm?.url || FALLBACK_MANIFEST.assets.notebooklm.url;

    drawer.innerHTML = `
      <div class="ultra-sec-title" style="margin-top:0;">
        <span>🎨 Nano Banana 3 + 🎬 Veo 3.1</span>
        <span style="color:#00f5ff;">${sprites.loadedCount}/3 Sprites</span>
      </div>
      <div class="ultra-btn-row">
        <button id="u-art-btn" type="button" class="ultra-chip active">🎨 Nano Banana 3: ON</button>
        <button id="u-veo-btn" type="button" class="ultra-chip">🎬 Replay Veo Intro</button>
      </div>

      <div class="ultra-sec-title">
        <span>🎵 Flow Music (Lyria 4 · 124 BPM)</span>
        <span style="color:#ff8be8;">"Neon Orbs"</span>
      </div>
      <div class="ultra-btn-row">
        <button id="u-lyria-btn" type="button" class="ultra-chip">🎵 Play Lyria 4 BGM</button>
      </div>
      <div class="ultra-meter"><div id="u-beat-fill" class="ultra-meter-fill"></div></div>

      <div class="ultra-sec-title">
        <span>🧠 NotebookLM Physics Modifiers</span>
        <a href="${nbUrl}" target="_blank" rel="noopener" style="color:#7ff8ff;text-decoration:none;">Notebook ↗</a>
      </div>
      <div id="u-mods-grid" class="ultra-btn-row">
        ${mods
          .map(
            (m) => `
          <button type="button" class="ultra-chip" data-mod="${m.id}" title="${m.desc}">
            ${m.name}
            <small>${m.short}</small>
          </button>`
          )
          .join('')}
      </div>

      <div class="ultra-sec-title"><span>🌌 Playable Ultra Multiverse</span></div>
      <div class="ultra-portal-grid">
        <a class="ultra-portal-card" href="${pf.url}" target="_blank" rel="noopener">
          <img src="${pf.preview}" alt="Pillowfort Neon Prism Cascade" />
          <span>🕹️ Pillowfort:<br/>${pf.title} ↗</span>
        </a>
        <a class="ultra-portal-card" href="${genie.url}" target="_blank" rel="noopener">
          <img src="${genie.preview}" alt="Project Genie 3D World" />
          <span>🌐 Project Genie:<br/>3D World ↗</span>
        </a>
      </div>
    `;
    document.body.appendChild(drawer);

    const artBtn = drawer.querySelector('#u-art-btn');
    const veoBtn = drawer.querySelector('#u-veo-btn');
    const lyriaBtn = drawer.querySelector('#u-lyria-btn');
    const beatFill = drawer.querySelector('#u-beat-fill');
    const modChips = {};

    drawer.querySelectorAll('[data-mod]').forEach((btn) => {
      const id = btn.getAttribute('data-mod');
      modChips[id] = btn;
      btn.addEventListener('click', () => {
        state.modifiers[id] = !state.modifiers[id];
        updateUiBadges();
        if (typeof onModifierChangeCb === 'function') {
          onModifierChangeCb(id, state.modifiers[id]);
        }
      });
    });

    artBtn.addEventListener('click', () => {
      state.useNanoBananaArt = !state.useNanoBananaArt;
      updateUiBadges();
    });
    veoBtn.addEventListener('click', () => {
      window.__GAME_HARNESS__?.setPaused?.(true);
      playVeoCutscene({
        autoFadeSec: 4.3,
        onFinish: () => window.__GAME_HARNESS__?.setPaused?.(false),
      });
    });
    lyriaBtn.addEventListener('click', () => {
      toggleLyriaBgm();
    });
    dockToggle.addEventListener('click', () => {
      state.drawerOpen = !state.drawerOpen;
      drawer.classList.toggle('hidden', !state.drawerOpen);
    });

    uiRefs = { veoLayer, veoVideo, outcomeWrap, dockToggle, drawer, artBtn, lyriaBtn, beatFill, modChips };
    updateUiBadges();

    // Update live Lyria 4 beat bar smoothly
    function tickBeatBar() {
      if (uiRefs.beatFill) {
        const e = getAudioEnergy();
        uiRefs.beatFill.style.width = `${Math.round(Math.min(1, e.bass * 1.35) * 100)}%`;
      }
      window.requestAnimationFrame(tickBeatBar);
    }
    window.requestAnimationFrame(tickBeatBar);
  }

  mountInteractiveUi();

  return {
    manifest,
    sprites,
    state,
    startLyriaBgm,
    getAudioEnergy,
    playVeoCutscene,
    showRunOutcome,
    hideRunOutcome,
    onModifierChange(cb) {
      onModifierChangeCb = cb;
    },
    getActiveModifierNames() {
      const labels = {
        triSplitters: '×3 TRI-PRISM',
        gravityFlip: '124BPM FLIP',
        hyperOverclock: 'OVERCLOCK',
        laserVortex: 'VORTEX',
      };
      return Object.entries(state.modifiers)
        .filter(([, on]) => on)
        .map(([k]) => labels[k]);
    },
  };
}
