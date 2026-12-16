"""
Generate real-world KT-board engineering blueprints for the 64x64 Alex/Slim Minecraft skin
(E:/MC/48af8b9d69395463.png).

Engineering rules implemented:
  1. ZERO inner-contact / mating-face relief pieces:
       - HEAD: Bottom (neck contact) has no relief.
       - BODY: Left/Right (arm contacts), Top (neck), Bottom (hip) have no relief.
       - R_ARM: Left (body contact), Top, Bottom have no relief.
       - L_ARM: Right (body contact), Top, Bottom have no relief.
       - R_LEG: Left (leg-to-leg contact), Top (hip), Bottom (sole) have no relief.
       - L_LEG: Right (leg-to-leg contact), Top (hip), Bottom (sole) have no relief.
     All outer-layer pixels on contact faces are baked flat onto the base box texture so zero artwork is lost.
  2. Craft-friendly solid relief extraction (19 sturdy pieces instead of 63 tiny fragments):
       - Morphologically solidifies 1-pixel holes & diagonal corner pinches using merged inner+outer texture
         (protecting HEAD Front eyes/face window so bangs frame the face in 3D).
       - Keeps at most 1 largest 4-connected solid piece (>= 10 px) per allowed outward face.
       - All smaller excluded fragments are automatically baked flat onto the main box texture.
  3. Clean Print-Ready Blueprints (ZERO lines, grids, or labels drawn on top of any colored artwork):
       - All cut guides, V-groove fold registration ticks, part numbers, scale rulers, and assembly notes
         are placed strictly inside the white cut-off waste margins and hidden inner glue tabs.
       - Generates:
           * KT_PrintReady_Combined_SingleSheet.svg/.png  (120x128 cm single print-ready sheet: 6 boxes + 19 relief pieces)
           * KT_PrintReady_Sheet1_Main.svg/.png           (120x90 cm clean print-ready main boxes)
           * KT_PrintReady_Sheet2_Relief.svg/.png         (90x60 cm clean print-ready 19 relief pieces)
           * KT_Reference_CAD_DieCut.svg/.png             (120x90 cm CAD guide with overlay cut/fold lines for reference)
           * KT_Assembly_Guide.html                       (Complete fabrication guide & 19-piece placement table)
"""

import base64
import io
import os
from collections import deque
from PIL import Image, ImageDraw, ImageFont

SKIN_PATH = "E:/MC/48af8b9d69395463.png"
OUT_DIR = "E:/MC/blueprints"

PX_CM = 1.5          # 1 MC pixel = 1.5 cm (finished height = 48.0 cm)
BOARD_THICK_MM = 5.0 # 5 mm KT board
TAB_CM = 1.2         # Glue tab depth (folds inside box)

# Allowed outward non-contact faces per part
PARTS = [
    {
        "id": "HEAD",
        "name": "头部 Head",
        "w": 8, "h": 8, "d": 8,
        "inner": (0, 0),
        "outer": (32, 0),
        "allowed_relief_faces": ["Front", "Back", "Left", "Right", "Top"],
    },
    {
        "id": "BODY",
        "name": "躯干 Body",
        "w": 8, "h": 12, "d": 4,
        "inner": (16, 16),
        "outer": (16, 32),
        "allowed_relief_faces": ["Front", "Back"],
    },
    {
        "id": "R_ARM",
        "name": "右臂 Right Arm",
        "w": 3, "h": 12, "d": 4,
        "inner": (40, 16),
        "outer": (40, 32),
        "allowed_relief_faces": ["Front", "Back", "Right"],
    },
    {
        "id": "L_ARM",
        "name": "左臂 Left Arm",
        "w": 3, "h": 12, "d": 4,
        "inner": (32, 48),
        "outer": (48, 48),
        "allowed_relief_faces": ["Front", "Back", "Left"],
    },
    {
        "id": "R_LEG",
        "name": "右腿 Right Leg",
        "w": 4, "h": 12, "d": 4,
        "inner": (0, 16),
        "outer": (0, 32),
        "allowed_relief_faces": ["Front", "Back", "Right"],
    },
    {
        "id": "L_LEG",
        "name": "左腿 Left Leg",
        "w": 4, "h": 12, "d": 4,
        "inner": (16, 48),
        "outer": (0, 48),
        "allowed_relief_faces": ["Front", "Back", "Left"],
    },
]

FACE_CN = {
    "Front": "正面",
    "Back": "背面",
    "Left": "左侧",
    "Right": "右侧",
    "Top": "顶面",
    "Bottom": "底面",
}


def get_font(size_px):
    for name in ["msyh.ttc", "simhei.ttf", "arial.ttf", "DejaVuSans.ttf"]:
        try:
            return ImageFont.truetype(name, size_px)
        except Exception:
            pass
    return ImageFont.load_default()


def get_face_rects(u, v, w, h, d):
    return {
        "Right":  (u,             v + d, d, h, False),
        "Front":  (u + d,         v + d, w, h, False),
        "Left":   (u + d + w,     v + d, d, h, False),
        "Back":   (u + d + w + d, v + d, w, h, False),
        "Top":    (u + d,         v,     w, d, False),
        "Bottom": (u + d + w,     v,     w, d, True),
    }


def crop_face(skin_img, rect):
    x, y, fw, fh, flip_y = rect
    crop = skin_img.crop((x, y, x + fw, y + fh))
    if flip_y:
        crop = crop.transpose(Image.FLIP_TOP_BOTTOM)
    return crop


def solidify_mask(raw_mask, fw, fh, protect_fn=None):
    """
    Convert a dithered MC outer-layer alpha mask into sturdy 4-connected KT shapes:
      - Drop isolated 1px speckles (zero 8-neighbors)
      - Close enclosed 1px holes (3+ 4-neighbors) without covering protected regions (eyes)
      - Bridge diagonal corner pinches so 5mm KT board never snaps along a 0-width vertex
    """
    m = [row[:] for row in raw_mask]
    for y in range(fh):
        for x in range(fw):
            if m[y][x]:
                n8 = sum(
                    1
                    for dx in (-1, 0, 1)
                    for dy in (-1, 0, 1)
                    if (dx or dy) and 0 <= x + dx < fw and 0 <= y + dy < fh and raw_mask[y + dy][x + dx]
                )
                if n8 == 0:
                    m[y][x] = 0

    for _ in range(2):
        nxt = [row[:] for row in m]
        for y in range(fh):
            for x in range(fw):
                if m[y][x] or (protect_fn and protect_fn(x, y)):
                    continue
                n4 = (
                    int(y > 0 and m[y - 1][x])
                    + int(y < fh - 1 and m[y + 1][x])
                    + int(x > 0 and m[y][x - 1])
                    + int(x < fw - 1 and m[y][x + 1])
                )
                if n4 >= 3:
                    nxt[y][x] = 1
        m = nxt

    nxt = [row[:] for row in m]
    for y in range(fh - 1):
        for x in range(fw - 1):
            a, b, c, d = m[y][x], m[y][x + 1], m[y + 1][x], m[y + 1][x + 1]
            if a and d and not b and not c:
                if not (protect_fn and protect_fn(x + 1, y)):
                    nxt[y][x + 1] = 1
                elif not (protect_fn and protect_fn(x, y + 1)):
                    nxt[y + 1][x] = 1
            elif b and c and not a and not d:
                if not (protect_fn and protect_fn(x, y)):
                    nxt[y][x] = 1
                elif not (protect_fn and protect_fn(x + 1, y + 1)):
                    nxt[y + 1][x + 1] = 1
    return nxt


def extract_craft_relief_pieces(skin_img, min_pixels=10):
    """
    Extract sturdy, non-colliding, 4-connected relief pieces (1 largest solid piece >= min_pixels
    per allowed outward face). Returns:
      - pieces: list of relief piece dicts
      - relief_masks: dict[(part_id, face_name)] -> set of (x, y) cells covered by relief
    """
    pieces = []
    relief_masks = {}
    idx = 1

    for part in PARTS:
        w, h, d = part["w"], part["h"], part["d"]
        inner_faces = get_face_rects(*part["inner"], w, h, d)
        outer_faces = get_face_rects(*part["outer"], w, h, d)

        for fname in part["allowed_relief_faces"]:
            inner_img = crop_face(skin_img, inner_faces[fname])
            outer_img = crop_face(skin_img, outer_faces[fname])
            # Composite merged texture for solid relief print (no transparent holes inside filled bridges)
            merged = Image.new("RGBA", inner_img.size, (255, 255, 255, 255))
            merged = Image.alpha_composite(merged, inner_img)
            merged = Image.alpha_composite(merged, outer_img)

            fw, fh = outer_img.size
            opx = outer_img.load()
            mpx = merged.load()

            raw = [[1 if opx[x, y][3] >= 120 else 0 for x in range(fw)] for y in range(fh)]
            protect_fn = (lambda x, y: 1 <= x <= 6 and 4 <= y <= 7) if (part["id"] == "HEAD" and fname == "Front") else None
            sol = solidify_mask(raw, fw, fh, protect_fn=protect_fn)

            # Find 4-connected components
            vis = [[False] * fw for _ in range(fh)]
            comps = []
            for y in range(fh):
                for x in range(fw):
                    if vis[y][x] or not sol[y][x]:
                        continue
                    q = deque([(x, y)])
                    vis[y][x] = True
                    cells = []
                    while q:
                        cx, cy = q.popleft()
                        cells.append((cx, cy))
                        for dx, dy in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
                            nx, ny = cx + dx, cy + dy
                            if 0 <= nx < fw and 0 <= ny < fh and not vis[ny][nx] and sol[ny][nx]:
                                vis[ny][nx] = True
                                q.append((nx, ny))
                    if len(cells) >= min_pixels:
                        comps.append(cells)

            if not comps:
                continue

            # Keep ONLY the single largest solid piece per outward face to dramatically cut part count & difficulty
            comps.sort(key=len, reverse=True)
            best_cells = comps[0]
            relief_masks[(part["id"], fname)] = set(best_cells)

            xs = [c[0] for c in best_cells]
            ys = [c[1] for c in best_cells]
            x0, x1 = min(xs), max(xs)
            y0, y1 = min(ys), max(ys)
            iw, ih = x1 - x0 + 1, y1 - y0 + 1

            sub = Image.new("RGBA", (iw, ih), (0, 0, 0, 0))
            sub_px = sub.load()
            for cx, cy in best_cells:
                sub_px[cx - x0, cy - y0] = mpx[cx, cy]

            pieces.append({
                "num": idx,
                "code": f"R{idx:02d}",
                "part_id": part["id"],
                "part_name": part["name"],
                "face": fname,
                "face_cn": FACE_CN[fname],
                "x0": x0, "y0": y0,
                "w": iw, "h": ih,
                "pixel_count": len(best_cells),
                "cells": [(cx - x0, cy - y0) for cx, cy in best_cells],
                "image": sub,
            })
            idx += 1

    return pieces, relief_masks


def build_net_image(skin_img, part, relief_masks):
    """
    Build unfolded 2D net image for a part.
    CRITICAL: For EVERY face (contact faces AND faces with discarded tiny fragments),
    any outer-layer pixel NOT covered by a kept 3D relief piece is baked flat onto the base print!
    Even under relief pieces, baking merged outer pixels ensures no awkward color gap if aligned ±1mm.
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
        face_inner = crop_face(skin_img, inner_faces[fname])
        face_outer = crop_face(skin_img, outer_faces[fname])
        base = Image.new("RGBA", face_inner.size, (255, 255, 255, 255))
        base = Image.alpha_composite(base, face_inner)

        # Always bake outer pixels on contact faces & non-relief pixels so zero detail is lost!
        kept_set = relief_masks.get((part["id"], fname), set())
        if not kept_set:
            base = Image.alpha_composite(base, face_outer)
        else:
            # Bake all outer pixels NOT covered by relief; leave underlying inner visible under relief (so recessed eyes/skin show cleanly)
            fw, fh = face_outer.size
            filtered_outer = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
            opx = face_outer.load()
            fpx = filtered_outer.load()
            for y in range(fh):
                for x in range(fw):
                    if (x, y) not in kept_set:
                        fpx[x, y] = opx[x, y]
            base = Image.alpha_composite(base, filtered_outer)

        net_img.paste(base, (nx, ny))

    return net_img, placements, (net_w, net_h)


def img_to_base64_png(pil_img, scale=20):
    scaled = pil_img.resize((pil_img.width * scale, pil_img.height * scale), Image.NEAREST)
    buf = io.BytesIO()
    scaled.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def tab_polygon_pts(x1, y1, x2, y2, nx, ny, tab_depth_cm, inset_cm=0.4):
    dx = x2 - x1
    dy = y2 - y1
    length = (dx * dx + dy * dy) ** 0.5
    ux, uy = dx / length, dy / length
    eff_inset = min(inset_cm, length * 0.22)
    return [
        (x1, y1),
        (x2, y2),
        (x2 - ux * eff_inset + nx * tab_depth_cm, y2 - uy * eff_inset + ny * tab_depth_cm),
        (x1 + ux * eff_inset + nx * tab_depth_cm, y1 + uy * eff_inset + ny * tab_depth_cm),
    ]


def island_boundary_edges(cells):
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


def draw_part_net(svg_parts, draw, png_img, px_per_cm, skin_img, part, ox, oy, relief_masks, clean_print=True, f_part=None, f_small=None):
    """
    Draw one unfolded box net onto both SVG and PNG.
    When clean_print=True:
      - ZERO lines, grids, or letters are drawn ON TOP OF the colored skin artwork!
      - Glue tabs (white/light-gray, hidden inside box) receive crisp cut edges + "内折涂胶边" label.
      - Red crop ticks & blue V-groove alignment ticks are placed strictly OUTSIDE in the white waste margin
        with a 0.25 cm clean gap away from the colored pattern!
    """
    w, h, d = part["w"], part["h"], part["d"]
    net_img, placements, (nw, nh) = build_net_image(skin_img, part, relief_masks)
    w_cm = w * PX_CM
    h_cm = h * PX_CM
    d_cm = d * PX_CM
    nw_cm = nw * PX_CM
    nh_cm = nh * PX_CM

    x0 = ox
    x1 = ox + d_cm
    x2 = ox + d_cm + w_cm
    x2b = ox + d_cm + w_cm + d_cm
    x3 = ox + nw_cm
    y0 = oy
    y1 = oy + d_cm
    y2 = oy + d_cm + h_cm
    y3 = oy + nh_cm

    b64 = img_to_base64_png(net_img, scale=20)
    svg_parts.append(f'  <g id="part-{part["id"]}">')

    # Label placed strictly in the white waste area well above the top blue registration ticks
    lbl_text = f"[{part['id']}] {part['name']} ({w_cm:.1f}×{h_cm:.1f}×{d_cm:.1f}cm)"
    svg_parts.append(f'    <text x="{ox:.2f}" y="{oy - 3.1:.2f}" class="part-label">{lbl_text}</text>')
    if f_part:
        draw.text((int(ox * px_per_cm), int((oy - 4.2) * px_per_cm)), lbl_text, fill=(15, 23, 42, 255), font=f_part)

    # Glue tabs (fold strictly inside box — safe white area!)
    tx_top, ty_top = x1, y0
    tx_bot, ty_bot = x1, y2
    tx_back, ty_back = x2b, y1
    tabs = [
        tab_polygon_pts(tx_top, ty_top, tx_top, ty_top + d_cm, -1, 0, TAB_CM),
        tab_polygon_pts(tx_top, ty_top, tx_top + w_cm, ty_top, 0, -1, TAB_CM),
        tab_polygon_pts(tx_top + w_cm, ty_top, tx_top + w_cm, ty_top + d_cm, 1, 0, TAB_CM),
        tab_polygon_pts(tx_bot, ty_bot, tx_bot, ty_bot + d_cm, -1, 0, TAB_CM),
        tab_polygon_pts(tx_bot, ty_bot + d_cm, tx_bot + w_cm, ty_bot + d_cm, 0, 1, TAB_CM),
        tab_polygon_pts(tx_bot + w_cm, ty_bot, tx_bot + w_cm, ty_bot + d_cm, 1, 0, TAB_CM),
        tab_polygon_pts(tx_back + w_cm, ty_back, tx_back + w_cm, ty_back + h_cm, 1, 0, TAB_CM),
    ]
    for poly in tabs:
        pts_str = " ".join(f"{px:.2f},{py:.2f}" for px, py in poly)
        # In clean print mode, draw ONLY the 3 outer cut edges of the trapezoid (NOT the shared edge touching artwork!)
        if clean_print:
            svg_parts.append(f'    <polygon points="{pts_str}" fill="#f1f5f9" stroke="none"/>')
            # Outer 3 segments: p1->p2, p2->p3, p3->p0 (indices 1->2->3->0)
            p0, p1, p2, p3 = poly
            svg_parts.append(f'    <polyline points="{p1[0]:.2f},{p1[1]:.2f} {p2[0]:.2f},{p2[1]:.2f} {p3[0]:.2f},{p3[1]:.2f} {p0[0]:.2f},{p0[1]:.2f}" class="tab-outer"/>')
            poly_xy = [(px * px_per_cm, py * px_per_cm) for px, py in poly]
            draw.polygon(poly_xy, fill=(241, 245, 249, 255))
            draw.line([poly_xy[1], poly_xy[2], poly_xy[3], poly_xy[0]], fill=(148, 163, 184, 255), width=2)
        else:
            svg_parts.append(f'    <polygon points="{pts_str}" class="tab-fill"/>')
            poly_xy = [(px * px_per_cm, py * px_per_cm) for px, py in poly]
            draw.polygon(poly_xy, fill=(241, 245, 249, 255), outline=(239, 68, 68, 255))

    # Paste razor-sharp pixel artwork (NOTHING drawn over this in clean_print mode!)
    scaled_net = net_img.resize((int(round(nw_cm * px_per_cm)), int(round(nh_cm * px_per_cm))), Image.NEAREST)
    png_img.paste(scaled_net, (int(round(ox * px_per_cm)), int(round(oy * px_per_cm))), scaled_net)
    svg_parts.append(f'    <image x="{ox:.2f}" y="{oy:.2f}" width="{nw_cm:.2f}" height="{nh_cm:.2f}" image-rendering="pixelated" preserveAspectRatio="none" xlink:href="{b64}"/>')

    if clean_print:
        # Place external blue V-groove registration ticks STRICTLY in open white waste margins (never touching artwork or glue tabs!)
        gap = 0.35
        tick = 1.15
        ext_fold_ticks = [
            # Vertical fold x1 (Right-Front): strictly above Top tab & below Bottom tab
            (x1, y0 - TAB_CM - gap, x1, y0 - TAB_CM - gap - tick),
            (x1, y3 + TAB_CM + gap, x1, y3 + TAB_CM + gap + tick),
            # Vertical fold x2 (Front-Left): strictly above Top tab & below Bottom tab
            (x2, y0 - TAB_CM - gap, x2, y0 - TAB_CM - gap - tick),
            (x2, y3 + TAB_CM + gap, x2, y3 + TAB_CM + gap + tick),
            # Vertical fold x2b (Left-Back): strictly above Left/Back & below Left/Back
            (x2b, y1 - gap, x2b, y1 - gap - tick),
            (x2b, y2 + gap, x2b, y2 + gap + tick),
            # Horizontal fold y1 (Front-Top): strictly left of Right & right of Back tab
            (x0 - gap, y1, x0 - gap - tick, y1),
            (x3 + TAB_CM + gap, y1, x3 + TAB_CM + gap + tick, y1),
            # Horizontal fold y2 (Front-Bottom): strictly left of Right & right of Back tab
            (x0 - gap, y2, x0 - gap - tick, y2),
            (x3 + TAB_CM + gap, y2, x3 + TAB_CM + gap + tick, y2),
        ]
        for tx1, ty1, tx2, ty2 in ext_fold_ticks:
            svg_parts.append(f'    <line x1="{tx1:.2f}" y1="{ty1:.2f}" x2="{tx2:.2f}" y2="{ty2:.2f}" class="ext-fold-tick"/>')
            draw.line([(tx1 * px_per_cm, ty1 * px_per_cm), (tx2 * px_per_cm, ty2 * px_per_cm)], fill=(37, 99, 235, 255), width=2)

        # Place external red cut corner ticks STRICTLY in white waste corners (never touching artwork)
        ext_cut_ticks = [
            (x0 - gap, y1, x0 - gap - 0.7, y1),
            (x0, y1 - gap, x0, y1 - gap - 0.7),
            (x0, y2 + gap, x0, y2 + gap + 0.7),
            (x3, y1 - gap, x3, y1 - gap - 0.7),
            (x3, y2 + gap, x3, y2 + gap + 0.7),
        ]
        for cx1, cy1, cx2, cy2 in ext_cut_ticks:
            svg_parts.append(f'    <line x1="{cx1:.2f}" y1="{cy1:.2f}" x2="{cx2:.2f}" y2="{cy2:.2f}" class="ext-cut-tick"/>')
            draw.line([(cx1 * px_per_cm, cy1 * px_per_cm), (cx2 * px_per_cm, cy2 * px_per_cm)], fill=(239, 68, 68, 255), width=2)

        # Put helpful face & fold description strictly in the big white blank waste block to the upper-right of Top panel!
        note_x = x2 + TAB_CM + 0.7
        note_y = y0 + 1.4
        note_lines = [
            "折痕对位：连蓝刻度背面开V槽",
            "面序(左→右): 右-正-左-背",
            "上盖=顶面  下盖=底面",
        ]
        for li, ntext in enumerate(note_lines):
            if note_x + 11.0 <= x3 + 2.0 and d_cm >= 5.5:
                svg_parts.append(f'    <text x="{note_x:.2f}" y="{note_y + li * 1.45:.2f}" class="waste-note">{ntext}</text>')
                if f_small:
                    draw.text((int(note_x * px_per_cm), int((note_y + li * 1.45 - 0.9) * px_per_cm)), ntext, fill=(100, 116, 139, 255), font=f_small)
    else:
        # CAD Reference Mode: draw red cut perimeter and blue dashed fold lines directly for visual reference / laser path
        perimeter = (
            f"M {x1:.2f},{y0:.2f} L {x2:.2f},{y0:.2f} L {x2:.2f},{y1:.2f} "
            f"L {x3:.2f},{y1:.2f} L {x3:.2f},{y2:.2f} L {x2:.2f},{y2:.2f} "
            f"L {x2:.2f},{y3:.2f} L {x1:.2f},{y3:.2f} L {x1:.2f},{y2:.2f} "
            f"L {x0:.2f},{y2:.2f} L {x0:.2f},{y1:.2f} L {x1:.2f},{y1:.2f} Z"
        )
        svg_parts.append(f'    <path d="{perimeter}" class="cut-line"/>')
        peri_pts = [
            (x1, y0), (x2, y0), (x2, y1), (x3, y1), (x3, y2), (x2, y2),
            (x2, y3), (x1, y3), (x1, y2), (x0, y2), (x0, y1), (x1, y1), (x1, y0)
        ]
        draw.line([(px * px_per_cm, py * px_per_cm) for px, py in peri_pts], fill=(239, 68, 68, 255), width=3)

        fold_segments = [
            (x1, y1, x1, y2),
            (x2, y1, x2, y2),
            (x2b, y1, x2b, y2),
            (x1, y1, x2, y1),
            (x1, y2, x2, y2),
        ]
        for fx1, fy1, fx2, fy2 in fold_segments:
            svg_parts.append(f'    <line x1="{fx1:.2f}" y1="{fy1:.2f}" x2="{fx2:.2f}" y2="{fy2:.2f}" class="fold-line"/>')
            draw.line([(fx1 * px_per_cm, fy1 * px_per_cm), (fx2 * px_per_cm, fy2 * px_per_cm)], fill=(37, 99, 235, 255), width=2)

    svg_parts.append('  </g>')


def draw_relief_pieces_block(svg_parts, draw, png_img, px_per_cm, pieces, start_x_cm, start_y_cm, max_x_cm, clean_print=True, f_small=None):
    """
    Shelf-pack all 19 simplified relief pieces cleanly in a region.
    When clean_print=True: ZERO red lines painted on top of colored artwork!
    Labels & attachment coords sit strictly in the white waste area below each piece.
    """
    pad_x = 2.6
    cur_x = start_x_cm
    cur_y = start_y_cm
    row_h = 0.0

    for isl in pieces:
        w_cm = isl["w"] * PX_CM
        h_cm = isl["h"] * PX_CM
        box_w = max(w_cm + pad_x, 9.2)
        box_h = h_cm + 3.4
        if cur_x + box_w > max_x_cm:
            cur_x = start_x_cm
            cur_y += row_h + 1.5
            row_h = 0.0

        b64 = img_to_base64_png(isl["image"], scale=20)
        svg_parts.append('  <g>')
        svg_parts.append(f'    <image x="{cur_x:.2f}" y="{cur_y:.2f}" width="{w_cm:.2f}" height="{h_cm:.2f}" image-rendering="pixelated" preserveAspectRatio="none" xlink:href="{b64}"/>')
        scaled = isl["image"].resize((int(round(w_cm * px_per_cm)), int(round(h_cm * px_per_cm))), Image.NEAREST)
        png_img.paste(scaled, (int(round(cur_x * px_per_cm)), int(round(cur_y * px_per_cm))), scaled)

        if clean_print:
            # Corner framing brackets ONLY in white margin (0.22cm outside bounding box, NEVER touching artwork!)
            g = 0.22
            bl = 0.65
            corners = [
                (cur_x - g, cur_y - g, cur_x - g + bl, cur_y - g),
                (cur_x - g, cur_y - g, cur_x - g, cur_y - g + bl),
                (cur_x + w_cm + g, cur_y - g, cur_x + w_cm + g - bl, cur_y - g),
                (cur_x + w_cm + g, cur_y - g, cur_x + w_cm + g, cur_y - g + bl),
                (cur_x - g, cur_y + h_cm + g, cur_x - g + bl, cur_y + h_cm + g),
                (cur_x - g, cur_y + h_cm + g, cur_x - g, cur_y + h_cm + g - bl),
                (cur_x + w_cm + g, cur_y + h_cm + g, cur_x + w_cm + g - bl, cur_y + h_cm + g),
                (cur_x + w_cm + g, cur_y + h_cm + g, cur_x + w_cm + g, cur_y + h_cm + g - bl),
            ]
            for lx1, ly1, lx2, ly2 in corners:
                svg_parts.append(f'    <line x1="{lx1:.2f}" y1="{ly1:.2f}" x2="{lx2:.2f}" y2="{ly2:.2f}" class="ext-cut-tick"/>')
                draw.line([(lx1 * px_per_cm, ly1 * px_per_cm), (lx2 * px_per_cm, ly2 * px_per_cm)], fill=(148, 163, 184, 255), width=2)
        else:
            for ex1, ey1, ex2, ey2 in island_boundary_edges(isl["cells"]):
                sx1 = cur_x + ex1 * PX_CM
                sy1 = cur_y + ey1 * PX_CM
                sx2 = cur_x + ex2 * PX_CM
                sy2 = cur_y + ey2 * PX_CM
                svg_parts.append(f'    <line x1="{sx1:.2f}" y1="{sy1:.2f}" x2="{sx2:.2f}" y2="{sy2:.2f}" class="cut-line"/>')
                draw.line([(sx1 * px_per_cm, sy1 * px_per_cm), (sx2 * px_per_cm, sy2 * px_per_cm)], fill=(239, 68, 68, 255), width=2)

        lbl = f"{isl['code']} {isl['part_id']}·{isl['face_cn']}({isl['x0']},{isl['y0']})"
        svg_parts.append(f'    <text x="{cur_x:.2f}" y="{cur_y + h_cm + 1.35:.2f}" class="isl-label">{lbl}</text>')
        if f_small:
            draw.text((int(cur_x * px_per_cm), int((cur_y + h_cm + 0.45) * px_per_cm)), lbl, fill=(51, 65, 85, 255), font=f_small)
        svg_parts.append('  </g>')

        cur_x += box_w
        row_h = max(row_h, box_h)

    return cur_y + row_h


def svg_header(sheet_w_cm, sheet_h_cm):
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
     width="{sheet_w_cm}cm" height="{sheet_h_cm}cm" viewBox="0 0 {sheet_w_cm} {sheet_h_cm}">
  <defs>
    <style>
      .title {{ font-family: "Microsoft YaHei", "Segoe UI", sans-serif; font-size: 2.05px; font-weight: 700; fill: #0f172a; }}
      .subtitle {{ font-family: "Microsoft YaHei", "Segoe UI", sans-serif; font-size: 1.15px; fill: #475569; }}
      .part-label {{ font-family: "Microsoft YaHei", "Segoe UI", sans-serif; font-size: 1.35px; font-weight: 700; fill: #0f172a; }}
      .isl-label {{ font-family: "Microsoft YaHei", "Consolas", monospace; font-size: 0.92px; fill: #334155; }}
      .waste-note {{ font-family: "Microsoft YaHei", sans-serif; font-size: 0.95px; fill: #64748b; }}
      .legend-text {{ font-family: "Microsoft YaHei", sans-serif; font-size: 1.05px; fill: #334155; }}
      .cut-line {{ fill: none; stroke: #ef4444; stroke-width: 0.14; }}
      .fold-line {{ fill: none; stroke: #2563eb; stroke-width: 0.12; stroke-dasharray: 0.6 0.4; }}
      .tab-fill {{ fill: #f1f5f9; stroke: #ef4444; stroke-width: 0.12; }}
      .tab-outer {{ fill: none; stroke: #94a3b8; stroke-width: 0.11; }}
      .ext-fold-tick {{ fill: none; stroke: #2563eb; stroke-width: 0.14; }}
      .ext-cut-tick {{ fill: none; stroke: #94a3b8; stroke-width: 0.10; }}
    </style>
  </defs>
  <rect x="0" y="0" width="{sheet_w_cm}" height="{sheet_h_cm}" fill="#ffffff" stroke="#0f172a" stroke-width="0.22"/>'''


def draw_legend_box(svg_parts, draw, px_per_cm, lx, ly, lw, lh, clean_print, f_part, f_leg):
    svg_parts.append(f'''
  <g transform="translate({lx:.2f}, {ly:.2f})">
    <rect x="0" y="0" width="{lw:.2f}" height="{lh:.2f}" rx="0.8" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.15"/>
    <text x="1.3" y="2.6" class="part-label">{"纯净印刷版使用说明 (图案零覆盖线)" if clean_print else "刀模参考图例 (仅供对照)"}</text>
    <text x="1.3" y="5.2" class="legend-text">• 图案内部无任何印刷线条，可直出覆膜KT板</text>
    <text x="1.3" y="7.5" class="legend-text">• 蓝色外置刻度：用钢尺连接上下/左右蓝色刻度，</text>
    <text x="1.3" y="9.5" class="legend-text">  在板材背面开45°V槽，向背面折90°成盒</text>
    <text x="1.3" y="11.8" class="legend-text">• 浅灰梯形边：保留切下并内折涂胶粘合</text>
    <text x="1.3" y="14.1" class="legend-text">• 内侧接触面(含两腿之间)已零浮雕防干涉处理</text>
    <text x="1.3" y="17.8" class="part-label">10 cm 物理尺寸校准尺 (打印后实测确认)</text>''')
    for cm_i in range(10):
        fc = "#0f172a" if cm_i % 2 == 0 else "#ffffff"
        svg_parts.append(f'    <rect x="{1.3 + cm_i:.1f}" y="19.3" width="1.0" height="1.4" fill="{fc}" stroke="#0f172a" stroke-width="0.06"/>')
    svg_parts.append('''
    <text x="1.3" y="22.5" class="waste-note">0 cm          5 cm          10 cm</text>
  </g>''')

    px_lx, px_ly = int(lx * px_per_cm), int(ly * px_per_cm)
    px_lw, px_lh = int(lw * px_per_cm), int(lh * px_per_cm)
    draw.rectangle([px_lx, px_ly, px_lx + px_lw, px_ly + px_lh], fill=(248, 250, 252, 255), outline=(203, 213, 225, 255), width=2)
    draw.text((px_lx + 24, px_ly + 24), "纯净印刷版说明 (图案零覆盖线)" if clean_print else "刀模参考图例 (仅供对照)", fill=(15, 23, 42, 255), font=f_part)
    lines = [
        "• 图案无任何额外线条，可直接交打印店输出",
        "• 蓝外置刻度：钢尺对位，背面开45°V槽折90°",
        "• 灰梯形舌边：保留裁下，内折涂热熔胶粘合",
        "• 内侧接触面(含两腿间)零装饰，拼装无干涉",
    ]
    for i, line in enumerate(lines):
        draw.text((px_lx + 24, px_ly + 76 + i * 44), line, fill=(51, 65, 85, 255), font=f_leg)
    draw.text((px_lx + 24, px_ly + 320), "10 cm 物理校准尺 (打印后用尺核对)", fill=(15, 23, 42, 255), font=f_part)
    for cm_i in range(10):
        rx0 = px_lx + 26 + cm_i * px_per_cm
        fc = (15, 23, 42, 255) if cm_i % 2 == 0 else (255, 255, 255, 255)
        draw.rectangle([rx0, px_ly + 375, rx0 + px_per_cm, px_ly + 405], fill=fc, outline=(15, 23, 42, 255), width=1)
    draw.text((px_lx + 26, px_ly + 416), "0cm          5cm          10cm", fill=(100, 116, 139, 255), font=f_leg)


def generate_main_sheet(skin_img, relief_masks, clean_print=True, filename_prefix="KT_PrintReady_Sheet1_Main"):
    sheet_w_cm = 120.0
    sheet_h_cm = 90.0
    px_per_cm = 20

    layout = {
        "HEAD":  (4.0,  10.8),
        "BODY":  (55.5, 10.8),
        "R_ARM": (95.0, 10.8),
        "L_ARM": (4.0,  54.2),
        "R_LEG": (30.5, 54.2),
        "L_LEG": (59.5, 54.2),
    }

    svg_parts = [svg_header(sheet_w_cm, sheet_h_cm)]
    png_img = Image.new("RGBA", (int(sheet_w_cm * px_per_cm), int(sheet_h_cm * px_per_cm)), (255, 255, 255, 255))
    draw = ImageDraw.Draw(png_img)
    draw.rectangle([0, 0, png_img.width - 1, png_img.height - 1], outline=(15, 23, 42, 255), width=4)

    f_title = get_font(36)
    f_sub = get_font(21)
    f_part = get_font(21)
    f_leg = get_font(19)
    f_small = get_font(16)

    tag = "纯净可打印版 (图案零覆盖线 · 标注仅在白色裁剪区)" if clean_print else "刀模参考图 (含红蓝裁切/折痕示意线)"
    title = f"Minecraft KT板 1:1 工程图 Sheet 1 — {tag}"
    sub = f"Alex纤细(3px臂) | 1px={PX_CM}cm (总高 {32*PX_CM:.1f}cm) | {BOARD_THICK_MM:.0f}mm KT板 (120×90cm) | 内侧接触面零浮雕防干涉"

    svg_parts.append(f'  <text x="3.5" y="2.8" class="title">{title}</text>')
    svg_parts.append(f'  <text x="3.5" y="4.7" class="subtitle">{sub}</text>')
    draw.text((int(3.5 * px_per_cm), int(0.8 * px_per_cm)), title, fill=(15, 23, 42, 255), font=f_title)
    draw.text((int(3.5 * px_per_cm), int(3.0 * px_per_cm)), sub, fill=(71, 85, 105, 255), font=f_sub)

    for part in PARTS:
        ox, oy = layout[part["id"]]
        draw_part_net(svg_parts, draw, png_img, px_per_cm, skin_img, part, ox, oy, relief_masks, clean_print=clean_print, f_part=f_part, f_small=f_small)

    draw_legend_box(svg_parts, draw, px_per_cm, 88.5, 52.0, 29.0, 27.0, clean_print, f_part, f_leg)
    svg_parts.append('</svg>')

    svg_path = os.path.join(OUT_DIR, f"{filename_prefix}.svg")
    png_path = os.path.join(OUT_DIR, f"{filename_prefix}.png")
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write("\n".join(svg_parts))
    png_img.save(png_path, format="PNG")
    return svg_path, png_path


def generate_relief_sheet(pieces, clean_print=True, filename_prefix="KT_PrintReady_Sheet2_Relief"):
    sheet_w_cm = 90.0
    sheet_h_cm = 74.0
    px_per_cm = 24

    svg_parts = [svg_header(sheet_w_cm, sheet_h_cm)]
    png_img = Image.new("RGBA", (int(sheet_w_cm * px_per_cm), int(sheet_h_cm * px_per_cm)), (255, 255, 255, 255))
    draw = ImageDraw.Draw(png_img)
    draw.rectangle([0, 0, png_img.width - 1, png_img.height - 1], outline=(15, 23, 42, 255), width=4)

    f_title = get_font(40)
    f_sub = get_font(22)
    f_small = get_font(18)

    title = f"Minecraft KT板 1:1 可打印版 Sheet 2 — 精简立体浮雕贴片 ({len(pieces)}块)"
    sub = f"仅外露面整体成型(无内侧接触件/无小碎块) | 图案零覆盖线 | 建议3mm或5mm KT板沿彩色边缘直裁 | 1px={PX_CM}cm"
    svg_parts.append(f'  <text x="3.0" y="2.8" class="title">{title}</text>')
    svg_parts.append(f'  <text x="3.0" y="4.8" class="subtitle">{sub}</text>')
    draw.text((int(3.0 * px_per_cm), int(0.9 * px_per_cm)), title, fill=(15, 23, 42, 255), font=f_title)
    draw.text((int(3.0 * px_per_cm), int(3.4 * px_per_cm)), sub, fill=(71, 85, 105, 255), font=f_sub)

    draw_relief_pieces_block(svg_parts, draw, png_img, px_per_cm, pieces, 3.0, 8.2, sheet_w_cm - 2.5, clean_print=clean_print, f_small=f_small)
    svg_parts.append('</svg>')

    svg_path = os.path.join(OUT_DIR, f"{filename_prefix}.svg")
    png_path = os.path.join(OUT_DIR, f"{filename_prefix}.png")
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write("\n".join(svg_parts))
    png_img.save(png_path, format="PNG")
    return svg_path, png_path


def generate_combined_printable_sheet(skin_img, pieces, relief_masks):
    """
    Generate ONE unified, print-ready engineering sheet (120 x 145 cm) containing:
      - Top section: All 6 main unfolded KT boxes (clean artwork, external registration ticks in white margin)
      - Bottom section: All 19 simplified sturdy 3D relief pieces (clean artwork, descriptions strictly in white margin)
      - Legend & 10cm physical ruler strictly in white margin
    """
    sheet_w_cm = 120.0
    sheet_h_cm = 145.0
    px_per_cm = 20

    layout = {
        "HEAD":  (4.0,  10.8),
        "BODY":  (55.5, 10.8),
        "R_ARM": (95.0, 10.8),
        "L_ARM": (4.0,  54.2),
        "R_LEG": (30.5, 54.2),
        "L_LEG": (59.5, 54.2),
    }

    svg_parts = [svg_header(sheet_w_cm, sheet_h_cm)]
    png_img = Image.new("RGBA", (int(sheet_w_cm * px_per_cm), int(sheet_h_cm * px_per_cm)), (255, 255, 255, 255))
    draw = ImageDraw.Draw(png_img)
    draw.rectangle([0, 0, png_img.width - 1, png_img.height - 1], outline=(15, 23, 42, 255), width=4)

    f_title = get_font(36)
    f_sub = get_font(21)
    f_part = get_font(21)
    f_leg = get_font(19)
    f_small = get_font(16)

    title = "Minecraft KT板 1:1 完整可打印工程图（单张合版 · 图案零覆盖线）"
    sub = f"Alex纤细(3px臂) | 1px={PX_CM}cm (成品高 {32*PX_CM:.1f}cm) | {BOARD_THICK_MM:.0f}mm KT板 (120×145cm) | 6大主盒 + {len(pieces)}块精简立体贴片"
    svg_parts.append(f'  <text x="3.5" y="2.8" class="title">{title}</text>')
    svg_parts.append(f'  <text x="3.5" y="4.7" class="subtitle">{sub}</text>')
    draw.text((int(3.5 * px_per_cm), int(0.8 * px_per_cm)), title, fill=(15, 23, 42, 255), font=f_title)
    draw.text((int(3.5 * px_per_cm), int(3.0 * px_per_cm)), sub, fill=(71, 85, 105, 255), font=f_sub)

    for part in PARTS:
        ox, oy = layout[part["id"]]
        draw_part_net(svg_parts, draw, png_img, px_per_cm, skin_img, part, ox, oy, relief_masks, clean_print=True, f_part=f_part, f_small=f_small)

    draw_legend_box(svg_parts, draw, px_per_cm, 88.5, 52.0, 29.0, 27.0, True, f_part, f_leg)

    # Divider bar in white margin separating Main Boxes from Relief Pieces
    div_y = 90.5
    svg_parts.append(f'  <line x1="3.5" y1="{div_y}" x2="116.5" y2="{div_y}" stroke="#cbd5e1" stroke-width="0.16" stroke-dasharray="1.0 0.6"/>')
    draw.line([(int(3.5 * px_per_cm), int(div_y * px_per_cm)), (int(116.5 * px_per_cm), int(div_y * px_per_cm))], fill=(203, 213, 225, 255), width=2)

    sec_title = f"▼ 外层立体浮雕贴片区（共 {len(pieces)} 块整体加厚件 · 已剔除所有内侧接触面与小碎块 · 沿彩色轮廓直裁后按下方坐标粘贴）"
    svg_parts.append(f'  <text x="3.5" y="{div_y + 2.6:.2f}" class="part-label">{sec_title}</text>')
    draw.text((int(3.5 * px_per_cm), int((div_y + 1.1) * px_per_cm)), sec_title, fill=(15, 23, 42, 255), font=f_part)

    draw_relief_pieces_block(svg_parts, draw, png_img, px_per_cm, pieces, 3.5, div_y + 4.8, 117.0, clean_print=True, f_small=f_small)
    svg_parts.append('</svg>')

    svg_path = os.path.join(OUT_DIR, "KT_PrintReady_Combined_SingleSheet.svg")
    png_path = os.path.join(OUT_DIR, "KT_PrintReady_Combined_SingleSheet.png")
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write("\n".join(svg_parts))
    png_img.save(png_path, format="PNG")
    return svg_path, png_path


def generate_html_guide(pieces):
    rows = []
    for p in PARTS:
        w, h, d = p["w"] * PX_CM, p["h"] * PX_CM, p["d"] * PX_CM
        net_w = (p["d"] * 2 + p["w"] * 2) * PX_CM
        net_h = (p["d"] * 2 + p["h"]) * PX_CM
        allowed_cn = "、".join(FACE_CN[f] for f in p["allowed_relief_faces"])
        rows.append(
            f"<tr><td><strong>{p['id']}</strong></td><td>{p['name']}</td>"
            f"<td>{w:.1f} × {h:.1f} × {d:.1f} cm</td>"
            f"<td>{net_w:.1f} × {net_h:.1f} cm</td>"
            f"<td>仅 {allowed_cn}（内侧接触面已清零）</td></tr>"
        )

    isl_rows = []
    for isl in pieces:
        isl_rows.append(
            f"<tr><td><code>{isl['code']}</code></td><td>{isl['part_id']}</td>"
            f"<td>{isl['face_cn']} ({isl['face']})</td><td>({isl['x0']}, {isl['y0']})</td>"
            f"<td>{isl['w']*PX_CM:.1f} × {isl['h']*PX_CM:.1f} cm ({isl['pixel_count']} px)</td></tr>"
        )

    html = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>KT板 Minecraft 皮肤制作工程说明书（防干涉优化版）</title>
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
<h1>Minecraft 定制图案 KT板 工程图纸说明书（可打印纯净版 + 零干涉优化）</h1>
<div class="card">
  <strong>关键工艺升级</strong><br>
  • <strong>纯净印刷文件</strong>：<code>KT_PrintReady_Combined_SingleSheet.png/.svg</code>（120×145 cm 单张合版）或分张 <code>Sheet1</code> + <code>Sheet2</code>。<strong>图案表面无任何红蓝线条或文字</strong>，所有刻度与说明均位于被裁去的白色留白区或隐藏内折舌边。<br>
  • <strong>内侧接触面零干涉</strong>：两腿之间内侧面、手臂内侧与躯干接触面、颈部/髋部/脚底接触面均<strong>不设置凸起浮雕件</strong>（原图外层纹理已自动平印至主盒表面），确保 6 大盒体严丝合缝拼装。<br>
  • <strong>大幅降低裁切难度</strong>：外层贴片从 63 块细碎像素合并精简为 <strong>{len(pieces)} 块 4-连通整体实心大件</strong>（每面最多 1 块，无 1px 孤立碎点、无对角断口），美工刀直裁不易断。
</div>

<h2>一、六大主盒体尺寸与贴片面分配</h2>
<table>
  <thead><tr><th>编号</th><th>部件</th><th>成品三维尺寸</th><th>展开净尺寸</th><th>立体浮雕面分配</th></tr></thead>
  <tbody>{"".join(rows)}</tbody>
</table>

<h2>二、现实 KT 板加工 5 步工艺</h2>
<ol>
  <li><strong>纯净版喷绘覆膜</strong>：直接将 <code>KT_PrintReady_Combined_SingleSheet.svg</code>（或 <code>.png</code>）交由广告图文店 1:1 喷绘覆膜至 5mm KT板（用右下角 10cm 校准尺核对精度）。</li>
  <li><strong>外置蓝色刻度定位折痕</strong>：利用白色废料区里的蓝色短刻度，用钢直尺连线标出折痕，翻转到 KT板背面沿线斜切 45° V型半穿槽（保留正面彩膜不断）。</li>
  <li><strong>沿彩色边缘与浅灰舌边裁切</strong>：沿图案外缘与梯形浅灰粘合舌边全穿切下 6 张展开图。</li>
  <li><strong>折合粘接成盒</strong>：沿 V槽向背面折 90°，浅灰舌边内折涂热熔胶/UHU胶封闭成 6 个刚性立柱体。</li>
  <li><strong>粘贴 {len(pieces)} 块整体浮雕并总装</strong>：按下方坐标表将 {len(pieces)} 块外露面浮雕贴上，最后对齐颈部、肩部、髋部与双腿内侧平面胶粘或插榫组装即可。</li>
</ol>

<h2>三、精简外层立体浮雕贴片清单（共 {len(pieces)} 块）</h2>
<table>
  <thead><tr><th>贴片编号</th><th>所属部件</th><th>贴合面</th><th>左上起点 (px)</th><th>贴片尺寸</th></tr></thead>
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
    # Remove old cluttered files if present
    for old in [
        "KT_Sheet1_Main_Boxes.svg", "KT_Sheet1_Main_Boxes.png",
        "KT_Sheet2_Outer_Relief.svg", "KT_Sheet2_Outer_Relief.png",
        "KT_Sheet_Merged_AllInOne.svg", "KT_Sheet_Merged_AllInOne.png",
    ]:
        p = os.path.join(OUT_DIR, old)
        if os.path.exists(p):
            os.remove(p)

    skin_img = Image.open(SKIN_PATH).convert("RGBA")
    pieces, relief_masks = extract_craft_relief_pieces(skin_img, min_pixels=10)

    comb_svg, comb_png = generate_combined_printable_sheet(skin_img, pieces, relief_masks)
    s1_svg, s1_png = generate_main_sheet(skin_img, relief_masks, clean_print=True, filename_prefix="KT_PrintReady_Sheet1_Main")
    s2_svg, s2_png = generate_relief_sheet(pieces, clean_print=True, filename_prefix="KT_PrintReady_Sheet2_Relief")
    cad_svg, cad_png = generate_main_sheet(skin_img, relief_masks, clean_print=False, filename_prefix="KT_Reference_CAD_DieCut")
    guide = generate_html_guide(pieces)

    print("Generated blueprints:")
    for path in [comb_svg, comb_png, s1_svg, s1_png, s2_svg, s2_png, cad_svg, cad_png, guide]:
        print(" -", path)
    print(f"Total simplified solid relief pieces: {len(pieces)}")


if __name__ == "__main__":
    main()
