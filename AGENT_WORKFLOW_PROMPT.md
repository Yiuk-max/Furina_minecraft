# Minecraft 皮肤 → KT板 3D 复刻与工程制图 · AI 标准化交付指南

通过本标准化流程，你可以**复制下方提示词发给任意 AI Agent（附带任意新的 Minecraft 皮肤图片）**，Agent 处理后交付一个 `.ktpack.json`（或清洗后的 `.png`），你只需在网页「KT板 3D 复刻工作室」中**一键上传 / 拖入页面**，即可立即生成：
1. **全新 6 阶段 3D 演示动画**（含阶段 5 **空中悬停 360° 旋转正面 + 背面浮雕贴片演示**）
2. **全套 1:1 纯净可打印工程图**（图案表面零覆盖线，蓝/红刻度与说明全在白色裁剪留白区）
3. **自动匹配 Alex (3px 纤细臂) / Steve (4px 标准臂)** 与 **内侧接触面零干涉防撞优化**

---

## 一、三步全流程

1. **复制提示词给 Agent**：复制下方「标准 Agent 提示词」，连同你想做的 Minecraft 皮肤图片一起发给 AI Agent。
2. **获取标准交付包**：Agent 自动完成皮肤 64×64 归一化、UV 外水印清理、Alex/Steve 骨架判定、眼部保护区标定，并交付 `<角色名>.ktpack.json`（若在本地工作区运行 `scripts/kt_pipeline.py`，还会同步生成全套 SVG/PNG 工程图与说明书）。
3. **拖入网页秒出 3D 动画与工程图**：打开 `http://127.0.0.1:5173/`，直接把 `.ktpack.json`（或原图 `.png`）拖进页面或点击右上角 `🤖 AI 换肤 / 导入包`，即可即时切换新角色并导出纯净版工程图。

---

## 二、标准 Agent 提示词（整段复制使用）

```text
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
   - 推荐物理比例 scalePxCm（默认 1.5，对应 48cm 成品高与 120×90cm 标准 KT板）和 boardThickMm（默认 5）。
4. **交付方式（二选一）**
   - **本地脚本一键生成（推荐）**：
     运行 `python scripts/kt_pipeline.py "<皮肤路径>" --name "<角色名>" --plaque "<铭牌>" --model auto --scale 1.5 --thickness 5`
     脚本将自动输出：
     ① `blueprints/<slug>/<slug>.ktpack.json`（拖入网页秒变新 3D 空中演示动画 + 工程图）
     ② 全套 1:1 纯净可打印工程图（图案零覆盖线，标注全在白色裁剪区）与说明书。
   - **纯 AI 环境直接输出单文件 JSON**：
     将清洗后的 64×64 PNG 转为 Base64 Data URL，严格按如下 JSON 结构保存为 `<角色名>.ktpack.json` 并提供下载：
```json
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
```

请现在开始分析我附上的皮肤图片，并直接交付可用的 .ktpack.json 文件！
```

---

## 三、本地 CLI 一键命令参考

```powershell
# 示例 1：默认自动检测 Alex / Steve，生成 .ktpack.json + 全套纯净可打印工程图
python scripts/kt_pipeline.py "E:\MC\48af8b9d69395463.png" --name "MOON" --plaque "MOON · KT 3D EDITION"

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
| `projectName` | string | 否 | 项目 / 角色名称（显示在网页顶部徽章与工程图标题） |
| `plaqueText` | string | 否 | 3D 展示底座前置铭牌文字（建议英文/数字，≤22 字符） |
| `modelType` | `"alex"` \| `"steve"` | 否 | 骨架类型，留空或省略时网页会自动检测 |
| `scalePxCm` | number | 否 | 物理比例（`1.0` / `1.5` / `2.0` cm/px，默认 `1.5`） |
| `boardThickMm` | number | 否 | KT 板厚度（`3` 或 `5` mm，默认 `5`） |
| `minReliefPixels` | number | 否 | 最小浮雕面积阈值（默认 `10` px，过滤小碎块） |
| `eyeProtectRect` | `{x0,y0,x1,y1}` | 否 | 头部正面眼睛保护区（防止刘海实心化遮眼，默认 `1,4,6,7`） |
| `craftNotes` | string | 否 | 工艺摘要说明，导入后在弹窗与右侧面板展示 |
| `skinDataUrl` | string | 是 | 清洗后的 64×64 RGBA PNG 的 `data:image/png;base64,...` 字符串 |
