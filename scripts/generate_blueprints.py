"""
Generate real-world print-ready KT-board engineering blueprints (SVG + PNG + Assembly Guide)
for the 64x64 Alex/Slim Minecraft skin (E:/MC/48af8b9d69395463.png).

Default physical spec:
  - Scale: 1 MC pixel = 1.5 cm (finished character height = 48.0 cm)
  - KT board thickness: 5 mm (0.5 cm)
  - Sheet 1 (Main Structural Boxes): 120 x 90 cm
  - Sheet 2 (Outer Layer 3D Relief Pieces): 90 x 60 cm
  - Also generates an All-in-One Flattened version (120 x 90 cm) for single-layer builds.
"""

import base64
import io
import json
import os
from collections import deque
from PIL import Image, ImageDraw, ImageFont

SKIN_PATH = "E:/MC/48af8b9d69395463.png"
OUT_DIR = "E:/MC/blueprints"

PX_CM = 1.5          # 1 Minecraft pixel = 1.5 cm (48 cm tall figure)
BOARD_THICK_MM = 5.0 # 5 mm KT board
TAB_CM = 1.2         # Glue tab depth (1.2 cm)
PX_RENDER = 24       # Pixels per MC pixel in high-res PNG output

# Alex (Slim 3px arm) 64x64 UV layout definition
# Each part: id, cn_name, dims (W, H, D in px), inner (u, v), outer (u, v), assembly_pos_px (x, y, z)
PARTS = [
    {
        "id": "HEAD",
        "name": "头部 Head",
        "w": 8, "h": 8, "d": 8,
        "inner": (0, 0),
        "outer": (32, 0),
        "color": "#38bdf8",
    },
    {
        "id": "BODY",
        "name": "躯干 Body",
        "w": 8, "h": 12, "d": 4,
        "inner": (16, 16),
        "outer": (16, 32),
        "color": "#818cf8",
    },
    {
        "id": "R_ARM",
        "name": "右臂 Right Arm (3px纤细)",
        "w": 3, "h": 12, "d": 4,
        "inner": (40, 16),
        "outer": (40, 32),
        "color": "#34d399",
    },
    {
        "id": "L_ARM",
        "name": "左臂 Left Arm (3px纤细)",
        "w": 3, "h": 12, "d": 4,
        "inner": (32, 48),
        "outer": (48, 48),
        "color": "#34d399",
    },
    {
        "id": "R_LEG",
        "name": "右腿 Right Leg",
        "w": 4, "h": 12, "d": 4,
        "inner": (0, 16),
        "outer": (0, 32),
        "color": "#f472b6",
    },
    {
        "id": "L_LEG",
        "name": "左腿 Left Leg",
        "w": 4, "h": 12, "d": 4,
        "inner": (16, 48),
        "outer": (0, 48),
        "color": "#f472b6",
    },
]


def get_face_rects(u, v, w, h, d):
    """Return dict of face rectangles (x, y, fw, fh, flip_y) in 64x64 texture."""
    return {
        "Right":  (u,             v + d, d, h, False),
        "Front":  (u + d,         v + d, w, h, False),
        "Left":   (u + d + w,     v + d, d, h, False),
        "Back":   (u + d + w + d, v + d, w, h, False),
        "Top":    (u + d,         v,     w, d, False),
        "Bottom": (u + d + w,     v,     w, d, True),   # MC bottom UV is vertically flipped in unfolded net
    }


def crop_face(skin_img, rect):
    x, y, fw, fh, flip_y = rect
    crop = skin_img.crop((x, y, x + fw, y + fh))
    if flip_y:
        crop = crop.transpose(Image.FLIP_TOP_BOTTOM)
    return crop


def build_net_image(skin_img, part, merge_outer=False):
    """
    Build unfolded 2D net image (in MC pixels) for a part.
    Layout in net pixel coords:
      Total width = D + W + D + W
      Total height = D + H + D
      Front at (D, D)
      Right at (0, D)
      Left at (D + W, D)
      Back at (D + W + D, D)
      Top at (D, 0)
      Bottom at (D, D + H)
    """
    w, h, d = part["w"], part["h"], part["d"]
    net_w = d + w + d + w
    net_h = d + h + d
    net_img = Image.new("RGBA", (net_w, net_h), (0, 0, 0, 0))

    inner_faces = get_face_rects(*part["inner"], w, h, d)
    outer_faces = get_face_rects(*part["outer"], w, h, d)

    placements = {
        "Right":  (0,         d),
        "Front":  (d,         d),
        "Left":   (d + w,     d),
        "Back":   (d + w + d, d),
        "Top":    (d,         0),
        "Bottom": (d,         d + h),
    }

    for fname, (nx, ny) in placements.items():
        face_img = crop_face(skin_img, inner_faces[fname])
        # Fill any accidental transparent inner pixels with white base
        base = Image.new("RGBA", face_img.size, (255, 255, 255, 255))
        base = Image.alpha_composite(base, face_img)
        if merge_outer:
            o_img = crop_face(skin_img, outer_faces[fname])
            base = Image.alpha_composite(base, o_img)
        net_img.paste(base, (nx, ny))

    return net_img, placements, (net_w, net_h)


def extract_outer_islands(skin_img):
    """
    Extract connected pixel islands from all outer-layer faces across the 6 parts.
    Returns list of dicts with part id, face name, bbox in face coords, and cropped RGBA image.
    """
    islands = []
    idx = 1
    for part in PARTS:
        w, h, d = part["w"], part["h"], part["d"]
        outer_faces = get_face_rects(*part["outer"], w, h, d)
        for fname in ["Front", "Back", "Left", "Right", "Top", "Bottom"]:
            face_img = crop_face(skin_img, outer_faces[fname])
            fw, fh = face_img.size
            visited = [[False] * fw for _ in range(fh)]
            px = face_img.load()
            for y in range(fh):
                for x in range(fw):
                    if visited[y][x] or px[x, y][3] < 20:
                        continue
                    # BFS 8-connected island so delicate pixel patterns stay grouped nicely
                    q = deque([(x, y)])
                    visited[y][x] = True
                    cells = []
                    while q:
                        cx, cy = q.popleft()
                        cells.append((cx, cy))
                        for dx in (-1, 0, 1):
                            for dy in (-1, 0, 1):
                                if dx == 0 and dy == 0:
                                    continue
                                nx, ny = cx + dx, cy + dy
                                if 0 <= nx < fw and 0 <= ny < fh and not visited[ny][nx] and px[nx, ny][3] >= 20:
                                    visited[ny][nx] = True
                                    q.append((nx, ny))
                    xs = [c[0] for c in cells]
                    ys = [c[1] for c in cells]
                    x0, x1 = min(xs), max(xs)
                    y0, y1 = min(ys), max(ys)
                    iw, ih = x1 - x0 + 1, y1 - y0 + 1
                    sub = Image.new("RGBA", (iw, ih), (0, 0, 0, 0))
                    sub_px = sub.load()
                    for cx, cy in cells:
                        sub_px[cx - x0, cy - y0] = px[cx, cy]
                    islands.append({
                        "code": f"{part['id']}-{fname[0]}{idx}",
                        "part_id": part["id"],
                        "part_name": part["name"],
                        "face": fname,
                        "x0": x0, "y0": y0,
                        "w": iw, "h": ih,
                        "pixel_count": len(cells),
                        "cells": [(cx - x0, cy - y0) for cx, cy in cells],
                        "image": sub,
                    })
                    idx += 1
    return islands


def img_to_base64_png(pil_img, scale=16):
    scaled = pil_img.resize((pil_img.width * scale, pil_img.height * scale), Image.NEAREST)
    buf = io.BytesIO()
    scaled.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def tab_polygon_svg(x1, y1, x2, y2, nx, ny, tab_depth_cm, inset_cm=0.4):
    """
    Create trapezoidal glue tab SVG polygon points outward along (nx, ny) from edge (x1,y1)->(x2,y2).
    """
    dx = x2 - x1
    dy = y2 - y1
    length = (dx * dx + dy * dy) ** 0.5
    ux, uy = dx / length, dy / length
    eff_inset = min(inset_cm, length * 0.22)
    p3x = x2 - ux * eff_inset + nx * tab_depth_cm
    p3y = y2 - uy * eff_inset + ny * tab_depth_cm
    p4x = x1 + ux * eff_inset + nx * tab_depth_cm
    p4y = y1 + uy * eff_inset + ny * tab_depth_cm
    return f"{x1:.2f},{y1:.2f} {x2:.2f},{y2:.2f} {p3x:.2f},{p3y:.2f} {p4x:.2f},{p4y:.2f}"


def get_font(size_px):
    for name in ["msyh.ttc", "simhei.ttf", "arial.ttf", "DejaVuSans.ttf"]:
        try:
            return ImageFont.truetype(name, size_px)
        except Exception:
            pass
    return ImageFont.load_default()


def island_boundary_edges(cells):
    """Return list of outer perimeter line segments (x1,y1,x2,y2) in cell units for an island."""
    cell_set = set(cells)
    edges = []
    for cx, cy in cells:
        if (cx, cy - 1) not in cell_set:
            edges.append((cx, cy, cx + 1, cy))
        if (cx, cy + 1) not in cell_set:
            edges.append((cx, cy + 1, cx + 1, cy + 1))
        if (cx - 1, cy) not in cell_set:
            edges.append((cx, cy, cx, cy + 1))
        if (cx + 1, cy) not in cell_set:
            edges.append((cx + 1, cy, cx + 1, cy + 1))
    return edges


def generate_main_sheet(skin_img, merge_outer=False, filename_prefix="KT_Sheet1_Main_Boxes"):
    """
    Generate Sheet 1 (120 x 90 cm) containing all 6 unfolded box nets with
    glue tabs, V-groove fold lines, cut lines, part numbers, and scale ruler.
    """
    sheet_w_cm = 120.0
    sheet_h_cm = 90.0

    # Placement on 120x90 cm sheet (origin cm of the net rectangle itself, leaving room for glue tabs)
    # Row 1: HEAD (48x36cm), BODY (36x30cm), R_ARM (21x30cm)
    # Row 2: L_ARM (21x30cm), R_LEG (24x30cm), L_LEG (24x30cm)
    layout = {
        "HEAD":  (4.0,  8.0),
        "BODY":  (55.5, 8.0),
        "R_ARM": (95.0, 8.0),
        "L_ARM": (4.0,  51.0),
        "R_LEG": (30.5, 51.0),
        "L_LEG": (59.5, 51.0),
    }

    svg_parts = []
    svg_parts.append(f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
     width="{sheet_w_cm}cm" height="{sheet_h_cm}cm" viewBox="0 0 {sheet_w_cm} {sheet_h_cm}">
  <defs>
    <style>
      .title {{ font-family: "Microsoft YaHei", "Segoe UI", sans-serif; font-size: 2.1px; font-weight: 700; fill: #0f172a; }}
      .subtitle {{ font-family: "Microsoft YaHei", "Segoe UI", sans-serif; font-size: 1.25px; fill: #475569; }}
      .part-label {{ font-family: "Microsoft YaHei", "Segoe UI", sans-serif; font-size: 1.5px; font-weight: 700; fill: #0f172a; }}
      .face-label {{ font-family: "Consolas", monospace; font-size: 1.05px; font-weight: 700; fill: rgba(15,23,42,0.55); }}
      .dim-label {{ font-family: "Consolas", monospace; font-size: 1.0px; fill: #64748b; }}
      .cut-line {{ fill: none; stroke: #ef4444; stroke-width: 0.14; }}
      .fold-line {{ fill: none; stroke: #2563eb; stroke-width: 0.12; stroke-dasharray: 0.6 0.4; }}
      .tab-fill {{ fill: #f1f5f9; stroke: #ef4444; stroke-width: 0.12; }}
      .legend-text {{ font-family: "Microsoft YaHei", sans-serif; font-size: 1.15px; fill: #334155; }}
    </style>
  </defs>
  <!-- Sheet Background -->
  <rect x="0" y="0" width="{sheet_w_cm}" height="{sheet_h_cm}" fill="#ffffff" stroke="#0f172a" stroke-width="0.25"/>
  <!-- 5cm Reference Grid -->
  <g stroke="#e2e8f0" stroke-width="0.06">
''')
    for gx in range(5, int(sheet_w_cm), 5):
        svg_parts.append(f'    <line x1="{gx}" y1="0" x2="{gx}" y2="{sheet_h_cm}"/>')
    for gy in range(5, int(sheet_h_cm), 5):
        svg_parts.append(f'    <line x1="0" y1="{gy}" x2="{sheet_w_cm}" y2="{gy}"/>')
    svg_parts.append('  </g>')

    mode_title = "一体式平印版（外层已合并至主面）" if merge_outer else "主盒体展开图（内层主体 · 配合Sheet2外层立体浮雕贴片）"
    svg_parts.append(f'''
  <!-- Header -->
  <text x="3.5" y="2.8" class="title">Minecraft KT板 1:1 工程展开刀模图 — {mode_title}</text>
  <text x="3.5" y="4.5" class="subtitle">规格: Alex纤细模型(3px臂) | 比例: 1px = {PX_CM} cm (成品总高 {32*PX_CM:.1f} cm) | 板材: {BOARD_THICK_MM:.0f}mm KT板 ({sheet_w_cm:.0f}×{sheet_h_cm:.0f} cm)</text>
''')

    # PNG canvas (scale: 1 cm = 20 px => 2400 x 1800 px)
    px_per_cm = 20
    png_w = int(sheet_w_cm * px_per_cm)
    png_h = int(sheet_h_cm * px_per_cm)
    png_img = Image.new("RGBA", (png_w, png_h), (255, 255, 255, 255))
    draw = ImageDraw.Draw(png_img)

    # Grid on PNG
    for gx in range(5, int(sheet_w_cm), 5):
        draw.line([(gx * px_per_cm, 0), (gx * px_per_cm, png_h)], fill=(230, 235, 242, 255), width=1)
    for gy in range(5, int(sheet_h_cm), 5):
        draw.line([(0, gy * px_per_cm), (png_w, gy * px_per_cm)], fill=(230, 235, 242, 255), width=1)
    draw.rectangle([0, 0, png_w - 1, png_h - 1], outline=(15, 23, 42, 255), width=4)

    # PNG fonts & header
    f_title = get_font(36)
    f_sub = get_font(21)
    f_part = get_font(20)
    f_leg = get_font(21)
    draw.text((int(3.5 * px_per_cm), int(0.8 * px_per_cm)), f"Minecraft KT板 1:1 工程展开刀模图 — {mode_title}", fill=(15, 23, 42, 255), font=f_title)
    draw.text((int(3.5 * px_per_cm), int(2.9 * px_per_cm)), f"规格: Alex纤细模型(3px臂) | 比例: 1px={PX_CM}cm (成品总高 {32*PX_CM:.1f}cm) | 板材: {BOARD_THICK_MM:.0f}mm KT板 ({sheet_w_cm:.0f}×{sheet_h_cm:.0f}cm)", fill=(71, 85, 105, 255), font=f_sub)

    for part in PARTS:
        ox, oy = layout[part["id"]]
        w, h, d = part["w"], part["h"], part["d"]
        net_img, placements, (nw, nh) = build_net_image(skin_img, part, merge_outer=merge_outer)
        w_cm = w * PX_CM
        h_cm = h * PX_CM
        d_cm = d * PX_CM
        nw_cm = nw * PX_CM
        nh_cm = nh * PX_CM

        # Paste pixel texture into PNG
        scaled_net = net_img.resize((int(round(nw_cm * px_per_cm)), int(round(nh_cm * px_per_cm))), Image.NEAREST)
        png_img.paste(scaled_net, (int(round(ox * px_per_cm)), int(round(oy * px_per_cm))), scaled_net)

        b64 = img_to_base64_png(net_img, scale=20)
        lbl_text = f"[{part['id']}] {w_cm:.1f}×{h_cm:.1f}×{d_cm:.1f}cm"
        draw.text((int(ox * px_per_cm), int((oy - 2.3) * px_per_cm)), lbl_text, fill=(15, 23, 42, 255), font=f_part)
        svg_parts.append(f'  <g id="part-{part["id"]}">')
        svg_parts.append(f'    <text x="{ox:.2f}" y="{oy - 1.7:.2f}" class="part-label">[{part["id"]}] {part["name"]} ({w_cm:.1f}×{h_cm:.1f}×{d_cm:.1f}cm)</text>')

        # Glue tabs around panels so all edges close cleanly
        # Tabs on:
        # 1) Top panel: left, top, right
        # 2) Bottom panel: left, bottom, right
        # 3) Back panel: right (connects back to Right panel's outer edge!)
        tx_top = ox + d_cm
        ty_top = oy
        tx_bot = ox + d_cm
        ty_bot = oy + d_cm + h_cm
        tx_back = ox + d_cm + w_cm + d_cm
        ty_back = oy + d_cm

        tabs = [
            # Top panel left, top, right
            tab_polygon_svg(tx_top, ty_top, tx_top, ty_top + d_cm, -1, 0, TAB_CM),
            tab_polygon_svg(tx_top, ty_top, tx_top + w_cm, ty_top, 0, -1, TAB_CM),
            tab_polygon_svg(tx_top + w_cm, ty_top, tx_top + w_cm, ty_top + d_cm, 1, 0, TAB_CM),
            # Bottom panel left, bottom, right
            tab_polygon_svg(tx_bot, ty_bot, tx_bot, ty_bot + d_cm, -1, 0, TAB_CM),
            tab_polygon_svg(tx_bot, ty_bot + d_cm, tx_bot + w_cm, ty_bot + d_cm, 0, 1, TAB_CM),
            tab_polygon_svg(tx_bot + w_cm, ty_bot, tx_bot + w_cm, ty_bot + d_cm, 1, 0, TAB_CM),
            # Back panel outer right edge
            tab_polygon_svg(tx_back + w_cm, ty_back, tx_back + w_cm, ty_back + h_cm, 1, 0, TAB_CM),
        ]
        for pts in tabs:
            svg_parts.append(f'    <polygon points="{pts}" class="tab-fill"/>')
            poly_xy = [tuple(float(v) * px_per_cm for v in p.split(",")) for p in pts.split(" ")]
            draw.polygon(poly_xy, fill=(241, 245, 249, 255), outline=(239, 68, 68, 255))

        # Embedded crisp raster texture
        svg_parts.append(f'    <image x="{ox:.2f}" y="{oy:.2f}" width="{nw_cm:.2f}" height="{nh_cm:.2f}" image-rendering="pixelated" preserveAspectRatio="none" xlink:href="{b64}"/>')

        # Outer cut perimeter of the T-cross net
        x0 = ox
        x1 = ox + d_cm
        x2 = ox + d_cm + w_cm
        x3 = ox + nw_cm
        y0 = oy
        y1 = oy + d_cm
        y2 = oy + d_cm + h_cm
        y3 = oy + nh_cm

        perimeter = (
            f"M {x1:.2f},{y0:.2f} L {x2:.2f},{y0:.2f} L {x2:.2f},{y1:.2f} "
            f"L {x3:.2f},{y1:.2f} L {x3:.2f},{y2:.2f} L {x2:.2f},{y2:.2f} "
            f"L {x2:.2f},{y3:.2f} L {x1:.2f},{y3:.2f} L {x1:.2f},{y2:.2f} "
            f"L {x0:.2f},{y2:.2f} L {x0:.2f},{y1:.2f} L {x1:.2f},{y1:.2f} Z"
        )
        svg_parts.append(f'    <path d="{perimeter}" class="cut-line"/>')

        # Draw perimeter on PNG too
        peri_pts = [
            (x1, y0), (x2, y0), (x2, y1), (x3, y1), (x3, y2), (x2, y2),
            (x2, y3), (x1, y3), (x1, y2), (x0, y2), (x0, y1), (x1, y1), (x1, y0)
        ]
        draw.line([(px * px_per_cm, py * px_per_cm) for px, py in peri_pts], fill=(239, 68, 68, 255), width=3)

        # V-groove fold lines (blue dashed)
        fold_segments = [
            (x1, y1, x1, y2),                 # Right - Front
            (x2, y1, x2, y2),                 # Front - Left
            (x2 + d_cm, y1, x2 + d_cm, y2),   # Left - Back
            (x1, y1, x2, y1),                 # Front - Top
            (x1, y2, x2, y2),                 # Front - Bottom
        ]
        for fx1, fy1, fx2, fy2 in fold_segments:
            svg_parts.append(f'    <line x1="{fx1:.2f}" y1="{fy1:.2f}" x2="{fx2:.2f}" y2="{fy2:.2f}" class="fold-line"/>')
            draw.line([(fx1 * px_per_cm, fy1 * px_per_cm), (fx2 * px_per_cm, fy2 * px_per_cm)], fill=(37, 99, 235, 255), width=2)

        # Subtle face tags below/inside
        for fname, (nx, ny) in placements.items():
            cx = ox + nx * PX_CM + 0.4
            cy = oy + ny * PX_CM + 1.4
            svg_parts.append(f'    <text x="{cx:.2f}" y="{cy:.2f}" class="face-label">{fname[0]}</text>')

        svg_parts.append('  </g>')

    # Legend & Calibration Scale Bar at bottom-right (x=88..117, y=50..87)
    svg_parts.append('''
  <g transform="translate(88.5, 49.5)">
    <rect x="0" y="0" width="28.5" height="36" rx="1" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.15"/>
    <text x="1.5" y="3.0" class="part-label">KT板加工工艺图例 &amp; 校准尺</text>
    <line x1="1.5" y1="6.0" x2="8.0" y2="6.0" class="cut-line"/>
    <text x="9.2" y="6.4" class="legend-text">红色实线：全穿裁切线 (美工刀/激光切断)</text>
    <line x1="1.5" y1="9.2" x2="8.0" y2="9.2" class="fold-line"/>
    <text x="9.2" y="9.6" class="legend-text">蓝色虚线：背面开V型槽折痕 (保留正面面纸)</text>
    <rect x="1.5" y="11.5" width="6.5" height="2.2" class="tab-fill"/>
    <text x="9.2" y="13.0" class="legend-text">浅灰舌边：内折粘合舌边 (宽 1.2cm)</text>
    <text x="1.5" y="17.0" class="legend-text">折叠方向：所有面沿蓝色虚线【向背面折 90°】</text>
    <text x="1.5" y="19.5" class="legend-text">接缝技巧：背面V槽切45°斜角可包边隐形泡沫芯</text>
    <text x="1.5" y="22.0" class="legend-text">推荐胶水：低温热熔胶 / 泡沫专用UHU胶</text>
    <!-- 10cm calibration ruler -->
    <text x="1.5" y="26.8" class="part-label">10 cm 物理尺寸校准尺 (打印后实测确认)</text>
    <rect x="1.5" y="28.5" width="10.0" height="1.5" fill="none" stroke="#0f172a" stroke-width="0.12"/>
''')
    for cm_i in range(10):
        fill_c = "#0f172a" if cm_i % 2 == 0 else "#ffffff"
        svg_parts.append(f'    <rect x="{1.5 + cm_i:.1f}" y="28.5" width="1.0" height="1.5" fill="{fill_c}"/>')
    svg_parts.append('''
    <text x="1.5" y="32.0" class="dim-label">0 cm</text>
    <text x="6.0" y="32.0" class="dim-label">5 cm</text>
    <text x="10.8" y="32.0" class="dim-label">10 cm</text>
  </g>
</svg>''')

    # PNG legend box at bottom right (88.5, 49.5)
    lx, ly = int(88.5 * px_per_cm), int(49.5 * px_per_cm)
    lw, lh = int(28.5 * px_per_cm), int(36.0 * px_per_cm)
    draw.rectangle([lx, ly, lx + lw, ly + lh], fill=(248, 250, 252, 255), outline=(203, 213, 225, 255), width=2)
    draw.text((lx + 24, ly + 28), "KT板加工工艺图例 & 校准尺", fill=(15, 23, 42, 255), font=f_part)
    draw.line([(lx + 24, ly + 115), (lx + 150, ly + 115)], fill=(239, 68, 68, 255), width=4)
    draw.text((lx + 170, ly + 100), "红实线：全穿裁切线(切断)", fill=(51, 65, 85, 255), font=f_leg)
    draw.line([(lx + 24, ly + 175), (lx + 150, ly + 175)], fill=(37, 99, 235, 255), width=4)
    draw.text((lx + 170, ly + 160), "蓝虚线：背面开V槽折痕", fill=(51, 65, 85, 255), font=f_leg)
    draw.rectangle([lx + 24, ly + 225, lx + 150, ly + 265], fill=(241, 245, 249, 255), outline=(239, 68, 68, 255), width=2)
    draw.text((lx + 170, ly + 230), "灰舌边：内折粘合舌边", fill=(51, 65, 85, 255), font=f_leg)
    draw.text((lx + 24, ly + 320), "折弯：沿蓝线向背面折90°", fill=(51, 65, 85, 255), font=f_leg)
    draw.text((lx + 24, ly + 370), "技巧：背面V槽切45°隐形接缝", fill=(51, 65, 85, 255), font=f_leg)
    draw.text((lx + 24, ly + 490), "10 cm 物理尺寸校准尺", fill=(15, 23, 42, 255), font=f_part)
    for cm_i in range(10):
        rx0 = lx + 30 + cm_i * px_per_cm
        fc = (15, 23, 42, 255) if cm_i % 2 == 0 else (255, 255, 255, 255)
        draw.rectangle([rx0, ly + 550, rx0 + px_per_cm, ly + 585], fill=fc, outline=(15, 23, 42, 255), width=1)
    draw.text((lx + 30, ly + 600), "0cm          5cm          10cm", fill=(100, 116, 139, 255), font=f_leg)

    svg_path = os.path.join(OUT_DIR, f"{filename_prefix}.svg")
    png_path = os.path.join(OUT_DIR, f"{filename_prefix}.png")
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write("\n".join(svg_parts))
    png_img.save(png_path, format="PNG")
    return svg_path, png_path


def generate_outer_sheet(skin_img, islands):
    """
    Pack all outer-layer 3D relief islands onto Sheet 2 (120 x 90 cm).
    """
    sheet_w_cm = 120.0
    sheet_h_cm = 90.0

    # Simple shelf-packing algorithm in cm
    pad_cm = 2.0
    cur_x = 3.0
    cur_y = 8.0
    row_h = 0.0

    placed = []
    for isl in islands:
        w_cm = isl["w"] * PX_CM
        h_cm = isl["h"] * PX_CM
        box_w = max(w_cm + pad_cm, 6.5)
        box_h = h_cm + 3.0  # label below
        if cur_x + box_w > sheet_w_cm - 2.5:
            cur_x = 3.0
            cur_y += row_h + 1.4
            row_h = 0.0
        placed.append((isl, cur_x, cur_y, w_cm, h_cm))
        cur_x += box_w
        row_h = max(row_h, box_h)

    svg_parts = [f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
     width="{sheet_w_cm}cm" height="{sheet_h_cm}cm" viewBox="0 0 {sheet_w_cm} {sheet_h_cm}">
  <defs>
    <style>
      .title {{ font-family: "Microsoft YaHei", sans-serif; font-size: 2.0px; font-weight: 700; fill: #0f172a; }}
      .subtitle {{ font-family: "Microsoft YaHei", sans-serif; font-size: 1.15px; fill: #475569; }}
      .isl-label {{ font-family: "Consolas", monospace; font-size: 0.72px; fill: #334155; }}
      .cut-line {{ fill: none; stroke: #ef4444; stroke-width: 0.11; stroke-linecap: square; }}
    </style>
  </defs>
  <rect x="0" y="0" width="{sheet_w_cm}" height="{sheet_h_cm}" fill="#ffffff" stroke="#0f172a" stroke-width="0.22"/>
  <text x="3.0" y="2.8" class="title">Minecraft KT板 Sheet 2 — 外层立体浮雕贴片裁切图 (Outer Layer Relief Pieces)</text>
  <text x="3.0" y="4.6" class="subtitle">说明：共 {len(islands)} 块外层立体装饰件（刘海/发饰/领结/袖口/裙摆靴边），建议使用 3mm 或 5mm KT板沿外轮廓裁切后粘贴 | 比例 1px = {PX_CM} cm</text>
''']

    px_per_cm = 24
    png_img = Image.new("RGBA", (int(sheet_w_cm * px_per_cm), int(sheet_h_cm * px_per_cm)), (255, 255, 255, 255))
    draw = ImageDraw.Draw(png_img)
    draw.rectangle([0, 0, png_img.width - 1, png_img.height - 1], outline=(15, 23, 42, 255), width=4)
    f_title = get_font(42)
    f_sub = get_font(24)
    f_isl = get_font(16)
    draw.text((int(3.0 * px_per_cm), int(1.0 * px_per_cm)), "Minecraft KT板 Sheet 2 — 外层立体浮雕贴片裁切图", fill=(15, 23, 42, 255), font=f_title)
    draw.text((int(3.0 * px_per_cm), int(3.6 * px_per_cm)), f"共 {len(islands)} 块外层立体贴片 | 建议 3mm/5mm KT板沿红线裁切 | 1px = {PX_CM}cm", fill=(71, 85, 105, 255), font=f_sub)

    for isl, x_cm, y_cm, w_cm, h_cm in placed:
        b64 = img_to_base64_png(isl["image"], scale=24)
        svg_parts.append(f'  <g>')
        svg_parts.append(f'    <image x="{x_cm:.2f}" y="{y_cm:.2f}" width="{w_cm:.2f}" height="{h_cm:.2f}" image-rendering="pixelated" preserveAspectRatio="none" xlink:href="{b64}"/>')
        scaled = isl["image"].resize((int(round(w_cm * px_per_cm)), int(round(h_cm * px_per_cm))), Image.NEAREST)
        png_img.paste(scaled, (int(round(x_cm * px_per_cm)), int(round(y_cm * px_per_cm))), scaled)
        # Outer perimeter only (clean die-cut outline)
        for ex1, ey1, ex2, ey2 in island_boundary_edges(isl["cells"]):
            sx1 = x_cm + ex1 * PX_CM
            sy1 = y_cm + ey1 * PX_CM
            sx2 = x_cm + ex2 * PX_CM
            sy2 = y_cm + ey2 * PX_CM
            svg_parts.append(f'    <line x1="{sx1:.2f}" y1="{sy1:.2f}" x2="{sx2:.2f}" y2="{sy2:.2f}" class="cut-line"/>')
            draw.line([(sx1 * px_per_cm, sy1 * px_per_cm), (sx2 * px_per_cm, sy2 * px_per_cm)], fill=(239, 68, 68, 255), width=2)
        lbl = f"{isl['code']} ({isl['face'][0]}:{isl['x0']},{isl['y0']})"
        svg_parts.append(f'    <text x="{x_cm:.2f}" y="{y_cm + h_cm + 0.95:.2f}" class="isl-label">{lbl}</text>')
        draw.text((int(x_cm * px_per_cm), int((y_cm + h_cm + 0.25) * px_per_cm)), lbl, fill=(51, 65, 85, 255), font=f_isl)
        svg_parts.append('  </g>')

    svg_parts.append('</svg>')
    svg_path = os.path.join(OUT_DIR, "KT_Sheet2_Outer_Relief.svg")
    png_path = os.path.join(OUT_DIR, "KT_Sheet2_Outer_Relief.png")
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write("\n".join(svg_parts))
    png_img.save(png_path, format="PNG")
    return svg_path, png_path


def generate_html_guide(islands):
    rows = []
    for p in PARTS:
        w, h, d = p["w"] * PX_CM, p["h"] * PX_CM, p["d"] * PX_CM
        net_w = (p["d"] * 2 + p["w"] * 2) * PX_CM
        net_h = (p["d"] * 2 + p["h"]) * PX_CM
        rows.append(
            f"<tr><td><strong>{p['id']}</strong></td><td>{p['name']}</td>"
            f"<td>{p['w']}×{p['h']}×{p['d']} px</td>"
            f"<td>{w:.1f} × {h:.1f} × {d:.1f} cm</td>"
            f"<td>{net_w:.1f} × {net_h:.1f} cm</td></tr>"
        )

    isl_rows = []
    for isl in islands:
        isl_rows.append(
            f"<tr><td><code>{isl['code']}</code></td><td>{isl['part_id']}</td>"
            f"<td>{isl['face']}</td><td>({isl['x0']}, {isl['y0']})</td>"
            f"<td>{isl['w']*PX_CM:.1f} × {isl['h']*PX_CM:.1f} cm ({isl['pixel_count']} px)</td></tr>"
        )

    html = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>KT板 Minecraft 皮肤制作工程说明书</title>
<style>
  body {{ font-family: "Microsoft YaHei", system-ui, sans-serif; max-width: 1020px; margin: 32px auto; padding: 0 20px; color: #0f172a; line-height: 1.65; }}
  h1, h2 {{ border-bottom: 2px solid #e2e8f0; padding-bottom: 6px; }}
  .card {{ background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 16px 20px; margin: 16px 0; }}
  table {{ width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 14px; }}
  th, td {{ border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }}
  th {{ background: #f1f5f9; }}
  code {{ background: #e2e8f0; padding: 2px 6px; border-radius: 4px; font-size: 13px; }}
</style>
</head>
<body>
<h1>Minecraft 定制图案 KT板 立体制作工程图纸说明书</h1>
<div class="card">
  <strong>成品规格参数（默认比例 1 px = {PX_CM} cm）</strong><br>
  • 角色模型：Alex 纤细臂（3px 臂宽，64×64 双层皮肤）<br>
  • 成品总高度：<strong>{32 * PX_CM:.1f} cm</strong>（头部 {8*PX_CM:.1f}×{8*PX_CM:.1f}×{8*PX_CM:.1f} cm，身体 {8*PX_CM:.1f}×{12*PX_CM:.1f}×{4*PX_CM:.1f} cm）<br>
  • 推荐板材：1张 <strong>120×90 cm</strong>（5mm KT板，主体 6 盒展开图） + 1张 <strong>90×60 cm</strong>（3mm或5mm KT板，外层立体浮雕贴片）<br>
  • 替代方案：若希望简化制作，可直接使用 <code>KT_Sheet_Merged_AllInOne.svg</code>，仅需 1 张 120×90 cm KT板即可一体折叠成型！
</div>

<h2>一、六大主盒体尺寸明细表</h2>
<table>
  <thead><tr><th>编号</th><th>部件</th><th>像素尺寸</th><th>成品三维尺寸</th><th>展开图净尺寸</th></tr></thead>
  <tbody>{"".join(rows)}</tbody>
</table>

<h2>二、现实 KT 板加工 5 步工艺</h2>
<ol>
  <li><strong>喷绘覆膜</strong>：将 <code>KT_Sheet1_Main_Boxes.svg</code>（或 <code>.png</code>）交由广告图文店按 1:1 尺寸喷绘覆膜至 5mm KT板表面（打印后请用右下角 10cm 校准尺核对精度）。</li>
  <li><strong>大版拆分</strong>：沿 6 个部件外围留白区，用美工刀+钢尺将板材拆分成头部、躯干、左臂、右臂、左腿、右腿 6 个独立工作块。</li>
  <li><strong>轮廓裁剪与背面开V槽</strong>：沿<strong>红色实线</strong>（含灰色粘合舌边）全穿切下展开图；沿<strong>蓝色虚线</strong>在KT板<strong>背面</strong>用美工刀斜切 45° V型半穿槽（切掉泡沫芯但保留正面彩色PVC膜不断裂）。</li>
  <li><strong>折合粘接成盒</strong>：沿蓝色折痕向背面折 90°，将灰色粘合舌边内折并用热熔胶/UHU胶粘紧，依次封闭成 6 个刚性立柱体。</li>
  <li><strong>外层贴片与总装拼接</strong>：将 Sheet 2 的 {len(islands)} 块外层浮雕件贴到对应面坐标上，最后用热熔胶、魔术贴或内插纸卡榫连接颈部、肩部与髋部即可站立展示！</li>
</ol>

<h2>三、外层立体浮雕贴片清单（共 {len(islands)} 块）</h2>
<table>
  <thead><tr><th>贴片编号</th><th>所属部件</th><th>贴合面</th><th>起始像素坐标 (x,y)</th><th>贴片尺寸</th></tr></thead>
  <tbody>{"".join(isl_rows)}</tbody>
</table>
</body>
</html>"""
    guide_path = os.path.join(OUT_DIR, "KT_Assembly_Guide.html")
    with open(guide_path, "w", encoding="utf-8") as f:
        f.write(html)
    return guide_path


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    skin_img = Image.open(SKIN_PATH).convert("RGBA")
    s1_svg, s1_png = generate_main_sheet(skin_img, merge_outer=False, filename_prefix="KT_Sheet1_Main_Boxes")
    m_svg, m_png = generate_main_sheet(skin_img, merge_outer=True, filename_prefix="KT_Sheet_Merged_AllInOne")
    islands = extract_outer_islands(skin_img)
    s2_svg, s2_png = generate_outer_sheet(skin_img, islands)
    guide = generate_html_guide(islands)
    print("Generated blueprints:")
    for p in [s1_svg, s1_png, s2_svg, s2_png, m_svg, m_png, guide]:
        print(" -", p)
    print("Total outer relief islands:", len(islands))


if __name__ == "__main__":
    main()
