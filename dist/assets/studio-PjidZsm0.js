const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./blueprints-BqRVtRiQ.js","./projects-Bx2FJ-Lx.js","./presets-CcqkuMO_.js","./presets-JnrJb5PJ.css","./ktBoardScene-BQfRSiGK.js"])))=>i.map(i=>d[i]);
import{a as O,p as se,_ as fe}from"./presets-CcqkuMO_.js";import{o as ye,a as F,l as ve,b as Ee,u as ke}from"./projects-Bx2FJ-Lx.js";import{K as xe}from"./ktBoardScene-BQfRSiGK.js";const be=`# Minecraft 皮肤 → KT板 3D 复刻与工程制图 · AI 标准化交付指南\r
\r
通过本标准化流程，你可以**复制下方提示词发给任意 AI Agent（附带任意新的 Minecraft 皮肤图片）**，Agent 处理后交付一个 \`.ktpack.json\`（或清洗后的 \`.png\`），你只需在网页「KT板 3D 复刻工作室」中**一键上传 / 拖入页面**，即可立即生成：\r
1. **全新 6 阶段 3D 演示动画**（含阶段 5 **空中悬停 360° 旋转正面 + 背面浮雕贴片演示**）\r
2. **1:1 紧凑黑线裁切图**（黑实线裁穿；蓝虚线只在独立示意图上显示，折叠不切穿）\r
3. **自动匹配 Alex (3px 纤细臂) / Steve (4px 标准臂)** 与 **内侧接触面零干涉防撞优化**\r
\r
---\r
\r
## 一、三步全流程\r
\r
1. **复制提示词给 Agent**：复制下方「标准 Agent 提示词」，连同你想做的 Minecraft 皮肤图片一起发给 AI Agent。\r
2. **获取标准交付包**：Agent 自动完成皮肤 64×64 归一化、UV 外水印清理、Alex/Steve 骨架判定、眼部保护区标定，并交付 \`<角色名>.ktpack.json\`（若在本地工作区运行 \`scripts/kt_pipeline.py\`，还会同步生成全套 PDF/SVG/PNG 工程图与说明书）。\r
3. **拖入网页秒出 3D 动画与工程图**：按 \`README.md\` 启动服务，登录后进入「3D 工作室」，直接把 \`.ktpack.json\`（或原图 \`.png\`）拖进页面或点击右上角 \`🤖 AI 换肤 / 导入包\`，即可即时切换新角色并导出黑线裁切合版。\r
\r
---\r
\r
## 二、标准 Agent 提示词（整段复制使用）\r
\r
<!-- agent-prompt -->\r
你是一位专业的 Minecraft 实体 KT 板结构工程与 3D 复刻交付助手。\r
我将发给你一张 Minecraft 皮肤原图（可能是 64×64、64×32 旧版或 128×128 高清图）。\r
请你按以下【kt-skin-package/v1 标准化流水线】处理并交付一个可直接上传到「KT板 3D 复刻工作室」的 .ktpack.json 文件（若当前工作区存在 scripts/kt_pipeline.py，可直接运行该脚本一键生成）：\r
\r
### 必须执行的标准化处理步骤\r
1. **皮肤清洗与规格归一化**\r
   - 将皮肤规范为 64×64 RGBA PNG（保留 nearest-neighbor 像素锐度，严禁双线性模糊）。\r
   - 若为 64×32 旧版皮肤，将右臂/右腿复制到左臂/左腿对应 UV 区域。\r
   - 清除有效 UV 区域之外的作者水印、签名或杂散像素（如右侧 x=56..63, y=16..47 区域）。\r
2. **自动判定骨架模型（modelType）**\r
   - 检测右臂 x=54..55 (y=20..31) 与左臂 x=46..47 (y=52..63) 的透明度：\r
     - 几乎全透明 -> "alex"（3px 纤细臂）\r
     - 有不透明像素 -> "steve"（4px 标准臂）\r
3. **实体结构保形与防碎块精简（关键经验）**\r
   - **双层口径一致**：Minecraft 皮肤由 inner（基础层）+ outer（外层）叠加而成，**outer 层才是细节层**；任何预览与对照图都必须用 \`inner + outer\` 合成，严禁只看 inner。\r
   - **先枚举 outer 分布，再定参数**：不要盲目套用默认参数。先逐面统计 outer 像素（重点看头顶、脸侧发丝、2px 袖口、2~6px 腿饰/袜口），确认没有被误删。\r
   - **配饰不要太碎、要保持形状以降低拼装难度**：\r
     - 同一造型（如斜角相连的发丝、恶魔角、蝴蝶结、袖口、背带）应按 **8-连通** 保持为完整大件，不要拆成一堆 1~2px 零散碎块。\r
     - **按语义清理碎点**：若皮肤外层存在无造型意义的渐变噪点/孤立 1px 杂点，可将该部分直接压平回 inner（或清理掉），只把真正有立体造型意义的配饰保留为独立件，必要时对断裂发丝做 1px 合理搭桥，兼顾造型完整与手工可拼装性。\r
   - **眼部保护区（eyeProtectRect）按需开启**：先逐像素查看头部正面 (Front, 8×8) 眼睛与刘海关系。若皮肤本身就是**刘海遮眼 / 护目镜 / 不对称发型**，请设为 \`null\`（不要强行挖洞破坏刘海）；仅在确需露出双眼时再标定 \`{"x0":1,"y0":4,"x1":6,"y1":7}\`。\r
   - **内侧防干涉与标准双层**：两腿内侧、双臂内侧、躯干两侧与颈底不凸起（平印保留）；手臂顶底与脚底外层可保留。默认使用 \`reliefDepth: "standard"\`（忠实还原双层结构，不凭颜色强行多造第 3 层台阶）。\r
   - 根据角色风格命名 projectName（中文/英文）与底座铭牌 plaqueText（简短英文/拼音，≤20字符）。\r
   - 除非用户指定，scalePxCm = 1.0（成品高 32 cm）、boardThickMm = 5。指定 1.5 时成品高 48 cm；不要为塞进固定板面缩小图案。\r
   - 仅当明确需要三层加强叠贴时才设 reliefDepth="sculpted"，CLI 加 --relief-depth sculpted。先贴 R 件，再贴同号 A 件。\r
   - **交付前逐项核验**：用 \`inner + outer\` 合成图核对头发、袖口、腿饰、肩部顶面是否完整；若运行本地脚本（\`scripts/kt_pipeline.py\`），注意与网页端（8-连通全保留）口径对齐，并确保不破坏 \`test_blueprints.py\` 基线。\r
4. **黑线裁切与套排（网页、脚本均执行）**\r
   - 每张板从左上角 (0, 0) 统一起格，1 个皮肤像素占 1 格（10 × scalePxCm 毫米）。旋转后所有像素边界、折线、贴片内孔仍须对齐整数格，板面宽高取整格；以彩色图案定位，不改变粘舌尺寸或斜边。允许多留空格，禁止缩放或错位挤排。\r
   - 主盒与贴片紧凑合版，可旋转 90° 的整数倍，不镜像。用贴片填空，件间净距和板边留量至少 3 mm。按实际皮肤轮廓校验；放不下就重新排版，不裁掉零件。\r
   - 打印图保留原色像素图案和 0.46 mm 黑实线，默认叠浅灰细网格，每 5 格略加深，灰线只量尺寸不裁切。沿 6 个主盒及所有贴片的真实轮廓画闭合线，含内孔和 7 个粘舌/盒；白色粘舌保留，根部不是裁切线。不要添加矩形包围框、标题、编号或其他说明。\r
   - 单独交付同尺寸、同位置的折线示意，黑实线裁穿、蓝虚线只折不裁穿（含粘舌根部）。先裁内孔，再裁外轮廓。用独立装配表说明方向与贴合坐标。\r
   - 给出实际板面尺寸、每格尺寸、列数、行数、外轮廓数与内孔数。仅 MOON 标准双层在 1 cm/px、默认提取参数下的验收样例为 25 件、4 内孔，板面按整格套排计算；不要对其他皮肤硬套数量。\r
5. **交付方式（二选一）**\r
   - **本地脚本一键生成（推荐）**：\r
     运行 \`python scripts/kt_pipeline.py "<皮肤路径>" --name "<角色名>" --plaque "<铭牌>" --model auto --scale 1.0 --thickness 5\`\r
     脚本将自动输出：\r
     ① \`blueprints/<slug>/<slug>.ktpack.json\`（拖入网页秒变新 3D 空中演示动画 + 工程图）\r
     ② 优先交付 KT_PrintReady_Combined_SingleSheet.pdf（100% 原尺寸黑线打印）与 KT_Reference_CAD_DieCut.png（折线示意，勿印），另附 SVG、分版和说明书。\r
   - **纯 AI 环境直接输出单文件 JSON**：\r
     将清洗后的 64×64 PNG 转为 Base64 Data URL，严格按如下 JSON 结构保存为 \`<角色名>.ktpack.json\` 并提供下载：\r
\`\`\`json\r
{\r
  "schema": "kt-skin-package/v1",\r
  "projectName": "角色名称",\r
  "plaqueText": "CHARACTER · KT 3D",\r
  "modelType": "alex",\r
  "scalePxCm": 1.0,\r
  "boardThickMm": 5,\r
  "minReliefPixels": 1,\r
  "reliefDepth": "standard",\r
  "eyeProtectRect": null,\r
  "craftNotes": "简要工艺说明（骨架类型、主要立体件特征与碎块合并策略）",\r
  "skinDataUrl": "data:image/png;base64,<64x64清洗后PNG的base64>"\r
}\r
\`\`\`\r
\r
请直接交付文件。若只能提供 .ktpack.json，请说明导入网页后选择「黑线裁切合版 → 1:1 PDF」，不要声称已生成未验证的图纸。\r
<!-- agent-prompt -->\r
\r
---\r
\r
## 三、本地 CLI 一键命令参考\r
\r
\`\`\`powershell\r
# 在项目根目录执行；完整制图需要 Node.js 18+、Python 3.10+、Pillow 和 PyMuPDF。\r
python -m pip install Pillow PyMuPDF\r
# 示例 1：自动检测骨架，生成 32cm 成品的导入包、黑线裁切图和折线示意\r
python scripts/kt_pipeline.py "E:\\MC\\48af8b9d69395463.png" --name "MOON_32cm" --plaque "MOON · 32CM EDITION"\r
\r
# 三层版（另存，保留原双层图纸）\r
python scripts/kt_pipeline.py "public/skin.png" --name MOON_3L --relief-depth sculpted\r
\r
# 示例 2：指定 Steve 4px 骨架与桌面迷你版 32cm 比例 (1px = 1.0cm)\r
python scripts/kt_pipeline.py "path\\to\\steve_skin.png" --name "STEVE" --model steve --scale 1.0 --thickness 3\r
\r
# 示例 3：仅输出网页导入包 .ktpack.json（极速交付）\r
python scripts/kt_pipeline.py "path\\to\\any_skin.png" --name "HERO" --pack-only\r
\`\`\`\r
\r
---\r
\r
## 四、\`kt-skin-package/v1\` 标准字段说明\r
\r
| 字段 | 类型 | 必填 | 说明 |\r
| :--- | :--- | :---: | :--- |\r
| \`schema\` | string | 是 | 固定为 \`"kt-skin-package/v1"\` |\r
| \`projectName\` | string | 否 | 项目 / 角色名称（显示在网页与装配表，不印在板面） |\r
| \`plaqueText\` | string | 否 | 3D 展示底座前置铭牌文字（建议英文/数字，≤22 字符） |\r
| \`modelType\` | \`"alex"\` \\| \`"steve"\` | 否 | 骨架类型，留空或省略时网页会自动检测 |\r
| \`scalePxCm\` | number | 否 | 物理比例（网页 \`1.0\` / \`1.5\` cm/px，默认 \`1.0\`） |\r
| \`boardThickMm\` | number | 否 | KT 板厚度（\`3\`、\`5\` 或 \`8\` mm，默认 \`5\`） |\r
| \`reliefDepth\` | string | 否 | \`standard\` 标准双层（默认） / \`sculpted\` 三层加强叠贴 |\r
| \`minReliefPixels\` | number | 否 | 最小浮雕面积阈值（网页默认 \`1\` 全捕捉；可按皮肤语义设 \`2\`~\`4\` 或由 Agent 压平噪点） |\r
| \`eyeProtectRect\` | \`{x0,y0,x1,y1}\` \\| \`null\` | 否 | 头部正面眼睛保护区（默认 \`null\` 不挖洞，避免破坏遮眼刘海；需露眼时再设为 \`{1,4,6,7}\`） |\r
| \`craftNotes\` | string | 否 | 工艺摘要说明，导入后在弹窗与右侧面板展示 |\r
| \`skinDataUrl\` | string | 是 | 清洗后的 64×64 RGBA PNG 的 \`data:image/png;base64,...\` 字符串 |\r
`,K=[{max:.14,title:"1. 整版定制 KT 图案板",desc:"主盒和浮雕贴片分区演示；导出时紧凑套排。黑实线裁穿，蓝虚线只折不裁。"},{max:.28,title:"2. 大版粗裁拆分为 6 块独立区",desc:"先分清主盒和套排在空隙里的贴片，保留黑线内的白色粘舌，不要横切整板。"},{max:.44,title:"3. 轮廓精裁、废料剥离与背面开V槽",desc:"对照蓝虚线在背面开 V 槽，保留正面纸。沿黑实线先裁内孔，再裁外轮廓。"},{max:.6,title:"4. 90° 折叠粘接成 6 大刚性盒体",desc:"先内折粘合舌边，再沿背面 V 槽依次折合左右侧面、背面与上下顶底盖，封闭成 6 个刚性立柱体。"},{max:.855,title:"5. 空中悬停 360° 正面 + 背面浮雕贴装",desc:"6 大盒体升至空中并列展台：先完成正面/顶面/侧面浮雕飞入贴装 → 空中旋转 180° 露出背面 → 清晰演示背面整体浮雕飞入贴合 → 旋转回正！"},{max:1.01,title:"6. 零干涉总装拼接与立体成品展示",desc:"6 大盒体严丝合缝组装并落位双层展示底座（两腿内侧与腋下接触面平整无干涉），完整复刻高立体度 Minecraft 实体手办。"}],oe=be.split("<!-- agent-prompt -->")[1].trim();async function we(){const o=new URLSearchParams(location.search),m=o.get("id"),p=o.get("share"),h="/?studio="+encodeURIComponent(location.search)+"#login";document.querySelector("a.guest-only").href=h;const{user:c}=await O("/me").catch(()=>({user:null}));if(document.body.classList.toggle("signed-in",!!c),!c)for(const e of document.querySelectorAll("#hud-left select, input[type=file]"))e.disabled=!0,e.title="登录后可以调整工艺参数和上传皮肤";async function k(){var n;const e=c&&await O("/me").catch(()=>null);return c&&((n=e==null?void 0:e.user)==null?void 0:n.id)===c.id?!0:(confirm("请先登录，再上传皮肤或导出工程图。前往登录？")&&(location.href=h),!1)}if(m&&!c){location.replace(h);return}let l;const x=o.get("preset"),b=se.find(e=>e.key===x)??se[0];if(p)l=await ye(p);else if(m)l=await F(m);else if(o.has("default"))l=await F(o.get("default"),!0);else{const e=await O("/defaults"+(x?"?key="+encodeURIComponent(x):"")).catch(()=>null);if(e){if(!e.items.length)throw new Error("该默认皮肤已删除，请从皮肤库选择其他皮肤。");const n=e.items.find(a=>a.key==="00")||e.items[0];l=await F(n.id,!0)}}const U=l?{canvas:l.skinCanvas,modelType:l.modelType}:await ve(b.source),t={projectName:b.name,plaqueText:b.name+" · KT 3D",modelType:U.modelType,eyeProtectRect:null,minReliefPixels:1,craftNotes:"完整保留外层多块结构 · 原版双层比例",skinCanvas:U.canvas,pxCm:1,boardThickMm:5,outerMode:"relief",reliefDepth:"standard",showGuides:!0,showGrid:!0,showTabs:!0,poseEnabled:!1,explodeEnabled:!1,progress:0,playing:!1,speed:1,activeSheetTab:"combined",...l},P=document.getElementById("select-fps"),T=document.getElementById("select-quality");function $(e,n){const a=localStorage.getItem(n);return Array.from(e.options).some(s=>s.value===a)&&(e.value=a),e.value}t.fps=Number($(P,"kt_studio_fps")),t.quality=$(T,"kt_studio_quality");const le=document.getElementById("scene-canvas"),r=new xe(le,t.skinCanvas,t);window.addEventListener("resize",()=>r.resize()),P.addEventListener("change",()=>{r.setFrameLimit(Number(P.value)),localStorage.setItem("kt_studio_fps",P.value)}),T.addEventListener("change",()=>{r.setQuality(T.value),localStorage.setItem("kt_studio_quality",T.value)});const V=document.getElementById("blueprint-modal"),u=document.getElementById("ai-modal");function S(){r.setSuspended(document.hidden||!V.classList.contains("hidden")||!u.classList.contains("hidden"))}function w(e,n){e.classList.toggle("hidden",!n),S()}document.addEventListener("visibilitychange",S),S();const B=document.getElementById("timeline-slider"),W=document.getElementById("progress-readout"),C=document.getElementById("btn-play"),D=document.getElementById("btn-theme-toggle"),H=Array.from(document.querySelectorAll(".stage-btn"));let f=localStorage.getItem("kt_studio_theme")||"blue";function z(e){f=e==="amber"?"amber":"blue",document.documentElement.dataset.theme=f,r.setTheme(f),localStorage.setItem("kt_studio_theme",f)}z(f),D==null||D.addEventListener("click",()=>{z(f==="blue"?"amber":"blue")});const de=document.getElementById("stage-title"),me=document.getElementById("stage-desc"),J=document.getElementById("parts-list"),A=Array.from(document.querySelectorAll(".cam-btn, .btn-chip")),Q=document.getElementById("select-model-type"),Z=document.getElementById("select-scale"),X=document.getElementById("select-thickness"),Y=document.getElementById("select-outer-mode"),_=document.getElementById("select-relief-depth");function pe(){const n=document.getElementById("skin-preview-canvas").getContext("2d");n.clearRect(0,0,128,128),n.imageSmoothingEnabled=!1,n.drawImage(t.skinCanvas,0,0,128,128)}function N(){J.innerHTML="";for(const e of r.craftData.parts){const n=document.createElement("div");n.className="part-item"+(r.selectedPartId===e.id?" active":"");const a=(e.w*t.pxCm).toFixed(1),s=(e.h*t.pxCm).toFixed(1),d=(e.d*t.pxCm).toFixed(1);n.innerHTML=`<span>${e.shortName} <small style="color:#94a3b8">${e.id}</small></span><span class="part-dim">${a}×${s}×${d}cm</span>`,n.addEventListener("click",()=>{r.focusPart(e.id),N()}),J.appendChild(n)}}function y(){const e=t.modelType==="steve"?"Steve (4px)":"Alex (3px)";document.getElementById("project-title-heading").textContent=`KT板 3D 复刻工作室 · ${t.projectName}`,document.getElementById("stat-model").textContent=e,document.getElementById("stat-height").textContent=`${(32*t.pxCm).toFixed(1)} cm`,document.getElementById("stat-thick").textContent=`${t.boardThickMm} mm`;const{bases:n,accents:a}=r.craftData;Y.value=t.outerMode,_.value=t.reliefDepth,_.disabled=!c||t.outerMode!=="relief";const s=t.reliefDepth==="sculpted",d=t.outerMode!=="relief"?"无独立贴片":s?"二层 "+n.length+" · 三层 "+a.length:"二层 "+n.length+" 块";document.getElementById("stat-islands").textContent=n.length+a.length+" 件",document.getElementById("loaded-project-name").textContent=t.projectName,document.getElementById("loaded-project-notes").textContent=`骨架：${e} · 比例 1px=${t.pxCm}cm (总高 ${(32*t.pxCm).toFixed(1)}cm) · ${d}`+(t.craftNotes?` · ${t.craftNotes}`:""),Q.value=t.modelType,Z.value=Math.abs(t.pxCm-1)<.25?"1":"1.5",X.value=String(t.boardThickMm),pe(),N()}let ee=-1;function ue(e){const n=Math.round(e*1e3);B.valueAsNumber!==n&&(B.value=n);const a=Math.round(e*100)+"%";W.textContent!==a&&(W.textContent=a);let s=K.findIndex(M=>e<=M.max);if(s===-1&&(s=K.length-1),s===ee)return;ee=s;const d=K[s];de.textContent=d.title,me.textContent=d.desc,H.forEach((M,re)=>{M.classList.toggle("active",re===s),M.classList.toggle("done",re<s)})}function L(e){t.progress=Math.max(0,Math.min(1,e)),r.setProgress(t.progress),ue(t.progress)}let i=null;function v(e){var a,s;i=null,r.requestRender(),t.playing=e!==void 0?e:!t.playing,t.playing&&t.progress>=.999&&L(0),C.classList.toggle("playing",t.playing),(a=C.querySelector(".ico-play"))==null||a.classList.toggle("hidden",t.playing),(s=C.querySelector(".ico-pause"))==null||s.classList.toggle("hidden",!t.playing);const n=document.getElementById("btn-play-label");n&&(n.textContent=t.playing?"暂停演示":"演示全流程")}C.addEventListener("click",()=>v()),B.addEventListener("input",()=>{v(!1),L(Number(B.value)/1e3)}),H.forEach(e=>{e.addEventListener("click",()=>{v(!1);const n=Number(e.dataset.progress);R(n,600)})});function R(e,n=550){t.playing&&v(!1),i={start:t.progress,target:e,duration:n/1e3,elapsed:0},r.requestRender()}r.advanceTimeline=e=>{if(i){i.elapsed+=e;const n=Math.min(1,i.elapsed/i.duration);L(i.start+(i.target-i.start)*n*(2-n)),n===1&&(i=null)}else t.playing&&e>0&&(L(t.progress+e*t.speed/28),t.progress===1&&v(!1));return t.playing||!!i},document.querySelectorAll(".speed-btn").forEach(e=>{e.addEventListener("click",()=>{t.speed=Number(e.dataset.speed),document.querySelectorAll(".speed-btn").forEach(n=>n.classList.toggle("active",n===e))})}),r.onCameraModeChange=e=>{A.forEach(n=>n.classList.toggle("active",n.dataset.cam===e))},A.forEach(e=>{e.addEventListener("click",()=>{const n=e.dataset.cam;r.selectedPartId=null,N(),r.setCameraPreset(n),A.forEach(a=>a.classList.toggle("active",a===e))})}),Q.addEventListener("change",e=>{t.modelType=e.target.value,r.loadProject({modelType:t.modelType}),y()}),Z.addEventListener("change",e=>{const n=Number(e.target.value);t.pxCm=Math.abs(n-1)<.25?1:1.5,r.setParams({pxCm:t.pxCm}),y()}),X.addEventListener("change",e=>{t.boardThickMm=Number(e.target.value),r.setParams({boardThickMm:t.boardThickMm}),y()}),Y.addEventListener("change",e=>{t.outerMode=e.target.value,r.setParams({outerMode:t.outerMode}),y()}),_.addEventListener("change",e=>{t.reliefDepth=e.target.value,r.setParams({reliefDepth:t.reliefDepth}),y()}),document.getElementById("chk-grid").addEventListener("change",e=>{t.showGrid=e.target.checked,r.setParams({showGrid:t.showGrid})}),document.getElementById("chk-guides").addEventListener("change",e=>{t.showGuides=e.target.checked,r.setParams({showGuides:t.showGuides})}),document.getElementById("chk-tabs").addEventListener("change",e=>{t.showTabs=e.target.checked,r.setParams({showTabs:t.showTabs})}),document.getElementById("chk-pose").addEventListener("change",e=>{t.poseEnabled=e.target.checked,r.setParams({poseEnabled:t.poseEnabled}),t.poseEnabled&&t.progress<.99&&R(1,700)}),document.getElementById("chk-explode").addEventListener("change",e=>{t.explodeEnabled=e.target.checked,r.setParams({explodeEnabled:t.explodeEnabled}),t.explodeEnabled&&t.progress<.99&&R(1,700)});let q=!1;async function j(e){if(!(!e||q)){q=!0;try{if(!await k())return;document.getElementById("uploading").hidden=!1;const n=await ke(e);location.href="/studio.html?id="+n.id+"&play=1"}catch(n){alert("导入失败："+(n.message||"请检查图片格式和 WebGL 支持"))}finally{q=!1,document.getElementById("uploading").hidden=!0}}}window.addEventListener("dragover",e=>e.preventDefault()),window.addEventListener("drop",e=>{var a,s;e.preventDefault();const n=(s=(a=e.dataTransfer)==null?void 0:a.files)==null?void 0:s[0];n&&j(n)});const ge=document.getElementById("ai-panel-upload"),he=document.getElementById("ai-panel-prompt"),te=document.getElementById("agent-prompt-text");te.value=oe,document.getElementById("btn-ai-modal").addEventListener("click",()=>{w(u,!0)}),document.getElementById("btn-close-ai-modal").addEventListener("click",()=>{w(u,!1)}),document.getElementById("btn-ai-done").addEventListener("click",()=>{w(u,!1)}),u.addEventListener("click",e=>{e.target===u&&w(u,!1)}),document.querySelectorAll(".ai-tab-btn").forEach(e=>{e.addEventListener("click",()=>{const n=e.dataset.aitab;document.querySelectorAll(".ai-tab-btn").forEach(a=>a.classList.toggle("active",a===e)),ge.classList.toggle("hidden",n!=="upload"),he.classList.toggle("hidden",n!=="prompt")})});const g=document.getElementById("dropzone"),G=document.getElementById("modal-file-input");document.getElementById("btn-pick-file").addEventListener("click",e=>{e.stopPropagation(),G.click()}),g.addEventListener("click",()=>G.click()),g.addEventListener("dragover",e=>{e.preventDefault(),g.classList.add("dragover")}),g.addEventListener("dragleave",()=>g.classList.remove("dragover")),g.addEventListener("drop",e=>{var n,a;e.preventDefault(),e.stopPropagation(),g.classList.remove("dragover"),j((a=(n=e.dataTransfer)==null?void 0:n.files)==null?void 0:a[0])}),G.addEventListener("change",e=>{var n;j((n=e.target.files)==null?void 0:n[0]),e.target.value=""});const I=document.getElementById("btn-copy-prompt");if(I.addEventListener("click",async()=>{var n,a;try{await navigator.clipboard.writeText(oe)}catch{te.select(),document.execCommand("copy")}(n=I.querySelector(".ico-copy"))==null||n.classList.add("hidden"),(a=I.querySelector(".ico-check"))==null||a.classList.remove("hidden");const e=document.getElementById("btn-copy-label");e&&(e.textContent="已复制到剪贴板"),setTimeout(()=>{var s,d;(s=I.querySelector(".ico-copy"))==null||s.classList.remove("hidden"),(d=I.querySelector(".ico-check"))==null||d.classList.add("hidden"),e&&(e.textContent="复制完整提示词")},2200)}),document.getElementById("btn-export-ktpack").addEventListener("click",async()=>{if(!await k())return;const e=Ee(t,t.skinCanvas),n=(t.projectName||"custom_skin").replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]+/g,"_");ne(new Blob([e],{type:"application/json;charset=utf-8"}),`${n}.ktpack.json`)}),c){const{setupBlueprints:e}=await fe(async()=>{const{setupBlueprints:n}=await import("./blueprints-BqRVtRiQ.js");return{setupBlueprints:n}},__vite__mapDeps([0,1,2,3,4]),import.meta.url);e({state:t,ktScene:r,showModal:w,modal:V,triggerDownload:ne,authorized:k})}function ne(e,n){const a=document.createElement("a");a.href=typeof e=="string"?e:URL.createObjectURL(e),a.download=n,document.body.appendChild(a),a.click(),a.remove(),typeof e!="string"&&setTimeout(()=>URL.revokeObjectURL(a.href),1e3)}y();const ae=new URLSearchParams(location.search).has("play");L(ae?0:1),ae&&v(!0)}function Le(){var h;const o=document.documentElement.dataset.mobileDevice;if(o==="true")return!0;if(o==="false")return!1;const m=window.navigator||{},p=m.userAgent||"";if(((h=m.userAgentData)==null?void 0:h.mobile)===!0||!/WindowsWechat|MacWechat/i.test(p)&&/iPhone|iPod|Android|Windows Phone|IEMobile|BlackBerry|BB10|Opera Mini|webOS|HarmonyOS|OpenHarmony|ArkWeb|\bMobile\b/i.test(p)||/Macintosh/i.test(p)&&(m.maxTouchPoints||0)>1)return!0;if(typeof window.matchMedia=="function"){const c=window.matchMedia("(pointer: coarse)").matches,k=window.matchMedia("(hover: none)").matches,l=!window.matchMedia("(any-pointer: fine)").matches;if(c&&(k||l)){const x=/Windows NT/i.test(p),b=Math.min(window.innerWidth||screen.width||9999,window.innerHeight||screen.height||9999);if(!x||b<=768)return!0}}return!1}window.addEventListener("pageshow",o=>{o.persisted&&location.reload()});const ce=Le();document.documentElement.dataset.mobileDevice=ce?"true":"false";const E=document.getElementById("mobile-notice")||document.querySelector(".mobile-notice");var ie;ce?(E==null||E.removeAttribute("hidden"),(ie=document.getElementById("app"))==null||ie.remove()):(E==null||E.setAttribute("hidden",""),we().catch(o=>{console.error(o),alert(o.message||"工作室加载失败，请检查浏览器 WebGL 支持"),location.replace("/")}));
