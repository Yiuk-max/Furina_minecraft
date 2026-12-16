import './style.css';
import { PARTS, loadSkinImage, extractOuterIslands } from './skinData.js';
import { KTBoardScene } from './ktBoardScene.js';
import {
  renderMainSheetToCanvas,
  renderOuterSheetToCanvas,
  generateMainSheetSVG,
  generateOuterSheetSVG,
} from './blueprintGenerator.js';

const STAGE_INFO = [
  {
    max: 0.16,
    title: '1. 整版定制 KT 图案板',
    desc: '整张标准 120×90 cm KT板（右侧托盘为 Sheet 2 外层立体贴片）。表面覆高清像素膜，附红实线裁切线与蓝虚线背面V槽折痕。',
  },
  {
    max: 0.34,
    title: '2. 大版粗裁拆分为 6 块独立区',
    desc: '去掉四周外框边料，将大板拆分为头部、躯干、左臂、右臂、左腿、右腿 6 个独立作业区，留出美工刀运刀空间。',
  },
  {
    max: 0.56,
    title: '3. 轮廓精裁、废料剥离与背面开V槽',
    desc: '沿红实线全穿切下十字展开图，剥离四角废料；随后沿蓝虚线在板材背面切出 45° V型半穿槽（保留正面PVC膜不断）。',
  },
  {
    max: 0.78,
    title: '4. 90° 折叠成型与外层浮雕贴合',
    desc: '先内折灰色粘合舌边，再沿V槽向背面依次折合左右侧面、背面与上下顶底盖；完成后贴上外层立体 KT 浮雕贴片。',
  },
  {
    max: 1.01,
    title: '5. 立体总装拼接与成品展示',
    desc: '6 大刚性盒体立起并沿颈部、肩部、髋部对位拼接，复刻完整 Minecraft 角色模型！可开启爆炸分解或微动态检查细节。',
  },
];

async function bootstrap() {
  const skin = await loadSkinImage('/skin.png');
  const islands = extractOuterIslands(skin.canvas);

  // Draw 64x64 preview thumbnail
  const previewCanvas = document.getElementById('skin-preview-canvas');
  const pctx = previewCanvas.getContext('2d');
  pctx.imageSmoothingEnabled = false;
  pctx.drawImage(skin.canvas, 0, 0, 128, 128);

  const state = {
    pxCm: 1.5,
    boardThickMm: 5,
    outerMode: 'relief',
    reliefDepth: 'sculpted',
    showGuides: true,
    showTabs: true,
    poseEnabled: true,
    explodeEnabled: false,
    progress: 0,
    playing: false,
    speed: 1,
    activeSheetTab: 'main',
  };

  const sceneCanvas = document.getElementById('scene-canvas');
  const ktScene = new KTBoardScene(sceneCanvas, skin.canvas, state);

  window.addEventListener('resize', () => ktScene.resize());

  // DOM references
  const slider = document.getElementById('timeline-slider');
  const progressReadout = document.getElementById('progress-readout');
  const btnPlay = document.getElementById('btn-play');
  const btnReset = document.getElementById('btn-reset');
  const stageBtns = Array.from(document.querySelectorAll('.stage-btn'));
  const stageTitleEl = document.getElementById('stage-title');
  const stageDescEl = document.getElementById('stage-desc');
  const partsListEl = document.getElementById('parts-list');
  const camBtns = Array.from(document.querySelectorAll('.cam-btn, .btn-chip'));

  function renderPartsList() {
    partsListEl.innerHTML = '';
    for (const p of PARTS) {
      const item = document.createElement('div');
      item.className = 'part-item' + (ktScene.selectedPartId === p.id ? ' active' : '');
      const w = (p.w * state.pxCm).toFixed(1);
      const h = (p.h * state.pxCm).toFixed(1);
      const d = (p.d * state.pxCm).toFixed(1);
      item.innerHTML = `<span>${p.shortName} <small style="color:#94a3b8">${p.id}</small></span><span class="part-dim">${w}×${h}×${d}cm</span>`;
      item.addEventListener('click', () => {
        ktScene.focusPart(p.id);
        renderPartsList();
      });
      partsListEl.appendChild(item);
    }
  }

  function updateStats() {
    document.getElementById('stat-height').textContent = `${(32 * state.pxCm).toFixed(1)} cm`;
    document.getElementById('stat-thick').textContent = `${state.boardThickMm} mm`;
    document.getElementById('stat-islands').textContent = `${islands.length} 块`;
    renderPartsList();
  }

  function updateUIForProgress(p) {
    slider.value = Math.round(p * 1000);
    progressReadout.textContent = `${Math.round(p * 100)}%`;

    let activeIdx = STAGE_INFO.findIndex(s => p <= s.max);
    if (activeIdx === -1) activeIdx = STAGE_INFO.length - 1;
    const info = STAGE_INFO[activeIdx];
    stageTitleEl.textContent = info.title;
    stageDescEl.textContent = info.desc;

    stageBtns.forEach((btn, i) => {
      btn.classList.toggle('active', i === activeIdx);
      btn.classList.toggle('done', i < activeIdx);
    });
  }

  function setProgress(p) {
    state.progress = Math.max(0, Math.min(1, p));
    ktScene.setProgress(state.progress);
    updateUIForProgress(state.progress);
  }

  function togglePlay(forceState) {
    state.playing = forceState !== undefined ? forceState : !state.playing;
    if (state.playing && state.progress >= 0.999) {
      setProgress(0);
    }
    btnPlay.classList.toggle('playing', state.playing);
    btnPlay.textContent = state.playing ? '⏸ 暂停演示' : '▶ 演示全流程';
  }

  btnPlay.addEventListener('click', () => togglePlay());
  btnReset.addEventListener('click', () => {
    togglePlay(false);
    setProgress(0);
  });

  slider.addEventListener('input', () => {
    togglePlay(false);
    setProgress(Number(slider.value) / 1000);
  });

  stageBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      togglePlay(false);
      const target = Number(btn.dataset.progress);
      animateProgressTo(target, 550);
    });
  });

  let tweenRaf = null;
  function animateProgressTo(target, durationMs = 500) {
    if (tweenRaf) cancelAnimationFrame(tweenRaf);
    const start = state.progress;
    const t0 = performance.now();
    function step(now) {
      const k = Math.min(1, (now - t0) / durationMs);
      const ease = k * (2 - k);
      setProgress(start + (target - start) * ease);
      if (k < 1) tweenRaf = requestAnimationFrame(step);
    }
    tweenRaf = requestAnimationFrame(step);
  }

  // Playback loop (~22 seconds full cycle at 1x)
  let lastTime = performance.now();
  function tickPlayback(now) {
    const dt = (now - lastTime) / 1000;
    lastTime = now;
    if (state.playing) {
      const next = state.progress + (dt * state.speed) / 22;
      if (next >= 1) {
        setProgress(1);
        togglePlay(false);
      } else {
        setProgress(next);
      }
    }
    requestAnimationFrame(tickPlayback);
  }
  requestAnimationFrame(tickPlayback);

  // Speed buttons
  document.querySelectorAll('.speed-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.speed = Number(btn.dataset.speed);
      document.querySelectorAll('.speed-btn').forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  // Camera presets
  ktScene.onCameraModeChange = (mode) => {
    camBtns.forEach(b => b.classList.toggle('active', b.dataset.cam === mode));
  };
  camBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.cam;
      ktScene.selectedPartId = null;
      renderPartsList();
      ktScene.setCameraPreset(mode);
      camBtns.forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  // Engineering parameter selectors
  document.getElementById('select-scale').addEventListener('change', (e) => {
    state.pxCm = Number(e.target.value);
    ktScene.setParams({ pxCm: state.pxCm });
    updateStats();
  });
  document.getElementById('select-thickness').addEventListener('change', (e) => {
    state.boardThickMm = Number(e.target.value);
    ktScene.setParams({ boardThickMm: state.boardThickMm });
    updateStats();
  });
  document.getElementById('select-outer-mode').addEventListener('change', (e) => {
    state.outerMode = e.target.value;
    ktScene.setParams({ outerMode: state.outerMode });
  });
  document.getElementById('select-relief-depth').addEventListener('change', (e) => {
    state.reliefDepth = e.target.value;
    ktScene.setParams({ reliefDepth: state.reliefDepth });
  });

  document.getElementById('chk-guides').addEventListener('change', (e) => {
    state.showGuides = e.target.checked;
    ktScene.setParams({ showGuides: state.showGuides });
  });
  document.getElementById('chk-tabs').addEventListener('change', (e) => {
    state.showTabs = e.target.checked;
    ktScene.setParams({ showTabs: state.showTabs });
  });
  document.getElementById('chk-pose').addEventListener('change', (e) => {
    state.poseEnabled = e.target.checked;
    ktScene.setParams({ poseEnabled: state.poseEnabled });
    if (state.poseEnabled && state.progress < 0.99) {
      animateProgressTo(1.0, 700);
    }
  });
  document.getElementById('chk-explode').addEventListener('change', (e) => {
    state.explodeEnabled = e.target.checked;
    ktScene.setParams({ explodeEnabled: state.explodeEnabled });
    if (state.explodeEnabled && state.progress < 0.99) {
      animateProgressTo(1.0, 700);
    }
  });

  // Blueprint Export Modal
  const modal = document.getElementById('blueprint-modal');
  const bpCanvas = document.getElementById('blueprint-preview-canvas');
  const previewBox = document.getElementById('sheet-preview-box');
  const bomBox = document.getElementById('bom-box');
  const modalSub = document.getElementById('modal-spec-sub');

  function refreshModalContent() {
    const factor = state.pxCm / 1.5;
    modalSub.textContent = `当前比例 1px = ${state.pxCm} cm · 成品总高 ${(32 * state.pxCm).toFixed(1)} cm · 板厚 ${state.boardThickMm} mm · 板材尺寸 ${(120 * factor).toFixed(0)}×${(90 * factor).toFixed(0)} cm`;

    const isBom = state.activeSheetTab === 'bom';
    previewBox.classList.toggle('hidden', isBom);
    bomBox.classList.toggle('hidden', !isBom);

    if (state.activeSheetTab === 'main') {
      renderMainSheetToCanvas(bpCanvas, skin.canvas, {
        pxCm: state.pxCm,
        boardThickMm: state.boardThickMm,
        mergeOuter: false,
      });
    } else if (state.activeSheetTab === 'outer') {
      renderOuterSheetToCanvas(bpCanvas, islands, {
        pxCm: state.pxCm,
        boardThickMm: state.boardThickMm,
      });
    } else if (state.activeSheetTab === 'merged') {
      renderMainSheetToCanvas(bpCanvas, skin.canvas, {
        pxCm: state.pxCm,
        boardThickMm: state.boardThickMm,
        mergeOuter: true,
      });
    } else {
      const partRows = PARTS.map(p => {
        const w = (p.w * state.pxCm).toFixed(1);
        const h = (p.h * state.pxCm).toFixed(1);
        const d = (p.d * state.pxCm).toFixed(1);
        const nw = ((p.d * 2 + p.w * 2) * state.pxCm).toFixed(1);
        const nh = ((p.d * 2 + p.h) * state.pxCm).toFixed(1);
        return `<tr><td><strong>${p.id}</strong></td><td>${p.name}</td><td>${p.w}×${p.h}×${p.d} px</td><td>${w}×${h}×${d} cm</td><td>${nw}×${nh} cm</td></tr>`;
      }).join('');
      bomBox.innerHTML = `
        <p><strong>材料清单 (BOM)：</strong></p>
        <ul>
          <li>主结构板材：${state.boardThickMm}mm KT板 1 张（${(120 * factor).toFixed(0)}×${(90 * factor).toFixed(0)} cm）</li>
          <li>外层浮雕贴片板：3mm 或 ${state.boardThickMm}mm KT板 1 张（共 ${islands.length} 块独立轮廓贴片，若选一体平印版则无需此板）</li>
          <li>加工工具：30°/45° 美工刀、钢直尺、A0切割垫、低温热熔胶枪或 UHU 泡沫胶</li>
        </ul>
        <table class="bom-table">
          <thead><tr><th>编号</th><th>部件</th><th>像素尺寸</th><th>成品体积</th><th>展开净尺寸</th></tr></thead>
          <tbody>${partRows}</tbody>
        </table>
      `;
    }
  }

  document.getElementById('btn-blueprint-modal').addEventListener('click', () => {
    modal.classList.remove('hidden');
    refreshModalContent();
  });
  document.getElementById('btn-close-modal').addEventListener('click', () => {
    modal.classList.add('hidden');
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.add('hidden');
  });

  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeSheetTab = btn.dataset.sheet;
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
      refreshModalContent();
    });
  });

  function triggerDownload(blobOrUrl, filename) {
    const a = document.createElement('a');
    a.href = typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  document.getElementById('btn-dl-png').addEventListener('click', () => {
    if (state.activeSheetTab === 'bom') {
      state.activeSheetTab = 'main';
      refreshModalContent();
    }
    const nameMap = {
      main: `KT_Sheet1_Main_Boxes_${state.pxCm}cm.png`,
      outer: `KT_Sheet2_Outer_Relief_${state.pxCm}cm.png`,
      merged: `KT_Sheet_Merged_${state.pxCm}cm.png`,
    };
    bpCanvas.toBlob((blob) => {
      if (blob) triggerDownload(blob, nameMap[state.activeSheetTab] || 'KT_Blueprint.png');
    }, 'image/png');
  });

  document.getElementById('btn-dl-svg').addEventListener('click', () => {
    let svgText = '';
    let fname = '';
    if (state.activeSheetTab === 'outer') {
      svgText = generateOuterSheetSVG(islands, { pxCm: state.pxCm, boardThickMm: state.boardThickMm });
      fname = `KT_Sheet2_Outer_Relief_${state.pxCm}cm.svg`;
    } else {
      const mergeOuter = state.activeSheetTab === 'merged';
      svgText = generateMainSheetSVG(skin.canvas, { pxCm: state.pxCm, boardThickMm: state.boardThickMm, mergeOuter });
      fname = mergeOuter ? `KT_Sheet_Merged_${state.pxCm}cm.svg` : `KT_Sheet1_Main_Boxes_${state.pxCm}cm.svg`;
    }
    triggerDownload(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }), fname);
  });

  updateStats();
  setProgress(0);
}

bootstrap().catch(err => {
  console.error(err);
});
