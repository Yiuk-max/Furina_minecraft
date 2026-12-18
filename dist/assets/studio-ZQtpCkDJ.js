const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./blueprints-D_JyZQO9.js","./projects-Cj3iFxPG.js","./presets-BRezSO6t.js","./presets-B_LGKM7O.css","./ktBoardScene-CxgII85V.js"])))=>i.map(i=>d[i]);
import{a as O,p as oe,_ as fe}from"./presets-BRezSO6t.js";import{o as F,l as ve,b as Ee,u as ke}from"./projects-Cj3iFxPG.js";import{K as xe}from"./ktBoardScene-CxgII85V.js";const be=`# Minecraft 皮肤 → KT板 3D 复刻与工程制图 · AI 标准化交付指南

通过本标准化流程，你可以**复制下方提示词发给任意 AI Agent（附带任意新的 Minecraft 皮肤图片）**，Agent 处理后交付一个 \`.ktpack.json\`（或清洗后的 \`.png\`），你只需在网页「KT板 3D 复刻工作室」中**一键上传 / 拖入页面**，即可立即生成：
1. **全新 6 阶段 3D 演示动画**（含阶段 5 **空中悬停 360° 旋转正面 + 背面浮雕贴片演示**）
2. **1:1 紧凑黑线裁切图**（黑实线裁穿；蓝虚线只在独立示意图上显示，折叠不切穿）
3. **自动匹配 Alex (3px 纤细臂) / Steve (4px 标准臂)** 与 **内侧接触面零干涉防撞优化**

---

## 一、三步全流程

1. **复制提示词给 Agent**：复制下方「标准 Agent 提示词」，连同你想做的 Minecraft 皮肤图片一起发给 AI Agent。
2. **获取标准交付包**：Agent 自动完成皮肤 64×64 归一化、UV 外水印清理、Alex/Steve 骨架判定、眼部保护区标定，并交付 \`<角色名>.ktpack.json\`（若在本地工作区运行 \`scripts/kt_pipeline.py\`，还会同步生成全套 PDF/SVG/PNG 工程图与说明书）。
3. **拖入网页秒出 3D 动画与工程图**：按 \`README.md\` 启动服务，登录后进入「3D 工作室」，直接把 \`.ktpack.json\`（或原图 \`.png\`）拖进页面或点击右上角 \`🤖 AI 换肤 / 导入包\`，即可即时切换新角色并导出黑线裁切合版。

---

## 二、标准 Agent 提示词（整段复制使用）

<!-- agent-prompt -->
你是一位专业的 Minecraft 实体 KT 板结构工程与 3D 复刻交付助手。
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
   - 除非用户指定，scalePxCm = 1.0（成品高 32 cm）、boardThickMm = 5。指定 1.5 时成品高 48 cm；不要为塞进固定板面缩小图案。
   - 三层加强叠贴设 reliefDepth="sculpted"，CLI 加 --relief-depth sculpted；标准双层为 "standard"。先贴 R 件，再贴同号 A 件。第三层只取第二层上有支撑、避开保护区的连续加厚区域，须独立套排并在清单标出对应关系。
4. **黑线裁切与套排（网页、脚本均执行）**
   - 每张板从左上角 (0, 0) 统一起格，1 个皮肤像素占 1 格（10 × scalePxCm 毫米）。旋转后所有像素边界、折线、贴片内孔仍须对齐整数格，板面宽高取整格；以彩色图案定位，不改变粘舌尺寸或斜边。允许多留空格，禁止缩放或错位挤排。
   - 主盒与贴片紧凑合版，可旋转 90° 的整数倍，不镜像。用贴片填空，件间净距和板边留量至少 3 mm。按实际皮肤轮廓校验；放不下就重新排版，不裁掉零件。
   - 打印图保留原色像素图案和 0.46 mm 黑实线，默认叠浅灰细网格，每 5 格略加深，灰线只量尺寸不裁切。沿 6 个主盒及所有贴片的真实轮廓画闭合线，含内孔和 7 个粘舌/盒；白色粘舌保留，根部不是裁切线。不要添加矩形包围框、标题、编号或其他说明。
   - 单独交付同尺寸、同位置的折线示意，黑实线裁穿、蓝虚线只折不裁穿（含粘舌根部）。先裁内孔，再裁外轮廓。用独立装配表说明方向与贴合坐标。
   - 给出实际板面尺寸、每格尺寸、列数、行数、外轮廓数与内孔数。仅 MOON 标准双层在 1 cm/px、默认提取参数下的验收样例为 25 件、4 内孔，板面按整格套排计算；不要对其他皮肤硬套数量。
5. **交付方式（二选一）**
   - **本地脚本一键生成（推荐）**：
     运行 \`python scripts/kt_pipeline.py "<皮肤路径>" --name "<角色名>" --plaque "<铭牌>" --model auto --scale 1.0 --thickness 5\`
     脚本将自动输出：
     ① \`blueprints/<slug>/<slug>.ktpack.json\`（拖入网页秒变新 3D 空中演示动画 + 工程图）
     ② 优先交付 KT_PrintReady_Combined_SingleSheet.pdf（100% 原尺寸黑线打印）与 KT_Reference_CAD_DieCut.png（折线示意，勿印），另附 SVG、分版和说明书。
   - **纯 AI 环境直接输出单文件 JSON**：
     将清洗后的 64×64 PNG 转为 Base64 Data URL，严格按如下 JSON 结构保存为 \`<角色名>.ktpack.json\` 并提供下载：
\`\`\`json
{
  "schema": "kt-skin-package/v1",
  "projectName": "角色名称",
  "plaqueText": "CHARACTER · KT 3D",
  "modelType": "alex",
  "scalePxCm": 1.0,
  "boardThickMm": 5,
  "minReliefPixels": 10,
  "reliefDepth": "standard",
  "eyeProtectRect": { "x0": 1, "y0": 4, "x1": 6, "y1": 7 },
  "craftNotes": "简要工艺说明（骨架类型、主要立体件特征）",
  "skinDataUrl": "data:image/png;base64,<64x64清洗后PNG的base64>"
}
\`\`\`

请直接交付文件。若只能提供 .ktpack.json，请说明导入网页后选择「黑线裁切合版 → 1:1 PDF」，不要声称已生成未验证的图纸。
<!-- agent-prompt -->

---

## 三、本地 CLI 一键命令参考

\`\`\`powershell
# 在项目根目录执行；完整制图需要 Node.js 18+、Python 3.10+、Pillow 和 PyMuPDF。
python -m pip install Pillow PyMuPDF
# 示例 1：自动检测骨架，生成 32cm 成品的导入包、黑线裁切图和折线示意
python scripts/kt_pipeline.py "E:\\MC\\48af8b9d69395463.png" --name "MOON_32cm" --plaque "MOON · 32CM EDITION"

# 三层版（另存，保留原双层图纸）
python scripts/kt_pipeline.py "public/skin.png" --name MOON_3L --relief-depth sculpted

# 示例 2：指定 Steve 4px 骨架与桌面迷你版 32cm 比例 (1px = 1.0cm)
python scripts/kt_pipeline.py "path\\to\\steve_skin.png" --name "STEVE" --model steve --scale 1.0 --thickness 3

# 示例 3：仅输出网页导入包 .ktpack.json（极速交付）
python scripts/kt_pipeline.py "path\\to\\any_skin.png" --name "HERO" --pack-only
\`\`\`

---

## 四、\`kt-skin-package/v1\` 标准字段说明

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| \`schema\` | string | 是 | 固定为 \`"kt-skin-package/v1"\` |
| \`projectName\` | string | 否 | 项目 / 角色名称（显示在网页与装配表，不印在板面） |
| \`plaqueText\` | string | 否 | 3D 展示底座前置铭牌文字（建议英文/数字，≤22 字符） |
| \`modelType\` | \`"alex"\` \\| \`"steve"\` | 否 | 骨架类型，留空或省略时网页会自动检测 |
| \`scalePxCm\` | number | 否 | 物理比例（网页 \`1.0\` / \`1.5\` cm/px，默认 \`1.0\`） |
| \`boardThickMm\` | number | 否 | KT 板厚度（\`3\`、\`5\` 或 \`8\` mm，默认 \`5\`） |
| \`reliefDepth\` | string | 否 | \`standard\` 双层（CLI 默认） / \`sculpted\` 三层（网页初始选项） |
| \`minReliefPixels\` | number | 否 | 最小浮雕面积阈值（默认 \`10\` px，过滤小碎块） |
| \`eyeProtectRect\` | \`{x0,y0,x1,y1}\` | 否 | 头部正面眼睛保护区（防止刘海实心化遮眼，默认 \`1,4,6,7\`） |
| \`craftNotes\` | string | 否 | 工艺摘要说明，导入后在弹窗与右侧面板展示 |
| \`skinDataUrl\` | string | 是 | 清洗后的 64×64 RGBA PNG 的 \`data:image/png;base64,...\` 字符串 |
`,$=[{max:.14,title:"1. 整版定制 KT 图案板",desc:"主盒和浮雕贴片分区演示；导出时紧凑套排。黑实线裁穿，蓝虚线只折不裁。"},{max:.28,title:"2. 大版粗裁拆分为 6 块独立区",desc:"先分清主盒和套排在空隙里的贴片，保留黑线内的白色粘舌，不要横切整板。"},{max:.44,title:"3. 轮廓精裁、废料剥离与背面开V槽",desc:"对照蓝虚线在背面开 V 槽，保留正面纸。沿黑实线先裁内孔，再裁外轮廓。"},{max:.6,title:"4. 90° 折叠粘接成 6 大刚性盒体",desc:"先内折粘合舌边，再沿背面 V 槽依次折合左右侧面、背面与上下顶底盖，封闭成 6 个刚性立柱体。"},{max:.855,title:"5. 空中悬停 360° 正面 + 背面浮雕贴装",desc:"6 大盒体升至空中并列展台：先完成正面/顶面/侧面浮雕飞入贴装 → 空中旋转 180° 露出背面 → 清晰演示背面整体浮雕飞入贴合 → 旋转回正！"},{max:1.01,title:"6. 零干涉总装拼接与立体成品展示",desc:"6 大盒体严丝合缝组装并落位双层展示底座（两腿内侧与腋下接触面平整无干涉），完整复刻高立体度 Minecraft 实体手办。"}],ce=be.split("<!-- agent-prompt -->")[1].trim();async function Ie(){const c=new URLSearchParams(location.search),p=c.get("id"),m="/?studio="+encodeURIComponent(location.search)+"#login";document.querySelector("a.guest-only").href=m;const{user:i}=await O("/me").catch(()=>({user:null}));if(document.body.classList.toggle("signed-in",!!i),!i)for(const e of document.querySelectorAll("#hud-left select, input[type=file]"))e.disabled=!0,e.title="登录后可以调整工艺参数和上传皮肤";async function k(){var t;const e=i&&await O("/me").catch(()=>null);return i&&((t=e==null?void 0:e.user)==null?void 0:t.id)===i.id?!0:(confirm("请先登录，再上传皮肤或导出工程图。前往登录？")&&(location.href=m),!1)}if(p&&!i){location.replace(m);return}let d;const x=c.get("preset"),b=oe.find(e=>e.key===x)??oe[0];if(p)d=await F(p);else if(c.has("default"))d=await F(c.get("default"),!0);else{const e=await O("/defaults"+(x?"?key="+encodeURIComponent(x):"")).catch(()=>null);if(e){if(!e.items.length)throw new Error("该默认皮肤已删除，请从皮肤库选择其他皮肤。");const t=e.items.find(a=>a.key==="00")||e.items[0];d=await F(t.id,!0)}}const w=d?{canvas:d.skinCanvas,modelType:d.modelType}:await ve(b.source),n={projectName:b.name,plaqueText:b.name+" · KT 3D",modelType:w.modelType,eyeProtectRect:{x0:1,y0:4,x1:6,y1:7},minReliefPixels:10,craftNotes:"内侧接触面零浮雕防干涉 · 精简 4-连通整体加厚件",skinCanvas:w.canvas,pxCm:1,boardThickMm:5,outerMode:"relief",reliefDepth:"sculpted",showGuides:!0,showGrid:!0,showTabs:!0,poseEnabled:!1,explodeEnabled:!1,progress:0,playing:!1,speed:1,activeSheetTab:"combined",...d},P=document.getElementById("select-fps"),T=document.getElementById("select-quality");function K(e,t){const a=localStorage.getItem(t);return Array.from(e.options).some(o=>o.value===a)&&(e.value=a),e.value}n.fps=Number(K(P,"kt_studio_fps")),n.quality=K(T,"kt_studio_quality");const de=document.getElementById("scene-canvas"),s=new xe(de,n.skinCanvas,n);window.addEventListener("resize",()=>s.resize()),P.addEventListener("change",()=>{s.setFrameLimit(Number(P.value)),localStorage.setItem("kt_studio_fps",P.value)}),T.addEventListener("change",()=>{s.setQuality(T.value),localStorage.setItem("kt_studio_quality",T.value)});const U=document.getElementById("blueprint-modal"),u=document.getElementById("ai-modal");function A(){s.setSuspended(document.hidden||!U.classList.contains("hidden")||!u.classList.contains("hidden"))}function I(e,t){e.classList.toggle("hidden",!t),A()}document.addEventListener("visibilitychange",A),A();const B=document.getElementById("timeline-slider"),V=document.getElementById("progress-readout"),C=document.getElementById("btn-play"),re=document.getElementById("btn-reset"),_=document.getElementById("btn-theme-toggle"),W=Array.from(document.querySelectorAll(".stage-btn"));let y=localStorage.getItem("kt_studio_theme")||"blue";function H(e){y=e==="amber"?"amber":"blue",document.documentElement.dataset.theme=y,s.setTheme(y),localStorage.setItem("kt_studio_theme",y)}H(y),_==null||_.addEventListener("click",()=>{H(y==="blue"?"amber":"blue")});const me=document.getElementById("stage-title"),pe=document.getElementById("stage-desc"),z=document.getElementById("parts-list"),N=Array.from(document.querySelectorAll(".cam-btn, .btn-chip")),J=document.getElementById("select-model-type"),Q=document.getElementById("select-scale"),Z=document.getElementById("select-thickness"),X=document.getElementById("select-outer-mode"),M=document.getElementById("select-relief-depth");function ue(){const t=document.getElementById("skin-preview-canvas").getContext("2d");t.clearRect(0,0,128,128),t.imageSmoothingEnabled=!1,t.drawImage(n.skinCanvas,0,0,128,128)}function R(){z.innerHTML="";for(const e of s.craftData.parts){const t=document.createElement("div");t.className="part-item"+(s.selectedPartId===e.id?" active":"");const a=(e.w*n.pxCm).toFixed(1),o=(e.h*n.pxCm).toFixed(1),r=(e.d*n.pxCm).toFixed(1);t.innerHTML=`<span>${e.shortName} <small style="color:#94a3b8">${e.id}</small></span><span class="part-dim">${a}×${o}×${r}cm</span>`,t.addEventListener("click",()=>{s.focusPart(e.id),R()}),z.appendChild(t)}}function f(){const e=n.modelType==="steve"?"Steve (4px)":"Alex (3px)";document.getElementById("project-title-heading").textContent=`KT板 3D 复刻工作室 · ${n.projectName}`,document.getElementById("project-subtitle").textContent=`${e} · 拆分 → 裁剪 → 折叠 → 空中360°正背贴片 → 总装`,document.getElementById("stat-model").textContent=e,document.getElementById("stat-height").textContent=`${(32*n.pxCm).toFixed(1)} cm`,document.getElementById("stat-thick").textContent=`${n.boardThickMm} mm`;const{bases:t,accents:a}=s.craftData;X.value=n.outerMode,M.value=n.reliefDepth,M.disabled=!i||n.outerMode!=="relief";const o=n.reliefDepth==="sculpted",r=n.outerMode!=="relief"?"无独立贴片":o?"二层 "+t.length+" · 三层 "+a.length:"二层 "+t.length+" 块";document.getElementById("stat-islands").textContent=t.length+a.length+" 件",document.getElementById("layer-note").textContent=i?M.disabled?"仅独立浮雕模式可选叠层。":t.length?o&&!a.length?"未找到可加厚的连续区域，当前只有二层。":o?"第二层 "+t.length+" 件 · 第三层 "+a.length+" 件":"每个贴片面只加一层。":"没有符合条件的贴片。":"游客只读 · 登录后可调整参数和导出图纸。",document.getElementById("loaded-project-name").textContent=n.projectName,document.getElementById("loaded-project-notes").textContent=`骨架：${e} · 比例 1px=${n.pxCm}cm (总高 ${(32*n.pxCm).toFixed(1)}cm) · ${r}`+(n.craftNotes?` · ${n.craftNotes}`:""),J.value=n.modelType,Q.value=Math.abs(n.pxCm-1)<.25?"1":"1.5",Z.value=String(n.boardThickMm),ue(),R()}let Y=-1;function ge(e){const t=Math.round(e*1e3);B.valueAsNumber!==t&&(B.value=t);const a=Math.round(e*100)+"%";V.textContent!==a&&(V.textContent=a);let o=$.findIndex(D=>e<=D.max);if(o===-1&&(o=$.length-1),o===Y)return;Y=o;const r=$[o];me.textContent=r.title,pe.textContent=r.desc,W.forEach((D,se)=>{D.classList.toggle("active",se===o),D.classList.toggle("done",se<o)})}function v(e){n.progress=Math.max(0,Math.min(1,e)),s.setProgress(n.progress),ge(n.progress)}let l=null;function g(e){var a,o;l=null,s.requestRender(),n.playing=e!==void 0?e:!n.playing,n.playing&&n.progress>=.999&&v(0),C.classList.toggle("playing",n.playing),(a=C.querySelector(".ico-play"))==null||a.classList.toggle("hidden",n.playing),(o=C.querySelector(".ico-pause"))==null||o.classList.toggle("hidden",!n.playing);const t=document.getElementById("btn-play-label");t&&(t.textContent=n.playing?"暂停演示":"演示全流程")}C.addEventListener("click",()=>g()),re.addEventListener("click",()=>{g(!1),v(0)}),B.addEventListener("input",()=>{g(!1),v(Number(B.value)/1e3)}),W.forEach(e=>{e.addEventListener("click",()=>{g(!1);const t=Number(e.dataset.progress);q(t,600)})});function q(e,t=550){n.playing&&g(!1),l={start:n.progress,target:e,duration:t/1e3,elapsed:0},s.requestRender()}s.advanceTimeline=e=>{if(l){l.elapsed+=e;const t=Math.min(1,l.elapsed/l.duration);v(l.start+(l.target-l.start)*t*(2-t)),t===1&&(l=null)}else n.playing&&e>0&&(v(n.progress+e*n.speed/28),n.progress===1&&g(!1));return n.playing||!!l},document.querySelectorAll(".speed-btn").forEach(e=>{e.addEventListener("click",()=>{n.speed=Number(e.dataset.speed),document.querySelectorAll(".speed-btn").forEach(t=>t.classList.toggle("active",t===e))})}),s.onCameraModeChange=e=>{N.forEach(t=>t.classList.toggle("active",t.dataset.cam===e))},N.forEach(e=>{e.addEventListener("click",()=>{const t=e.dataset.cam;s.selectedPartId=null,R(),s.setCameraPreset(t),N.forEach(a=>a.classList.toggle("active",a===e))})}),J.addEventListener("change",e=>{n.modelType=e.target.value,s.loadProject({modelType:n.modelType}),f()}),Q.addEventListener("change",e=>{const t=Number(e.target.value);n.pxCm=Math.abs(t-1)<.25?1:1.5,s.setParams({pxCm:n.pxCm}),f()}),Z.addEventListener("change",e=>{n.boardThickMm=Number(e.target.value),s.setParams({boardThickMm:n.boardThickMm}),f()}),X.addEventListener("change",e=>{n.outerMode=e.target.value,s.setParams({outerMode:n.outerMode}),f()}),M.addEventListener("change",e=>{n.reliefDepth=e.target.value,s.setParams({reliefDepth:n.reliefDepth}),f()}),document.getElementById("chk-grid").addEventListener("change",e=>{n.showGrid=e.target.checked,s.setParams({showGrid:n.showGrid})}),document.getElementById("chk-guides").addEventListener("change",e=>{n.showGuides=e.target.checked,s.setParams({showGuides:n.showGuides})}),document.getElementById("chk-tabs").addEventListener("change",e=>{n.showTabs=e.target.checked,s.setParams({showTabs:n.showTabs})}),document.getElementById("chk-pose").addEventListener("change",e=>{n.poseEnabled=e.target.checked,s.setParams({poseEnabled:n.poseEnabled}),n.poseEnabled&&n.progress<.99&&q(1,700)}),document.getElementById("chk-explode").addEventListener("change",e=>{n.explodeEnabled=e.target.checked,s.setParams({explodeEnabled:n.explodeEnabled}),n.explodeEnabled&&n.progress<.99&&q(1,700)});let j=!1;async function S(e){if(!(!e||j)){j=!0;try{if(!await k())return;document.getElementById("uploading").hidden=!1;const t=await ke(e);location.href="/studio.html?id="+t.id+"&play=1"}catch(t){alert("导入失败："+(t.message||"请检查图片格式和 WebGL 支持"))}finally{j=!1,document.getElementById("uploading").hidden=!0}}}const ee=document.getElementById("quick-file-input");document.getElementById("btn-quick-upload").addEventListener("click",()=>ee.click()),ee.addEventListener("change",e=>{var t;S((t=e.target.files)==null?void 0:t[0]),e.target.value=""}),window.addEventListener("dragover",e=>e.preventDefault()),window.addEventListener("drop",e=>{var a,o;e.preventDefault();const t=(o=(a=e.dataTransfer)==null?void 0:a.files)==null?void 0:o[0];t&&S(t)});const he=document.getElementById("ai-panel-upload"),ye=document.getElementById("ai-panel-prompt"),te=document.getElementById("agent-prompt-text");te.value=ce,document.getElementById("btn-ai-modal").addEventListener("click",()=>{I(u,!0)}),document.getElementById("btn-close-ai-modal").addEventListener("click",()=>{I(u,!1)}),document.getElementById("btn-ai-done").addEventListener("click",()=>{I(u,!1)}),u.addEventListener("click",e=>{e.target===u&&I(u,!1)}),document.querySelectorAll(".ai-tab-btn").forEach(e=>{e.addEventListener("click",()=>{const t=e.dataset.aitab;document.querySelectorAll(".ai-tab-btn").forEach(a=>a.classList.toggle("active",a===e)),he.classList.toggle("hidden",t!=="upload"),ye.classList.toggle("hidden",t!=="prompt")})});const h=document.getElementById("dropzone"),G=document.getElementById("modal-file-input");document.getElementById("btn-pick-file").addEventListener("click",e=>{e.stopPropagation(),G.click()}),h.addEventListener("click",()=>G.click()),h.addEventListener("dragover",e=>{e.preventDefault(),h.classList.add("dragover")}),h.addEventListener("dragleave",()=>h.classList.remove("dragover")),h.addEventListener("drop",e=>{var t,a;e.preventDefault(),e.stopPropagation(),h.classList.remove("dragover"),S((a=(t=e.dataTransfer)==null?void 0:t.files)==null?void 0:a[0])}),G.addEventListener("change",e=>{var t;S((t=e.target.files)==null?void 0:t[0]),e.target.value=""});const L=document.getElementById("btn-copy-prompt");if(L.addEventListener("click",async()=>{var t,a;try{await navigator.clipboard.writeText(ce)}catch{te.select(),document.execCommand("copy")}(t=L.querySelector(".ico-copy"))==null||t.classList.add("hidden"),(a=L.querySelector(".ico-check"))==null||a.classList.remove("hidden");const e=document.getElementById("btn-copy-label");e&&(e.textContent="已复制到剪贴板"),setTimeout(()=>{var o,r;(o=L.querySelector(".ico-copy"))==null||o.classList.remove("hidden"),(r=L.querySelector(".ico-check"))==null||r.classList.add("hidden"),e&&(e.textContent="复制完整提示词")},2200)}),document.getElementById("btn-export-ktpack").addEventListener("click",async()=>{if(!await k())return;const e=Ee(n,n.skinCanvas),t=(n.projectName||"custom_skin").replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]+/g,"_");ne(new Blob([e],{type:"application/json;charset=utf-8"}),`${t}.ktpack.json`)}),i){const{setupBlueprints:e}=await fe(async()=>{const{setupBlueprints:t}=await import("./blueprints-D_JyZQO9.js");return{setupBlueprints:t}},__vite__mapDeps([0,1,2,3,4]),import.meta.url);e({state:n,ktScene:s,showModal:I,modal:U,triggerDownload:ne,authorized:k})}function ne(e,t){const a=document.createElement("a");a.href=typeof e=="string"?e:URL.createObjectURL(e),a.download=t,document.body.appendChild(a),a.click(),a.remove(),typeof e!="string"&&setTimeout(()=>URL.revokeObjectURL(a.href),1e3)}f();const ae=new URLSearchParams(location.search).has("play");v(ae?0:1),ae&&g(!0)}function Le(){var i;const c=document.documentElement.dataset.mobileDevice;if(c==="true")return!0;if(c==="false")return!1;const p=window.navigator||{},m=p.userAgent||"";if(((i=p.userAgentData)==null?void 0:i.mobile)===!0||!/WindowsWechat|MacWechat/i.test(m)&&/iPhone|iPod|Android|Windows Phone|IEMobile|BlackBerry|BB10|Opera Mini|webOS|HarmonyOS|OpenHarmony|ArkWeb|\bMobile\b/i.test(m)||/Macintosh/i.test(m)&&(p.maxTouchPoints||0)>1)return!0;if(typeof window.matchMedia=="function"){const k=window.matchMedia("(pointer: coarse)").matches,d=window.matchMedia("(hover: none)").matches,x=!window.matchMedia("(any-pointer: fine)").matches;if(k&&(d||x)){const b=/Windows NT/i.test(m),w=Math.min(window.innerWidth||screen.width||9999,window.innerHeight||screen.height||9999);if(!b||w<=768)return!0}}return!1}window.addEventListener("pageshow",c=>{c.persisted&&location.reload()});const le=Le();document.documentElement.dataset.mobileDevice=le?"true":"false";const E=document.getElementById("mobile-notice")||document.querySelector(".mobile-notice");var ie;le?(E==null||E.removeAttribute("hidden"),(ie=document.getElementById("app"))==null||ie.remove()):(E==null||E.setAttribute("hidden",""),Ie().catch(c=>{console.error(c),alert(c.message||"工作室加载失败，请检查浏览器 WebGL 支持"),location.replace("/")}));
