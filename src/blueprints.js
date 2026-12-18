import { FACE_CN } from './skinData.js';
import { blueprint, drawSheet } from './blueprintGenerator.js';
import { toSVG, toPDF } from './sheetOutput.js';

export function setupBlueprints({state, ktScene, showModal, modal, triggerDownload, authorized}) {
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

  document.getElementById('btn-blueprint-modal').addEventListener('click', async () => {
    if (!await authorized()) return;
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

  async function exportSheet(format) {
    if (!await authorized()) return;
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

}
