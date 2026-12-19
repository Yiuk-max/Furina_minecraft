# Minecraft 皮肤 → KT板 3D 复刻与工程制图 · AI 标准化交付指南

通过本标准化流程，你可以**复制下方提示词发给任意 AI Agent（附带任意新的 Minecraft 皮肤图片）**，Agent 处理后交付一个 `.ktpack.json`（或清洗后的 `.png`），你只需在网页「KT板 3D 复刻工作室」中**一键上传 / 拖入页面**，即可立即生成：
1. **全新 6 阶段 3D 演示动画**（含阶段 5 **空中悬停 360° 旋转正面 + 背面浮雕贴片演示**）
2. **1:1 紧凑黑线裁切图**（黑实线裁穿；蓝虚线只在独立示意图上显示，折叠不切穿）
3. **自动匹配 Alex (3px 纤细臂) / Steve (4px 标准臂)** 与 **内侧接触面零干涉防撞优化**

---

## 一、三步全流程

1. **复制提示词给 Agent**：复制下方「标准 Agent 提示词」，连同你想做的 Minecraft 皮肤图片一起发给 AI Agent。
2. **获取标准交付包**：Agent 自动完成皮肤 64×64 归一化、UV 外水印清理、Alex/Steve 骨架判定、眼部保护区标定，并交付 `<角色名>.ktpack.json`（若在本地工作区运行 `scripts/kt_pipeline.py`，还会同步生成全套 PDF/SVG/PNG 工程图与说明书）。
3. **拖入网页秒出 3D 动画与工程图**：按 `README.md` 启动服务，登录后进入「3D 工作室」，直接把 `.ktpack.json`（或原图 `.png`）拖进页面或点击右上角 `🤖 AI 换肤 / 导入包`，即可即时切换新角色并导出黑线裁切合版。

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
3. **实体结构保形与防碎块精简（关键经验）**
   - **双层口径一致**：Minecraft 皮肤由 inner（基础层）+ outer（外层）叠加而成，**outer 层才是细节层**；任何预览与对照图都必须用 `inner + outer` 合成，严禁只看 inner。
   - **先枚举 outer 分布，再定参数**：不要盲目套用默认参数。先逐面统计 outer 像素（重点看头顶、脸侧发丝、2px 袖口、2~6px 腿饰/袜口），确认没有被误删。
   - **配饰不要太碎、要保持形状以降低拼装难度**：
     - 同一造型（如斜角相连的发丝、恶魔角、蝴蝶结、袖口、背带）应按 **8-连通** 保持为完整大件，不要拆成一堆 1~2px 零散碎块。
     - **按语义清理碎点**：若皮肤外层存在无造型意义的渐变噪点/孤立 1px 杂点，可将该部分直接压平回 inner（或清理掉），只把真正有立体造型意义的配饰保留为独立件，必要时对断裂发丝做 1px 合理搭桥，兼顾造型完整与手工可拼装性。
   - **眼部保护区（eyeProtectRect）按需开启**：先逐像素查看头部正面 (Front, 8×8) 眼睛与刘海关系。若皮肤本身就是**刘海遮眼 / 护目镜 / 不对称发型**，请设为 `null`（不要强行挖洞破坏刘海）；仅在确需露出双眼时再标定 `{"x0":1,"y0":4,"x1":6,"y1":7}`。
   - **内侧防干涉与标准双层**：两腿内侧、双臂内侧、躯干两侧与颈底不凸起（平印保留）；手臂顶底与脚底外层可保留。默认使用 `reliefDepth: "standard"`（忠实还原双层结构，不凭颜色强行多造第 3 层台阶）。
   - 根据角色风格命名 projectName（中文/英文）与底座铭牌 plaqueText（简短英文/拼音，≤20字符）。
   - 除非用户指定，scalePxCm = 1.0（成品高 32 cm）、boardThickMm = 5。指定 1.5 时成品高 48 cm；不要为塞进固定板面缩小图案。
   - 仅当明确需要三层加强叠贴时才设 reliefDepth="sculpted"，CLI 加 --relief-depth sculpted。先贴 R 件，再贴同号 A 件。
   - **交付前逐项核验**：用 `inner + outer` 合成图核对头发、袖口、腿饰、肩部顶面是否完整；若运行本地脚本（`scripts/kt_pipeline.py`），注意与网页端（8-连通全保留）口径对齐，并确保不破坏 `test_blueprints.py` 基线。
4. **黑线裁切与套排（网页、脚本均执行）**
   - 每张板从左上角 (0, 0) 统一起格，1 个皮肤像素占 1 格（10 × scalePxCm 毫米）。旋转后所有像素边界、折线、贴片内孔仍须对齐整数格，板面宽高取整格；以彩色图案定位，不改变粘舌尺寸或斜边。允许多留空格，禁止缩放或错位挤排。
   - 主盒与贴片紧凑合版，可旋转 90° 的整数倍，不镜像。用贴片填空，件间净距和板边留量至少 3 mm。按实际皮肤轮廓校验；放不下就重新排版，不裁掉零件。
   - 打印图保留原色像素图案和 0.46 mm 黑实线，默认叠浅灰细网格，每 5 格略加深，灰线只量尺寸不裁切。沿 6 个主盒及所有贴片的真实轮廓画闭合线，含内孔和 7 个粘舌/盒；白色粘舌保留，根部不是裁切线。不要添加矩形包围框、标题、编号或其他说明。
   - 单独交付同尺寸、同位置的折线示意，黑实线裁穿、蓝虚线只折不裁穿（含粘舌根部）。先裁内孔，再裁外轮廓。用独立装配表说明方向与贴合坐标。
   - 给出实际板面尺寸、每格尺寸、列数、行数、外轮廓数与内孔数。仅 MOON 标准双层在 1 cm/px、默认提取参数下的验收样例为 25 件、4 内孔，板面按整格套排计算；不要对其他皮肤硬套数量。
5. **交付方式（二选一）**
   - **本地脚本一键生成（推荐）**：
     运行 `python scripts/kt_pipeline.py "<皮肤路径>" --name "<角色名>" --plaque "<铭牌>" --model auto --scale 1.0 --thickness 5`
     脚本将自动输出：
     ① `blueprints/<slug>/<slug>.ktpack.json`（拖入网页秒变新 3D 空中演示动画 + 工程图）
     ② 优先交付 KT_PrintReady_Combined_SingleSheet.pdf（100% 原尺寸黑线打印）与 KT_Reference_CAD_DieCut.png（折线示意，勿印），另附 SVG、分版和说明书。
   - **纯 AI 环境直接输出单文件 JSON**：
     将清洗后的 64×64 PNG 转为 Base64 Data URL，严格按如下 JSON 结构保存为 `<角色名>.ktpack.json` 并提供下载：
```json
{
  "schema": "kt-skin-package/v1",
  "projectName": "角色名称",
  "plaqueText": "CHARACTER · KT 3D",
  "modelType": "alex",
  "scalePxCm": 1.0,
  "boardThickMm": 5,
  "minReliefPixels": 1,
  "reliefDepth": "standard",
  "eyeProtectRect": null,
  "craftNotes": "简要工艺说明（骨架类型、主要立体件特征与碎块合并策略）",
  "skinDataUrl": "data:image/png;base64,<64x64清洗后PNG的base64>"
}
```

请直接交付文件。若只能提供 .ktpack.json，请说明导入网页后选择「黑线裁切合版 → 1:1 PDF」，不要声称已生成未验证的图纸。
<!-- agent-prompt -->

---

## 三、本地 CLI 一键命令参考

```powershell
# 在项目根目录执行；完整制图需要 Node.js 18+、Python 3.10+、Pillow 和 PyMuPDF。
python -m pip install Pillow PyMuPDF
# 示例 1：自动检测骨架，生成 32cm 成品的导入包、黑线裁切图和折线示意
python scripts/kt_pipeline.py "E:\MC\48af8b9d69395463.png" --name "MOON_32cm" --plaque "MOON · 32CM EDITION"

# 三层版（另存，保留原双层图纸）
python scripts/kt_pipeline.py "public/skin.png" --name MOON_3L --relief-depth sculpted

# 示例 2：指定 Steve 4px 骨架与桌面迷你版 32cm 比例 (1px = 1.0cm)
python scripts/kt_pipeline.py "path\to\steve_skin.png" --name "STEVE" --model steve --scale 1.0 --thickness 3

# 示例 3：仅输出网页导入包 .ktpack.json（极速交付）
python scripts/kt_pipeline.py "path\to\any_skin.png" --name "HERO" --pack-only
```

---

## 四、`kt-skin-package/v1` 标准字段说明

| 字段 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `schema` | string | 是 | 固定为 `"kt-skin-package/v1"` |
| `projectName` | string | 否 | 项目 / 角色名称（显示在网页与装配表，不印在板面） |
| `plaqueText` | string | 否 | 3D 展示底座前置铭牌文字（建议英文/数字，≤22 字符） |
| `modelType` | `"alex"` \| `"steve"` | 否 | 骨架类型，留空或省略时网页会自动检测 |
| `scalePxCm` | number | 否 | 物理比例（网页 `1.0` / `1.5` cm/px，默认 `1.0`） |
| `boardThickMm` | number | 否 | KT 板厚度（`3`、`5` 或 `8` mm，默认 `5`） |
| `reliefDepth` | string | 否 | `standard` 标准双层（默认） / `sculpted` 三层加强叠贴 |
| `minReliefPixels` | number | 否 | 最小浮雕面积阈值（网页默认 `1` 全捕捉；可按皮肤语义设 `2`~`4` 或由 Agent 压平噪点） |
| `eyeProtectRect` | `{x0,y0,x1,y1}` \| `null` | 否 | 头部正面眼睛保护区（默认 `null` 不挖洞，避免破坏遮眼刘海；需露眼时再设为 `{1,4,6,7}`） |
| `craftNotes` | string | 否 | 工艺摘要说明，导入后在弹窗与右侧面板展示 |
| `skinDataUrl` | string | 是 | 清洗后的 64×64 RGBA PNG 的 `data:image/png;base64,...` 字符串 |
