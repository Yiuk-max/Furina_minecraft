import './style.css';
import {
  FACE_CN,
  loadSkinImage,
  parseUploadedAsset,
  buildKtPackJson,
  extractCraftReliefPieces,
} from './skinData.js';
import { KTBoardScene } from './ktBoardScene.js';
import {
  renderCombinedPrintReadyToCanvas,
  renderMainSheetToCanvas,
  renderOuterSheetToCanvas,
  generateCombinedPrintReadySVG,
  generateMainSheetSVG,
  generateOuterSheetSVG,
} from './blueprintGenerator.js';

const STAGE_INFO = [
  {
    max: 0.14,
    title: '1. 整版定制 KT 图案板',
    desc: '整张 120×90 cm KT板主盒展开图 + 右侧精简整体立体浮雕板（已剔除两腿间/腋下等内侧接触面与小碎块）。',
  },
  {
    max: 0.28,
    title: '2. 大版粗裁拆分为 6 块独立区',
    desc: '去掉四周外框边料，将大板拆分为头部、躯干、左臂、右臂、左腿、右腿 6 个独立作业区，留出美工刀运刀空间。',
  },
  {
    max: 0.44,
    title: '3. 轮廓精裁、废料剥离与背面开V槽',
    desc: '沿外轮廓切下十字展开图，剥离四角废料；对齐白色废料区里的蓝色外置刻度，在背面切 45° V型半穿槽。',
  },
  {
    max: 0.60,
    title: '4. 90° 折叠粘接成 6 大刚性盒体',
    desc: '先内折灰色粘合舌边，再沿背面 V 槽依次折合左右侧面、背面与上下顶底盖，封闭成 6 个刚性立柱体。',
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

export const STANDARD_AGENT_PROMPT = `你是一位专业的 Minecraft 实体 KT 板结构工程与 3D 复刻交付助手。
我将发给你一张 Minecraft 皮肤原图（可能是 64×64、64×32 旧版或 128×128 高清图）。
请你按以下【kt-skin-package/v1 标准化流水线】处理并交付一个可直接上传到「KT板 3D 复刻工作室」的 .ktpack.json 文件（若当前工作区存在 scripts/kt_pipeline.py，可直接运行该脚本一键生成）：

### 必须执行的标准化处理步骤
1. **皮肤清洗与规格归一化**
   - 将皮肤规范为 64×64 RGBA PNG（保留 nearest-neighbor 像素锐度，严禁双线性模糊）。
   - 若为 64×32 旧版皮肤，将右臂/右腿复制到左臂/左腿对应 UV 区域。
   - 清除有效 UV 区域之外的作者水印、签名或杂散像素（如右侧 x=56..63, y=16..47 区域）。
2. **自动判定骨架模型（modelType）**
   - 检测右臂 x=54..55 (y=20..31) 与左臂 x=46..47 (y=52..63) 的透明度：
     - 几乎全透明 -> "alex"（3px 纤细臂）
     - 有不透明像素 -> "steve"（4px 标准臂）
3. **实体防干涉与精简工艺参数分析**
   - 内侧接触面（两腿内侧、双臂内侧、躯干两侧与顶底、头部颈底、脚底）严禁凸起装饰，外层纹理平印保留。
   - 观察头部正面 (Front, 8×8) 眼睛所在像素区域，给出 eyeProtectRect（通常为 {"x0":1,"y0":4,"x1":6,"y1":7}），确保刘海立体件实心化后绝不遮挡眼睛。
   - 根据角色风格命名 projectName（中文/英文）与底座铭牌 plaqueText（简短英文/拼音，≤20字符）。
   - 推荐物理比例 scalePxCm（默认 1.5，对应 48cm 成品高与 120×90cm 标准 KT板）和 boardThickMm（默认 5）。
4. **交付方式（二选一）**
   - **本地脚本一键生成（推荐）**：
     运行 \`python scripts/kt_pipeline.py "<皮肤路径>" --name "<角色名>" --plaque "<铭牌>" --model auto --scale 1.5 --thickness 5\`
     脚本将自动输出：
     ① \`blueprints/<slug>/<slug>.ktpack.json\`（拖入网页秒变新 3D 空中演示动画 + 工程图）
     ② 全套 1:1 纯净可打印工程图（图案零覆盖线，标注全在白色裁剪区）与说明书。
   - **纯 AI 环境直接输出单文件 JSON**：
     将清洗后的 64×64 PNG 转为 Base64 Data URL，严格按如下 JSON 结构保存为 \`<角色名>.ktpack.json\` 并提供下载：
\`\`\`json
{
  "schema": "kt-skin-package/v1",
  "projectName": "角色名称",
  "plaqueText": "CHARACTER · KT 3D",
  "modelType": "alex",
  "scalePxCm": 1.5,
  "boardThickMm": 5,
  "minReliefPixels": 10,
  "eyeProtectRect": { "x0": 1, "y0": 4, "x1": 6, "y1": 7 },
  "craftNotes": "简要工艺说明（骨架类型、主要立体件特征）",
  "skinDataUrl": "data:image/png;base64,<64x64清洗后PNG的base64>"
}
\`\`\`

请现在开始分析我附上的皮肤图片，并直接交付可用的 .ktpack.json 文件！`;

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
    activeSheetTab: 'combined',
  };

  let derived = extractCraftReliefPieces(state.skinCanvas, {
    modelType: state.modelType,
    minPixels: state.minReliefPixels,
    eyeProtectRect: state.eyeProtectRect,
  });

  const sceneCanvas = document.getElementById('scene-canvas');
  const ktScene = new KTBoardScene(sceneCanvas, state.skinCanvas, state);
  window.addEventListener('resize', () => ktScene.resize());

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

  function recomputeCraftData() {
    derived = extractCraftReliefPieces(state.skinCanvas, {
      modelType: state.modelType,
      minPixels: state.minReliefPixels,
      eyeProtectRect: state.eyeProtectRect,
    });
  }

  function refreshPreviewCanvas() {
    const previewCanvas = document.getElementById('skin-preview-canvas');
    const pctx = previewCanvas.getContext('2d');
    pctx.clearRect(0, 0, 128, 128);
    pctx.imageSmoothingEnabled = false;
    pctx.drawImage(state.skinCanvas, 0, 0, 128, 128);
  }

  function renderPartsList() {
    partsListEl.innerHTML = '';
    for (const p of derived.parts) {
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
    document.getElementById('stat-islands').textContent = `${derived.pieces.length} 块 (精简)`;
    document.getElementById('loaded-project-name').textContent = state.projectName;
    document.getElementById('loaded-project-notes').textContent =
      `骨架：${modelText} · 比例 1px=${state.pxCm}cm (总高 ${(32 * state.pxCm).toFixed(1)}cm) · 共 ${derived.pieces.length} 块精简浮雕件` +
      (state.craftNotes ? ` · ${state.craftNotes}` : '');
    selectModelType.value = state.modelType;
    selectScale.value = Math.abs(state.pxCm - 1) < 0.25 ? '1' : '1.5';
    selectThickness.value = String(state.boardThickMm);
    refreshPreviewCanvas();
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

  let tweenRaf = null;
  function animateProgressTo(target, durationMs = 550) {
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

  // Full 6-stage playback cycle (~28s at 1x so mid-air 360° front+back mounting is clearly visible!)
  let lastTime = performance.now();
  function tickPlayback(now) {
    const dt = (now - lastTime) / 1000;
    lastTime = now;
    if (state.playing) {
      const next = state.progress + (dt * state.speed) / 28;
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
    recomputeCraftData();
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
      state.pxCm = Math.abs((payload.pxCm ?? 1.5) - 1) < 0.25 ? 1 : 1.5;
      state.boardThickMm = payload.boardThickMm;
      state.minReliefPixels = payload.minReliefPixels;
      state.eyeProtectRect = payload.eyeProtectRect;
      state.craftNotes = payload.craftNotes;
      state.skinCanvas = payload.skinCanvas;

      recomputeCraftData();
      ktScene.loadProject({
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
      aiModal.classList.add('hidden');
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
  const aiModal = document.getElementById('ai-modal');
  const aiPanelUpload = document.getElementById('ai-panel-upload');
  const aiPanelPrompt = document.getElementById('ai-panel-prompt');
  const promptTextarea = document.getElementById('agent-prompt-text');
  promptTextarea.value = STANDARD_AGENT_PROMPT;

  document.getElementById('btn-ai-modal').addEventListener('click', () => {
    aiModal.classList.remove('hidden');
  });
  document.getElementById('btn-close-ai-modal').addEventListener('click', () => {
    aiModal.classList.add('hidden');
  });
  document.getElementById('btn-ai-done').addEventListener('click', () => {
    aiModal.classList.add('hidden');
  });
  aiModal.addEventListener('click', (e) => {
    if (e.target === aiModal) aiModal.classList.add('hidden');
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
  const modal = document.getElementById('blueprint-modal');
  const bpCanvas = document.getElementById('blueprint-preview-canvas');
  const previewBox = document.getElementById('sheet-preview-box');
  const bomBox = document.getElementById('bom-box');
  const modalSub = document.getElementById('modal-spec-sub');

  function refreshModalContent() {
    const factor = state.pxCm / 1.5;
    const modelLabel = state.modelType === 'steve' ? 'Steve 4px' : 'Alex 3px';
    modalSub.textContent = `${state.projectName} (${modelLabel}) · 1px = ${state.pxCm} cm · 成品总高 ${(32 * state.pxCm).toFixed(1)} cm · 板厚 ${state.boardThickMm} mm · 共 ${derived.pieces.length} 块精简整体贴片`;

    const isBom = state.activeSheetTab === 'bom';
    previewBox.classList.toggle('hidden', isBom);
    bomBox.classList.toggle('hidden', !isBom);

    const commonOpts = {
      pxCm: state.pxCm,
      boardThickMm: state.boardThickMm,
      modelType: state.modelType,
      projectName: state.projectName,
    };

    if (state.activeSheetTab === 'combined') {
      renderCombinedPrintReadyToCanvas(bpCanvas, state.skinCanvas, derived.pieces, derived.reliefMasks, commonOpts);
    } else if (state.activeSheetTab === 'main') {
      renderMainSheetToCanvas(bpCanvas, state.skinCanvas, derived.reliefMasks, {
        ...commonOpts,
        cleanPrint: true,
        mergeOuter: false,
      });
    } else if (state.activeSheetTab === 'outer') {
      renderOuterSheetToCanvas(bpCanvas, derived.pieces, {
        ...commonOpts,
        cleanPrint: true,
      });
    } else if (state.activeSheetTab === 'cad') {
      renderMainSheetToCanvas(bpCanvas, state.skinCanvas, derived.reliefMasks, {
        ...commonOpts,
        cleanPrint: false,
        mergeOuter: false,
      });
    } else {
      const partRows = derived.parts.map(p => {
        const w = (p.w * state.pxCm).toFixed(1);
        const h = (p.h * state.pxCm).toFixed(1);
        const d = (p.d * state.pxCm).toFixed(1);
        const allowedCn = p.allowedReliefFaces.map(f => FACE_CN[f]).join('、');
        return `<tr><td><strong>${p.id}</strong></td><td>${p.name}</td><td>${w}×${h}×${d} cm</td><td>仅 ${allowedCn}（接触面清零）</td></tr>`;
      }).join('');
      const pieceRows = derived.pieces.map(isl =>
        `<tr><td><code>${isl.code}</code></td><td>${isl.partId}</td><td>${isl.faceCn}</td><td>(${isl.x0}, ${isl.y0})</td><td>${(isl.w * state.pxCm).toFixed(1)}×${(isl.h * state.pxCm).toFixed(1)} cm</td></tr>`
      ).join('');
      bomBox.innerHTML = `
        <p><strong>防干涉与减难工艺清单 (BOM) — ${state.projectName}：</strong></p>
        <ul>
          <li><strong>单张完整可打印合版</strong>：${(120 * factor).toFixed(0)}×${(145 * factor).toFixed(0)} cm（${state.boardThickMm}mm KT板，图案零覆盖线，所有标注仅在白色裁剪区）</li>
          <li><strong>内侧接触面零浮雕</strong>：两腿内侧、双臂内侧、躯干两侧及顶底、头部颈底均不设凸起件，已平印保留纹理，拼装完全不卡壳</li>
          <li><strong>精简整体贴片</strong>：共 <strong>${derived.pieces.length} 块 4-连通整体大件</strong>，美工刀直裁不易断</li>
        </ul>
        <table class="bom-table">
          <thead><tr><th>编号</th><th>部件</th><th>成品体积</th><th>立体贴片面分配</th></tr></thead>
          <tbody>${partRows}</tbody>
        </table>
        <table class="bom-table" style="margin-top:14px;">
          <thead><tr><th>贴片号</th><th>部件</th><th>贴合面</th><th>左上坐标(px)</th><th>实际尺寸</th></tr></thead>
          <tbody>${pieceRows}</tbody>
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
      state.activeSheetTab = 'combined';
      refreshModalContent();
    }
    const slug = (state.projectName || 'KT').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]+/g, '_');
    const nameMap = {
      combined: `${slug}_PrintReady_Combined_${state.pxCm}cm.png`,
      main: `${slug}_PrintReady_Sheet1_Main_${state.pxCm}cm.png`,
      outer: `${slug}_PrintReady_Sheet2_Relief_${state.pxCm}cm.png`,
      cad: `${slug}_Reference_CAD_${state.pxCm}cm.png`,
    };
    bpCanvas.toBlob((blob) => {
      if (blob) triggerDownload(blob, nameMap[state.activeSheetTab] || 'KT_PrintReady.png');
    }, 'image/png');
  });

  document.getElementById('btn-dl-svg').addEventListener('click', () => {
    const slug = (state.projectName || 'KT').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]+/g, '_');
    const opts = {
      pxCm: state.pxCm,
      boardThickMm: state.boardThickMm,
      modelType: state.modelType,
      projectName: state.projectName,
    };
    let svgText = '';
    let fname = '';
    if (state.activeSheetTab === 'outer') {
      svgText = generateOuterSheetSVG(derived.pieces, { ...opts, cleanPrint: true });
      fname = `${slug}_PrintReady_Sheet2_Relief_${state.pxCm}cm.svg`;
    } else if (state.activeSheetTab === 'main') {
      svgText = generateMainSheetSVG(state.skinCanvas, derived.reliefMasks, { ...opts, cleanPrint: true });
      fname = `${slug}_PrintReady_Sheet1_Main_${state.pxCm}cm.svg`;
    } else if (state.activeSheetTab === 'cad') {
      svgText = generateMainSheetSVG(state.skinCanvas, derived.reliefMasks, { ...opts, cleanPrint: false });
      fname = `${slug}_Reference_CAD_${state.pxCm}cm.svg`;
    } else {
      svgText = generateCombinedPrintReadySVG(state.skinCanvas, derived.pieces, derived.reliefMasks, opts);
      fname = `${slug}_PrintReady_Combined_${state.pxCm}cm.svg`;
    }
    triggerDownload(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }), fname);
  });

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
