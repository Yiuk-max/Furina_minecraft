import './style.css';
import {
  FACE_CN,
  loadSkinImage,
  parseUploadedAsset,
  buildKtPackJson,
} from './skinData.js';
import { KTBoardScene } from './ktBoardScene.js';
import { blueprint, drawSheet } from './blueprintGenerator.js';
import { toSVG, toPDF } from './sheetOutput.js';
import workflow from '../AGENT_WORKFLOW_PROMPT.md?raw';

const STAGE_INFO = [
  {
    max: 0.14,
    title: '1. 整版定制 KT 图案板',
    desc: '主盒和浮雕贴片分区演示；导出时紧凑套排。黑实线裁穿，蓝虚线只折不裁。',
  },
  {
    max: 0.28,
    title: '2. 大版粗裁拆分为 6 块独立区',
    desc: '先分清主盒和套排在空隙里的贴片，保留黑线内的白色粘舌，不要横切整板。',
  },
  {
    max: 0.44,
    title: '3. 轮廓精裁、废料剥离与背面开V槽',
    desc: '对照蓝虚线在背面开 V 槽，保留正面纸。沿黑实线先裁内孔，再裁外轮廓。',
  },
  {
    max: 0.60,
    title: '4. 90° 折叠粘接成 6 大刚性盒体',
    desc: '先内折粘合舌边，再沿背面 V 槽依次折合左右侧面、背面与上下顶底盖，封闭成 6 个刚性立柱体。',
  },
  {
    max: 0.855,
    title: '5. 空中悬停 360° 正面 + 背面浮雕贴装',
    desc: '6 大盒体升至空中并列展台：先完成正面/顶面/侧面浮雕飞入贴装 → 空中旋转 180° 露出背面 → 清晰演示背面整体浮雕飞入贴合 → 旋转回正！',
  },
  {
    max: 1.01,
    title: '6. 零干涉总装拼接与立体成品展示',
    desc: '6 大盒体严丝合缝组装并落位双层展示底座（两腿内侧与腋下接触面平整无干涉），完整复刻高立体度 Minecraft 实体手办。',
  },
];

// Keep the on-page copy button and the documented prompt identical.
export const STANDARD_AGENT_PROMPT = workflow.split('<!-- agent-prompt -->')[1].trim();

async function bootstrap() {
  const initialSkin = await loadSkinImage('./skin.png');

  const state = {
    projectName: 'MOON (默认皮肤)',
    plaqueText: 'MOON · KT 3D EDITION',
    modelType: initialSkin.modelType,
    eyeProtectRect: { x0: 1, y0: 4, x1: 6, y1: 7 },
    minReliefPixels: 10,
    craftNotes: 'Alex 3px 纤细臂 · 内侧接触面零浮雕防干涉 · 精简 4-连通整体加厚件',
    skinCanvas: initialSkin.canvas,
    pxCm: 1,
    boardThickMm: 5,
    outerMode: 'relief',
    reliefDepth: 'sculpted',
    showGuides: true,
    showGrid: true,
    showTabs: true,
    poseEnabled: false,
    explodeEnabled: false,
    progress: 0,
    playing: false,
    speed: 1,
    activeSheetTab: 'combined',
  };

  const fpsSelect = document.getElementById('select-fps');
  const qualitySelect = document.getElementById('select-quality');
  function restoreSetting(select, key) {
    const value = localStorage.getItem(key);
    if (Array.from(select.options).some(option => option.value === value)) select.value = value;
    return select.value;
  }
  state.fps = Number(restoreSetting(fpsSelect, 'kt_studio_fps'));
  state.quality = restoreSetting(qualitySelect, 'kt_studio_quality');
  const sceneCanvas = document.getElementById('scene-canvas');
  const ktScene = new KTBoardScene(sceneCanvas, state.skinCanvas, state);
  window.addEventListener('resize', () => ktScene.resize());
  fpsSelect.addEventListener('change', () => {
    ktScene.setFrameLimit(Number(fpsSelect.value));
    localStorage.setItem('kt_studio_fps', fpsSelect.value);
  });
  qualitySelect.addEventListener('change', () => {
    ktScene.setQuality(qualitySelect.value);
    localStorage.setItem('kt_studio_quality', qualitySelect.value);
  });

  const modal = document.getElementById('blueprint-modal');
  const aiModal = document.getElementById('ai-modal');
  function syncRendering() {
    ktScene.setSuspended(document.hidden || !modal.classList.contains('hidden') || !aiModal.classList.contains('hidden'));
  }
  function showModal(dialog, visible) {
    dialog.classList.toggle('hidden', !visible);
    syncRendering();
  }
  document.addEventListener('visibilitychange', syncRendering);
  syncRendering();

  // DOM references
  const slider = document.getElementById('timeline-slider');
  const progressReadout = document.getElementById('progress-readout');
  const btnPlay = document.getElementById('btn-play');
  const btnReset = document.getElementById('btn-reset');
  const btnThemeToggle = document.getElementById('btn-theme-toggle');
  const stageBtns = Array.from(document.querySelectorAll('.stage-btn'));

  let currentTheme = localStorage.getItem('kt_studio_theme') || 'blue';
  function applyTheme(theme) {
    currentTheme = theme === 'amber' ? 'amber' : 'blue';
    document.documentElement.dataset.theme = currentTheme;
    ktScene.setTheme(currentTheme);
    localStorage.setItem('kt_studio_theme', currentTheme);
  }
  applyTheme(currentTheme);
  btnThemeToggle?.addEventListener('click', () => {
    applyTheme(currentTheme === 'blue' ? 'amber' : 'blue');
  });
  const stageTitleEl = document.getElementById('stage-title');
  const stageDescEl = document.getElementById('stage-desc');
  const partsListEl = document.getElementById('parts-list');
  const camBtns = Array.from(document.querySelectorAll('.cam-btn, .btn-chip'));
  const selectModelType = document.getElementById('select-model-type');
  const selectScale = document.getElementById('select-scale');
  const selectThickness = document.getElementById('select-thickness');

  const outerSelect = document.getElementById('select-outer-mode');
  const depthSelect = document.getElementById('select-relief-depth');

  function refreshPreviewCanvas() {
    const previewCanvas = document.getElementById('skin-preview-canvas');
    const pctx = previewCanvas.getContext('2d');
    pctx.clearRect(0, 0, 128, 128);
    pctx.imageSmoothingEnabled = false;
    pctx.drawImage(state.skinCanvas, 0, 0, 128, 128);
  }

  function renderPartsList() {
    partsListEl.innerHTML = '';
    for (const p of ktScene.craftData.parts) {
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
    const modelText = state.modelType === 'steve' ? 'Steve (4px)' : 'Alex (3px)';
    document.getElementById('project-title-heading').textContent = `KT板 3D 复刻工作室 · ${state.projectName}`;
    document.getElementById('project-subtitle').textContent =
      `${modelText} · 拆分 → 裁剪 → 折叠 → 空中360°正背贴片 → 总装`;
    document.getElementById('stat-model').textContent = modelText;
    document.getElementById('stat-height').textContent = `${(32 * state.pxCm).toFixed(1)} cm`;
    document.getElementById('stat-thick').textContent = `${state.boardThickMm} mm`;
    const { bases, accents } = ktScene.craftData;
    outerSelect.value = state.outerMode;
    depthSelect.value = state.reliefDepth;
    depthSelect.disabled = state.outerMode !== 'relief';
    const enhanced = state.reliefDepth === 'sculpted';
    const layers = depthSelect.disabled ? '无独立贴片' : enhanced
      ? '二层 ' + bases.length + ' · 三层 ' + accents.length
      : '二层 ' + bases.length + ' 块';
    document.getElementById('stat-islands').textContent = (bases.length + accents.length) + ' 件';
    document.getElementById('layer-note').textContent = depthSelect.disabled ? '仅独立浮雕模式可选叠层。'
      : !bases.length ? '没有符合条件的贴片。'
      : enhanced && !accents.length ? '未找到可加厚的连续区域，当前只有二层。'
      : enhanced ? '第二层 ' + bases.length + ' 件 · 第三层 ' + accents.length + ' 件' : '每个贴片面只加一层。';
    document.getElementById('loaded-project-name').textContent = state.projectName;
    document.getElementById('loaded-project-notes').textContent =
      `骨架：${modelText} · 比例 1px=${state.pxCm}cm (总高 ${(32 * state.pxCm).toFixed(1)}cm) · ${layers}` +
      (state.craftNotes ? ` · ${state.craftNotes}` : '');
    selectModelType.value = state.modelType;
    selectScale.value = Math.abs(state.pxCm - 1) < 0.25 ? '1' : '1.5';
    selectThickness.value = String(state.boardThickMm);
    refreshPreviewCanvas();
    renderPartsList();
  }

  let displayedStage = -1;
  function updateUIForProgress(p) {
    const value = Math.round(p * 1000);
    if (slider.valueAsNumber !== value) slider.value = value;
    const percent = Math.round(p * 100) + '%';
    if (progressReadout.textContent !== percent) progressReadout.textContent = percent;

    let activeIdx = STAGE_INFO.findIndex(s => p <= s.max);
    if (activeIdx === -1) activeIdx = STAGE_INFO.length - 1;
    if (activeIdx === displayedStage) return;
    displayedStage = activeIdx;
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

  let tween = null;
  function togglePlay(forceState) {
    tween = null;
    ktScene.requestRender();
    state.playing = forceState !== undefined ? forceState : !state.playing;
    if (state.playing && state.progress >= 0.999) {
      setProgress(0);
    }
    btnPlay.classList.toggle('playing', state.playing);
    btnPlay.querySelector('.ico-play')?.classList.toggle('hidden', state.playing);
    btnPlay.querySelector('.ico-pause')?.classList.toggle('hidden', !state.playing);
    const lbl = document.getElementById('btn-play-label');
    if (lbl) lbl.textContent = state.playing ? '暂停演示' : '演示全流程';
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
      animateProgressTo(target, 600);
    });
  });

  function animateProgressTo(target, durationMs = 550) {
    if (state.playing) togglePlay(false);
    tween = { start: state.progress, target, duration: durationMs / 1000, elapsed: 0 };
    ktScene.requestRender();
  }

  // Advance only on a scheduled 3D frame. Background time never enters dt.
  ktScene.advanceTimeline = dt => {
    if (tween) {
      tween.elapsed += dt;
      const k = Math.min(1, tween.elapsed / tween.duration);
      setProgress(tween.start + (tween.target - tween.start) * k * (2 - k));
      if (k === 1) tween = null;
    } else if (state.playing && dt > 0) {
      setProgress(state.progress + dt * state.speed / 28);
      if (state.progress === 1) togglePlay(false);
    }
    return state.playing || !!tween;
  };

  document.querySelectorAll('.speed-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.speed = Number(btn.dataset.speed);
      document.querySelectorAll('.speed-btn').forEach(b => b.classList.toggle('active', b === btn));
    });
  });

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

  // Parameter selectors
  selectModelType.addEventListener('change', (e) => {
    state.modelType = e.target.value;
    ktScene.loadProject({ modelType: state.modelType });
    updateStats();
  });
  selectScale.addEventListener('change', (e) => {
    const val = Number(e.target.value);
    state.pxCm = Math.abs(val - 1) < 0.25 ? 1 : 1.5;
    ktScene.setParams({ pxCm: state.pxCm });
    updateStats();
  });
  selectThickness.addEventListener('change', (e) => {
    state.boardThickMm = Number(e.target.value);
    ktScene.setParams({ boardThickMm: state.boardThickMm });
    updateStats();
  });
  outerSelect.addEventListener('change', (e) => {
    state.outerMode = e.target.value;
    ktScene.setParams({ outerMode: state.outerMode });
    updateStats();
  });
  depthSelect.addEventListener('change', (e) => {
    state.reliefDepth = e.target.value;
    ktScene.setParams({ reliefDepth: state.reliefDepth });
    updateStats();
  });

  document.getElementById('chk-grid').addEventListener('change', (e) => {
    state.showGrid = e.target.checked;
    ktScene.setParams({ showGrid: state.showGrid });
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

  // =========================================================================
  // Standardized Asset Import (.ktpack.json OR raw Minecraft skin PNG)
  // =========================================================================
  async function handleIncomingFile(file) {
    if (!file) return;
    try {
      const payload = await parseUploadedAsset(file);
      state.projectName = payload.projectName;
      state.plaqueText = payload.plaqueText;
      state.modelType = payload.modelType;
      state.pxCm = Math.abs((payload.pxCm ?? 1) - 1) < 0.25 ? 1 : 1.5;
      state.boardThickMm = payload.boardThickMm;
      state.minReliefPixels = payload.minReliefPixels;
      state.eyeProtectRect = payload.eyeProtectRect;
      state.craftNotes = payload.craftNotes;
      state.skinCanvas = payload.skinCanvas;

      state.reliefDepth = payload.reliefDepth ?? state.reliefDepth;
      state.outerMode = payload.outerMode ?? state.outerMode;
      ktScene.loadProject({
        reliefDepth: state.reliefDepth,
        outerMode: state.outerMode,
        skinCanvas: state.skinCanvas,
        modelType: state.modelType,
        plaqueText: state.plaqueText,
        pxCm: state.pxCm,
        boardThickMm: state.boardThickMm,
        eyeProtectRect: state.eyeProtectRect,
        minReliefPixels: state.minReliefPixels,
      });
      updateStats();

      // Close modal and start fresh playback from Stage 1 so user immediately watches the new build!
      showModal(aiModal, false);
      ktScene.setCameraPreset('auto');
      setProgress(0);
      togglePlay(true);
    } catch (err) {
      alert(`导入失败：${err.message || err}`);
    }
  }

  // Quick upload button in right sidebar
  const quickInput = document.getElementById('quick-file-input');
  document.getElementById('btn-quick-upload').addEventListener('click', () => quickInput.click());
  quickInput.addEventListener('change', (e) => {
    handleIncomingFile(e.target.files?.[0]);
    e.target.value = '';
  });

  // Global drag-and-drop support onto the 3D window
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f) handleIncomingFile(f);
  });

  // AI Workflow Modal
  const aiPanelUpload = document.getElementById('ai-panel-upload');
  const aiPanelPrompt = document.getElementById('ai-panel-prompt');
  const promptTextarea = document.getElementById('agent-prompt-text');
  promptTextarea.value = STANDARD_AGENT_PROMPT;

  document.getElementById('btn-ai-modal').addEventListener('click', () => {
    showModal(aiModal, true);
  });
  document.getElementById('btn-close-ai-modal').addEventListener('click', () => {
    showModal(aiModal, false);
  });
  document.getElementById('btn-ai-done').addEventListener('click', () => {
    showModal(aiModal, false);
  });
  aiModal.addEventListener('click', (e) => {
    if (e.target === aiModal) showModal(aiModal, false);
  });

  document.querySelectorAll('.ai-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.aitab;
      document.querySelectorAll('.ai-tab-btn').forEach(b => b.classList.toggle('active', b === btn));
      aiPanelUpload.classList.toggle('hidden', tab !== 'upload');
      aiPanelPrompt.classList.toggle('hidden', tab !== 'prompt');
    });
  });

  const dropzone = document.getElementById('dropzone');
  const modalFileInput = document.getElementById('modal-file-input');
  document.getElementById('btn-pick-file').addEventListener('click', (e) => {
    e.stopPropagation();
    modalFileInput.click();
  });
  dropzone.addEventListener('click', () => modalFileInput.click());
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropzone.classList.remove('dragover');
    handleIncomingFile(e.dataTransfer?.files?.[0]);
  });
  modalFileInput.addEventListener('change', (e) => {
    handleIncomingFile(e.target.files?.[0]);
    e.target.value = '';
  });

  const btnCopyPrompt = document.getElementById('btn-copy-prompt');
  btnCopyPrompt.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(STANDARD_AGENT_PROMPT);
    } catch {
      promptTextarea.select();
      document.execCommand('copy');
    }
    btnCopyPrompt.querySelector('.ico-copy')?.classList.add('hidden');
    btnCopyPrompt.querySelector('.ico-check')?.classList.remove('hidden');
    const lbl = document.getElementById('btn-copy-label');
    if (lbl) lbl.textContent = '已复制到剪贴板';
    setTimeout(() => {
      btnCopyPrompt.querySelector('.ico-copy')?.classList.remove('hidden');
      btnCopyPrompt.querySelector('.ico-check')?.classList.add('hidden');
      if (lbl) lbl.textContent = '复制完整提示词';
    }, 2200);
  });

  document.getElementById('btn-export-ktpack').addEventListener('click', () => {
    const jsonText = buildKtPackJson(state, state.skinCanvas);
    const safeSlug = (state.projectName || 'custom_skin').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]+/g, '_');
    triggerDownload(new Blob([jsonText], { type: 'application/json;charset=utf-8' }), `${safeSlug}.ktpack.json`);
  });

  // =========================================================================
  // Blueprint Export Modal
  // =========================================================================
  const bpCanvas = document.getElementById('blueprint-preview-canvas');
  const previewBox = document.getElementById('sheet-preview-box');
  const bomBox = document.getElementById('bom-box');
  const modalSub = document.getElementById('modal-spec-sub');

  const gridToggle = document.getElementById('print-grid');
  let currentSheet, fullSheet;
  function refreshGrid() {
    if (!fullSheet) return;
    currentSheet = gridToggle.checked ? fullSheet : {
      ...fullSheet, layers: fullSheet.layers.filter(layer => !layer.grid),
    };
    drawSheet(bpCanvas,currentSheet);
  }
  gridToggle.addEventListener('change', refreshGrid);
  function refreshModalContent() {
    const derived = ktScene.craftData;
    const { pieces } = derived;
    const isBom = state.activeSheetTab === 'bom';
    const guide = state.activeSheetTab === 'cad';
    currentSheet = fullSheet = blueprint(state, derived, isBom ? 'combined' : state.activeSheetTab);
    const {width, height, holes, count, placements} = currentSheet || {};
    const position = id => {
      const {cell,turns} = placements[id];
      return '(' + cell.join(', ') + ') 格 · ' + '↑→↓←'[turns];
    };
    const spec = currentSheet ? width+' × '+height+' mm · '+currentSheet.columns+' 列 × '+currentSheet.rows+' 行 · 每格 '+currentSheet.tile+' mm · '+state.boardThickMm+' mm KT 板 · '+count+' 件 · '+holes+' 个内孔' : '当前没有独立浮雕贴片';
    modalSub.textContent = state.projectName + ' · ' + spec +
      (pieces.length && state.activeSheetTab !== 'main' ? ' · 二层 ' + derived.bases.length + ' / 三层 ' + derived.accents.length : '');
    previewBox.classList.toggle('hidden', isBom || !currentSheet);
    bomBox.classList.toggle('hidden', !isBom && !!currentSheet);
    document.getElementById('blueprint-actions').classList.toggle('hidden',isBom || !currentSheet);
    document.getElementById('grid-control').classList.toggle('hidden',isBom || !currentSheet);
    document.getElementById('blueprint-legend').textContent = guide ? '示意图勿印 · 灰线量尺寸，黑线裁穿，蓝虚线只折不裁' : '灰线量尺寸，每 5 格加深 · 只沿黑实线裁穿，保留粘舌';
    if (!currentSheet) {
      bomBox.textContent = '当前没有独立贴片，请使用主盒图或合版。';
    } else if (!isBom) {
      refreshGrid();
    } else {
      const partRows = derived.parts.map(p => {
        const w = (p.w * state.pxCm).toFixed(1);
        const h = (p.h * state.pxCm).toFixed(1);
        const d = (p.d * state.pxCm).toFixed(1);
        const allowedCn = p.allowedReliefFaces.map(f => FACE_CN[f]).join('、');
        return `<tr><td><strong>${p.id}</strong></td><td>${p.name}</td><td>${w}×${h}×${d} cm</td><td>${position(p.id)}</td><td>仅 ${allowedCn}（接触面清零）</td></tr>`;
      }).join('');
      const pieceRows = pieces.map(isl =>
        `<tr><td><code>${isl.code}</code></td><td>${isl.layer === 3 ? `三层 → ${isl.parentCode}` : '二层'}</td><td>${isl.partId}</td><td>${isl.faceCn}</td><td>${position(isl.code)}</td><td>(${isl.x0}, ${isl.y0})</td><td>${(isl.w * state.pxCm).toFixed(1)}×${(isl.h * state.pxCm).toFixed(1)} cm</td></tr>`
      ).join('');
      bomBox.innerHTML = `
        <p><strong>合版位置</strong>：从板面左上角 (0, 0) 按（列，行）数到图案外接框左上角，不计粘舌。箭头指原图上方。贴合坐标均从原面左上角起算。先贴二层 R 件，再将三层 A 件贴到同号 R 件上。</p>
        <table class="bom-table">
          <thead><tr><th>编号</th><th>部件</th><th>成品尺寸</th><th>合版位置 / 朝向</th><th>立体贴片面分配</th></tr></thead>
          <tbody>${partRows}</tbody>
        </table>
        <table class="bom-table" style="margin-top:14px;">
          <thead><tr><th>贴片号</th><th>层级 / 贴到</th><th>部件</th><th>贴合面</th><th>合版位置 / 朝向</th><th>贴合坐标(px)</th><th>实际尺寸</th></tr></thead>
          <tbody>${pieceRows}</tbody>
        </table>
      `;
    }
  }

  document.getElementById('btn-blueprint-modal').addEventListener('click', () => {
    showModal(modal, true);
    refreshModalContent();
  });
  document.getElementById('btn-close-modal').addEventListener('click', () => {
    showModal(modal, false);
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) showModal(modal, false);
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
    if (typeof blobOrUrl !== 'string') setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function exportSheet(format) {
    if (!currentSheet || state.activeSheetTab === 'bom') return;
    const slug = (state.projectName || 'KT').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]+/g, '_');
    const label = {combined:'黑线裁切',main:'黑线主盒',outer:'黑线贴片',cad:'折线示意_勿印'}[state.activeSheetTab];
    const depth = state.outerMode === 'relief' ? (ktScene.craftData.accents.length ? '三层' : '双层') : '单层';
    const filename = slug+'_'+depth+'_'+label+(gridToggle.checked ? '_网格_' : '_无网格_')+currentSheet.width+'x'+currentSheet.height+'mm.'+format;
    if (format === 'png') {
      bpCanvas.toBlob(blob => { if (blob) triggerDownload(blob, filename); }, 'image/png');
    } else {
      const pdf = format === 'pdf';
      const data = pdf ? toPDF(currentSheet) : toSVG(currentSheet);
      triggerDownload(new Blob([data], {type:pdf ? 'application/pdf' : 'image/svg+xml'}),filename);
    }
  }
  for (const format of ['png','svg','pdf']) {
    document.getElementById('btn-dl-'+format).addEventListener('click', () => exportSheet(format));
  }

  updateStats();
  setProgress(0);
}

function detectMobileDevice() {
  const flag = document.documentElement.dataset.mobileDevice;
  if (flag === 'true') return true;
  if (flag === 'false') return false;

  const nav = window.navigator || {};
  const ua = nav.userAgent || '';
  if (nav.userAgentData?.mobile === true) return true;
  if (
    !/WindowsWechat|MacWechat/i.test(ua) &&
    /iPhone|iPod|Android|Windows Phone|IEMobile|BlackBerry|BB10|Opera Mini|webOS|HarmonyOS|OpenHarmony|ArkWeb|\bMobile\b/i.test(ua)
  ) {
    return true;
  }
  if (/Macintosh/i.test(ua) && (nav.maxTouchPoints || 0) > 1) return true;
  if (typeof window.matchMedia === 'function') {
    const coarsePrimary = window.matchMedia('(pointer: coarse)').matches;
    const noHover = window.matchMedia('(hover: none)').matches;
    const noFinePointer = !window.matchMedia('(any-pointer: fine)').matches;
    if (coarsePrimary && (noHover || noFinePointer)) {
      const isWindowsPC = /Windows NT/i.test(ua);
      const shortestViewport = Math.min(
        window.innerWidth || screen.width || 9999,
        window.innerHeight || screen.height || 9999
      );
      if (!isWindowsPC || shortestViewport <= 768) return true;
    }
  }
  return false;
}

const isMobileBlocked = detectMobileDevice();
document.documentElement.dataset.mobileDevice = isMobileBlocked ? 'true' : 'false';
const mobileNoticeEl = document.getElementById('mobile-notice') || document.querySelector('.mobile-notice');

if (isMobileBlocked) {
  mobileNoticeEl?.removeAttribute('hidden');
  document.getElementById('app')?.remove();
} else {
  mobileNoticeEl?.setAttribute('hidden', '');
  bootstrap().catch(err => {
    console.error(err);
  });
}
