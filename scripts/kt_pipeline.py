#!/usr/bin/env python3
"""
Standardized Minecraft Skin -> KT-Board 3D Engineering & .ktpack.json Pipeline.

Usage:
  python scripts/kt_pipeline.py <skin_image_path> [options]

Example:
  python scripts/kt_pipeline.py E:/MC/48af8b9d69395463.png --name "MOON" --plaque "MOON · KT 3D EDITION"

Produces:
  1. <slug>.ktpack.json                              (kt-skin-package/v1 — drag-and-drop into Web 3D Studio)
  2. cleaned_skin_64x64.png                          (Normalized 64x64 RGBA skin with out-of-UV watermarks removed)
  3. KT_PrintReady_Combined_SingleSheet.svg / .png   (1:1 clean printable single sheet — ZERO lines on artwork)
  4. KT_PrintReady_Sheet1_Main.svg / .png            (1:1 clean printable main box nets)
  5. KT_PrintReady_Sheet2_Relief.svg / .png          (1:1 clean printable simplified solid relief pieces)
  6. KT_Reference_CAD_DieCut.svg / .png              (CAD die-cut / fold reference overlay)
  7. KT_Assembly_Guide.html                          (Fabrication manual & relief placement table)
"""

import argparse
import base64
import io
import json
import math
import os
import re
import sys
from collections import deque
from PIL import Image, ImageDraw, ImageFont

KTPACK_SCHEMA = "kt-skin-package/v1"

FACE_CN = {
    "Front": "正面",
    "Back": "背面",
    "Left": "左侧",
    "Right": "右侧",
    "Top": "顶面",
    "Bottom": "底面",
}


def get_parts_config(model_type="alex"):
    arm_w = 3 if model_type == "alex" else 4
    return [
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
            "name": f"右臂 Right Arm ({arm_w}px)",
            "w": arm_w, "h": 12, "d": 4,
            "inner": (40, 16),
            "outer": (40, 32),
            "allowed_relief_faces": ["Front", "Back", "Right"],
        },
        {
            "id": "L_ARM",
            "name": f"左臂 Left Arm ({arm_w}px)",
            "w": arm_w, "h": 12, "d": 4,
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


def normalize_skin_image(raw_img):
    """
    Normalize 64x64, legacy 64x32 (mirrors right arm/leg to left), or HD 128x128
    skin image into crisp 64x64 RGBA using nearest-neighbor sampling.
    """
    img = raw_img.convert("RGBA")
    w, h = img.size

    if w == 64 and h == 64:
        return img.copy()

    if w == 64 and h == 32:
        out = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        out.paste(img, (0, 0))
        # Mirror legacy right leg (0,16,16,16) -> left leg (16,48)
        out.paste(img.crop((0, 16, 16, 32)), (16, 48))
        # Mirror legacy right arm (40,16,16,16) -> left arm (32,48)
        out.paste(img.crop((40, 16, 56, 32)), (32, 48))
        return out

    # Scale HD (128x128, 256x256, etc.) or 128x64 down with nearest-neighbor
    if w == h * 2:
        half = img.resize((64, 32), Image.NEAREST)
        return normalize_skin_image(half)

    return img.resize((64, 64), Image.NEAREST)


def detect_model_type(skin_img):
    """
    Detect 'alex' (3px slim arms) vs 'steve' (4px classic arms) by inspecting
    the 2 rightmost columns of Right Arm inner (x=54..55, y=20..31)
    and Left Arm inner (x=46..47, y=52..63).
    """
    px = skin_img.load()
    opaque = 0
    total = 0
    for y in range(20, 32):
        for x in (54, 55):
            total += 1
            if px[x, y][3] >= 20:
                opaque += 1
    for y in range(52, 64):
        for x in (46, 47):
            total += 1
            if px[x, y][3] >= 20:
                opaque += 1
    return "alex" if (opaque / max(1, total)) < 0.15 else "steve"


def clean_out_of_uv_watermarks(skin_img, model_type):
    """
    Zero out stray watermark/signature pixels outside valid Minecraft UV face boxes
    while preserving 100% of valid inner + outer skin pixels.
    Returns (cleaned_img, removed_pixel_count).
    """
    parts = get_parts_config(model_type)
    valid = [[False] * 64 for _ in range(64)]

    for part in parts:
        w, h, d = part["w"], part["h"], part["d"]
        for origin in (part["inner"], part["outer"]):
            for x, y, fw, fh, _ in get_face_rects(*origin, w, h, d).values():
                for yy in range(max(0, y), min(64, y + fh)):
                    for xx in range(max(0, x), min(64, x + fw)):
                        valid[yy][xx] = True

    cleaned = skin_img.copy()
    px = cleaned.load()
    removed = 0
    for y in range(64):
        for x in range(64):
            if not valid[y][x] and px[x, y][3] > 0:
                px[x, y] = (0, 0, 0, 0)
                removed += 1
    return cleaned, removed


def crop_face(skin_img, rect):
    x, y, fw, fh, flip_y = rect
    crop = skin_img.crop((x, y, x + fw, y + fh))
    if flip_y:
        crop = crop.transpose(Image.FLIP_TOP_BOTTOM)
    return crop


def solidify_mask(raw_mask, fw, fh, protect_fn=None):
    m = [row[:] for row in raw_mask]
    # Remove isolated 1px speckles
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

    # Close enclosed 1px holes (respecting protected eye window)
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

    # Bridge diagonal pinches so 5mm KT never snaps along 0-width vertex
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


def extract_craft_relief_pieces(skin_img, parts, min_pixels=10, eye_rect=(1, 4, 6, 7)):
    pieces = []
    relief_masks = {}
    idx = 1
    ex0, ey0, ex1, ey1 = eye_rect

    for part in parts:
        w, h, d = part["w"], part["h"], part["d"]
        inner_faces = get_face_rects(*part["inner"], w, h, d)
        outer_faces = get_face_rects(*part["outer"], w, h, d)

        for fname in part["allowed_relief_faces"]:
            inner_img = crop_face(skin_img, inner_faces[fname])
            outer_img = crop_face(skin_img, outer_faces[fname])
            merged = Image.new("RGBA", inner_img.size, (255, 255, 255, 255))
            merged = Image.alpha_composite(merged, inner_img)
            merged = Image.alpha_composite(merged, outer_img)

            fw, fh = outer_img.size
            opx = outer_img.load()
            mpx = merged.load()

            raw = [[1 if opx[x, y][3] >= 120 else 0 for x in range(fw)] for y in range(fh)]
            protect_fn = (
                (lambda x, y: ex0 <= x <= ex1 and ey0 <= y <= ey1)
                if (part["id"] == "HEAD" and fname == "Front")
                else None
            )
            sol = solidify_mask(raw, fw, fh, protect_fn=protect_fn)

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

        kept_set = relief_masks.get((part["id"], fname), set())
        if not kept_set:
            base = Image.alpha_composite(base, face_outer)
        else:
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


def img_to_base64_png(pil_img, scale=1):
    target = pil_img if scale == 1 else pil_img.resize((pil_img.width * scale, pil_img.height * scale), Image.NEAREST)
    buf = io.BytesIO()
    target.save(buf, format="PNG")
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


def compute_main_layout(parts, px_cm, tab_cm):
    """
    Compute non-overlapping row-1 and row-2 coordinates for any scale & modelType (Alex 3px or Steve 4px).
    Returns (layout_dict, legend_rect, sheet_w_cm, sheet_h_cm).
    """
    by_id = {p["id"]: p for p in parts}

    def net_dims(pid):
        p = by_id[pid]
        return (p["d"] * 2 + p["w"] * 2) * px_cm, (p["d"] * 2 + p["h"]) * px_cm

    gap_x = max(3.6, tab_cm + 2.8)
    row1_y = 10.8
    x_head = 3.2
    w_head, h_head = net_dims("HEAD")
    x_body = x_head + w_head + gap_x
    w_body, h_body = net_dims("BODY")
    x_rarm = x_body + w_body + gap_x
    w_rarm, h_rarm = net_dims("R_ARM")
    row1_right = x_rarm + w_rarm + tab_cm + 2.2
    row1_bottom = row1_y + max(h_head, h_body, h_rarm) + tab_cm + 2.2

    factor = px_cm / 1.5
    row2_y = max(54.2 * factor, math.ceil(row1_bottom + 5.8))
    x_larm = 3.2
    w_larm, h_larm = net_dims("L_ARM")
    x_rleg = x_larm + w_larm + gap_x
    w_rleg, h_rleg = net_dims("R_LEG")
    x_lleg = x_rleg + w_rleg + gap_x
    w_lleg, h_lleg = net_dims("L_LEG")

    leg_w = 29.0
    leg_h = 27.0
    leg_x = x_lleg + w_lleg + tab_cm + 3.0
    leg_y = row2_y - 2.2
    row2_right = leg_x + leg_w + 2.2
    row2_bottom = max(row2_y + max(h_larm, h_rleg, h_lleg) + tab_cm + 2.6, leg_y + leg_h + 2.4)

    sheet_w_cm = max(round(120.0 * factor), float(math.ceil(max(row1_right, row2_right))))
    sheet_h_cm = max(round(90.0 * factor), float(math.ceil(row2_bottom)))

    layout = {
        "HEAD":  (x_head, row1_y),
        "BODY":  (x_body, row1_y),
        "R_ARM": (x_rarm, row1_y),
        "L_ARM": (x_larm, row2_y),
        "R_LEG": (x_rleg, row2_y),
        "L_LEG": (x_lleg, row2_y),
    }
    return layout, (leg_x, leg_y, leg_w, leg_h), sheet_w_cm, sheet_h_cm


def svg_header(sheet_w_cm, sheet_h_cm):
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
     width="{sheet_w_cm:.1f}cm" height="{sheet_h_cm:.1f}cm" viewBox="0 0 {sheet_w_cm:.1f} {sheet_h_cm:.1f}">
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
  <rect x="0" y="0" width="{sheet_w_cm:.1f}" height="{sheet_h_cm:.1f}" fill="#ffffff" stroke="#0f172a" stroke-width="0.22"/>'''


def draw_part_net(svg_parts, draw, png_img, px_per_cm, skin_img, part, ox, oy, relief_masks, px_cm, tab_cm, clean_print=True, f_part=None, f_small=None):
    w, h, d = part["w"], part["h"], part["d"]
    net_img, _, (nw, nh) = build_net_image(skin_img, part, relief_masks)
    w_cm = w * px_cm
    h_cm = h * px_cm
    d_cm = d * px_cm
    nw_cm = nw * px_cm
    nh_cm = nh * px_cm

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

    short_cn = part["name"].split(" ")[0]
    lbl_text = (
        f"[{part['id']}] {short_cn} ({w_cm:.1f}×{h_cm:.1f}×{d_cm:.1f}cm)"
        if px_cm < 1.3
        else f"[{part['id']}] {part['name']} ({w_cm:.1f}×{h_cm:.1f}×{d_cm:.1f}cm)"
    )
    svg_parts.append(f'    <text x="{ox:.2f}" y="{oy - 3.1:.2f}" class="part-label">{lbl_text}</text>')
    if f_part:
        draw.text((int(ox * px_per_cm), int((oy - 4.2) * px_per_cm)), lbl_text, fill=(15, 23, 42, 255), font=f_part)

    tx_top, ty_top = x1, y0
    tx_bot, ty_bot = x1, y2
    tx_back, ty_back = x2b, y1
    tabs = [
        tab_polygon_pts(tx_top, ty_top, tx_top, ty_top + d_cm, -1, 0, tab_cm),
        tab_polygon_pts(tx_top, ty_top, tx_top + w_cm, ty_top, 0, -1, tab_cm),
        tab_polygon_pts(tx_top + w_cm, ty_top, tx_top + w_cm, ty_top + d_cm, 1, 0, tab_cm),
        tab_polygon_pts(tx_bot, ty_bot, tx_bot, ty_bot + d_cm, -1, 0, tab_cm),
        tab_polygon_pts(tx_bot, ty_bot + d_cm, tx_bot + w_cm, ty_bot + d_cm, 0, 1, tab_cm),
        tab_polygon_pts(tx_bot + w_cm, ty_bot, tx_bot + w_cm, ty_bot + d_cm, 1, 0, tab_cm),
        tab_polygon_pts(tx_back + w_cm, ty_back, tx_back + w_cm, ty_back + h_cm, 1, 0, tab_cm),
    ]
    for poly in tabs:
        pts_str = " ".join(f"{px:.2f},{py:.2f}" for px, py in poly)
        poly_xy = [(px * px_per_cm, py * px_per_cm) for px, py in poly]
        if clean_print:
            svg_parts.append(f'    <polygon points="{pts_str}" fill="#f1f5f9" stroke="none"/>')
            p0, p1, p2, p3 = poly
            svg_parts.append(f'    <polyline points="{p1[0]:.2f},{p1[1]:.2f} {p2[0]:.2f},{p2[1]:.2f} {p3[0]:.2f},{p3[1]:.2f} {p0[0]:.2f},{p0[1]:.2f}" class="tab-outer"/>')
            draw.polygon(poly_xy, fill=(241, 245, 249, 255))
            draw.line([poly_xy[1], poly_xy[2], poly_xy[3], poly_xy[0]], fill=(148, 163, 184, 255), width=2)
        else:
            svg_parts.append(f'    <polygon points="{pts_str}" class="tab-fill"/>')
            draw.polygon(poly_xy, fill=(241, 245, 249, 255), outline=(239, 68, 68, 255))

    scaled_net = net_img.resize((int(round(nw_cm * px_per_cm)), int(round(nh_cm * px_per_cm))), Image.NEAREST)
    png_img.paste(scaled_net, (int(round(ox * px_per_cm)), int(round(oy * px_per_cm))), scaled_net)
    svg_parts.append(f'    <image x="{ox:.2f}" y="{oy:.2f}" width="{nw_cm:.2f}" height="{nh_cm:.2f}" image-rendering="pixelated" preserveAspectRatio="none" xlink:href="{b64}"/>')

    if clean_print:
        gap = 0.35
        tick = 1.15
        ext_fold_ticks = [
            (x1, y0 - tab_cm - gap, x1, y0 - tab_cm - gap - tick),
            (x1, y3 + tab_cm + gap, x1, y3 + tab_cm + gap + tick),
            (x2, y0 - tab_cm - gap, x2, y0 - tab_cm - gap - tick),
            (x2, y3 + tab_cm + gap, x2, y3 + tab_cm + gap + tick),
            (x2b, y1 - gap, x2b, y1 - gap - tick),
            (x2b, y2 + gap, x2b, y2 + gap + tick),
            (x0 - gap, y1, x0 - gap - tick, y1),
            (x3 + tab_cm + gap, y1, x3 + tab_cm + gap + tick, y1),
            (x0 - gap, y2, x0 - gap - tick, y2),
            (x3 + tab_cm + gap, y2, x3 + tab_cm + gap + tick, y2),
        ]
        for tx1, ty1, tx2, ty2 in ext_fold_ticks:
            svg_parts.append(f'    <line x1="{tx1:.2f}" y1="{ty1:.2f}" x2="{tx2:.2f}" y2="{ty2:.2f}" class="ext-fold-tick"/>')
            draw.line([(tx1 * px_per_cm, ty1 * px_per_cm), (tx2 * px_per_cm, ty2 * px_per_cm)], fill=(37, 99, 235, 255), width=2)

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

        note_x = x2 + tab_cm + 0.7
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


def measure_relief_height(pieces, px_cm, start_x_cm, max_x_cm):
    pad_x = 2.6
    cur_x = start_x_cm
    cur_y = 0.0
    row_h = 0.0
    for isl in pieces:
        w_cm = isl["w"] * px_cm
        h_cm = isl["h"] * px_cm
        box_w = max(w_cm + pad_x, 9.2)
        box_h = h_cm + 3.4
        if cur_x + box_w > max_x_cm:
            cur_x = start_x_cm
            cur_y += row_h + 1.5
            row_h = 0.0
        cur_x += box_w
        row_h = max(row_h, box_h)
    return cur_y + row_h


def draw_relief_pieces_block(svg_parts, draw, png_img, px_per_cm, pieces, px_cm, start_x_cm, start_y_cm, max_x_cm, clean_print=True, f_small=None):
    pad_x = 2.6
    cur_x = start_x_cm
    cur_y = start_y_cm
    row_h = 0.0

    for isl in pieces:
        w_cm = isl["w"] * px_cm
        h_cm = isl["h"] * px_cm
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
                sx1 = cur_x + ex1 * px_cm
                sy1 = cur_y + ey1 * px_cm
                sx2 = cur_x + ex2 * px_cm
                sy2 = cur_y + ey2 * px_cm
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


def generate_main_sheet(out_dir, skin_img, parts, relief_masks, cfg, clean_print=True, filename_prefix="KT_PrintReady_Sheet1_Main"):
    px_cm = cfg["scalePxCm"]
    tab_cm = 1.2
    px_per_cm = 20
    layout, (lx, ly, lw, lh), sheet_w_cm, sheet_h_cm = compute_main_layout(parts, px_cm, tab_cm)

    svg_parts = [svg_header(sheet_w_cm, sheet_h_cm)]
    png_img = Image.new("RGBA", (int(round(sheet_w_cm * px_per_cm)), int(round(sheet_h_cm * px_per_cm))), (255, 255, 255, 255))
    draw = ImageDraw.Draw(png_img)
    draw.rectangle([0, 0, png_img.width - 1, png_img.height - 1], outline=(15, 23, 42, 255), width=4)

    f_title = get_font(36)
    f_sub = get_font(21)
    f_part = get_font(17 if px_cm < 1.3 else 21)
    f_leg = get_font(19)
    f_small = get_font(15 if px_cm < 1.3 else 16)

    model_label = "Alex纤细(3px臂)" if cfg["modelType"] == "alex" else "Steve标准(4px臂)"
    tag = "纯净可打印版 (图案零覆盖线 · 标注仅在白色裁剪区)" if clean_print else "刀模参考图 (含红蓝裁切/折痕示意线)"
    title = f"[{cfg['projectName']}] KT板 1:1 工程图 Sheet 1 — {tag}"
    sub = f"{model_label} | 1px={px_cm}cm (总高 {32*px_cm:.1f}cm) | {cfg['boardThickMm']:.0f}mm KT板 ({sheet_w_cm:.0f}×{sheet_h_cm:.0f}cm) | 内侧接触面零浮雕防干涉"

    svg_parts.append(f'  <text x="3.2" y="2.8" class="title">{title}</text>')
    svg_parts.append(f'  <text x="3.2" y="4.7" class="subtitle">{sub}</text>')
    draw.text((int(3.2 * px_per_cm), int(0.8 * px_per_cm)), title, fill=(15, 23, 42, 255), font=f_title)
    draw.text((int(3.2 * px_per_cm), int(3.0 * px_per_cm)), sub, fill=(71, 85, 105, 255), font=f_sub)

    for part in parts:
        ox, oy = layout[part["id"]]
        draw_part_net(svg_parts, draw, png_img, px_per_cm, skin_img, part, ox, oy, relief_masks, px_cm, tab_cm, clean_print=clean_print, f_part=f_part, f_small=f_small)

    draw_legend_box(svg_parts, draw, px_per_cm, lx, ly, lw, lh, clean_print, f_part, f_leg)
    svg_parts.append('</svg>')

    svg_path = os.path.join(out_dir, f"{filename_prefix}.svg")
    png_path = os.path.join(out_dir, f"{filename_prefix}.png")
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write("\n".join(svg_parts))
    png_img.save(png_path, format="PNG")
    return svg_path, png_path


def generate_relief_sheet(out_dir, pieces, cfg, clean_print=True, filename_prefix="KT_PrintReady_Sheet2_Relief"):
    px_cm = cfg["scalePxCm"]
    sheet_w_cm = 90.0
    needed_h = measure_relief_height(pieces, px_cm, 3.0, sheet_w_cm - 2.5)
    sheet_h_cm = max(56.0, float(math.ceil(8.2 + needed_h + 4.0)))
    px_per_cm = 24

    svg_parts = [svg_header(sheet_w_cm, sheet_h_cm)]
    png_img = Image.new("RGBA", (int(round(sheet_w_cm * px_per_cm)), int(round(sheet_h_cm * px_per_cm))), (255, 255, 255, 255))
    draw = ImageDraw.Draw(png_img)
    draw.rectangle([0, 0, png_img.width - 1, png_img.height - 1], outline=(15, 23, 42, 255), width=4)

    f_title = get_font(40)
    f_sub = get_font(22)
    f_small = get_font(18)

    title = f"[{cfg['projectName']}] KT板 1:1 可打印版 Sheet 2 — 精简立体浮雕贴片 ({len(pieces)}块)"
    sub = f"仅外露面整体成型(无内侧接触件/无小碎块) | 图案零覆盖线 | 建议3mm或5mm KT板沿彩色边缘直裁 | 1px={px_cm}cm"
    svg_parts.append(f'  <text x="3.0" y="2.8" class="title">{title}</text>')
    svg_parts.append(f'  <text x="3.0" y="4.8" class="subtitle">{sub}</text>')
    draw.text((int(3.0 * px_per_cm), int(0.9 * px_per_cm)), title, fill=(15, 23, 42, 255), font=f_title)
    draw.text((int(3.0 * px_per_cm), int(3.4 * px_per_cm)), sub, fill=(71, 85, 105, 255), font=f_sub)

    draw_relief_pieces_block(svg_parts, draw, png_img, px_per_cm, pieces, px_cm, 3.0, 8.2, sheet_w_cm - 2.5, clean_print=clean_print, f_small=f_small)
    svg_parts.append('</svg>')

    svg_path = os.path.join(out_dir, f"{filename_prefix}.svg")
    png_path = os.path.join(out_dir, f"{filename_prefix}.png")
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write("\n".join(svg_parts))
    png_img.save(png_path, format="PNG")
    return svg_path, png_path


def generate_combined_printable_sheet(out_dir, skin_img, parts, pieces, relief_masks, cfg):
    px_cm = cfg["scalePxCm"]
    tab_cm = 1.2
    px_per_cm = 20
    layout, (lx, ly, lw, lh), sheet_w_cm, main_h_cm = compute_main_layout(parts, px_cm, tab_cm)
    div_y = main_h_cm + 0.5
    relief_h = measure_relief_height(pieces, px_cm, 3.2, sheet_w_cm - 3.0)
    sheet_h_cm = max(round(145.0 * (px_cm / 1.5)), float(math.ceil(div_y + 4.8 + relief_h + 4.0)))

    svg_parts = [svg_header(sheet_w_cm, sheet_h_cm)]
    png_img = Image.new("RGBA", (int(round(sheet_w_cm * px_per_cm)), int(round(sheet_h_cm * px_per_cm))), (255, 255, 255, 255))
    draw = ImageDraw.Draw(png_img)
    draw.rectangle([0, 0, png_img.width - 1, png_img.height - 1], outline=(15, 23, 42, 255), width=4)

    f_title = get_font(36)
    f_sub = get_font(21)
    f_part = get_font(17 if px_cm < 1.3 else 21)
    f_leg = get_font(19)
    f_small = get_font(15 if px_cm < 1.3 else 16)

    model_label = "Alex纤细(3px臂)" if cfg["modelType"] == "alex" else "Steve标准(4px臂)"
    title = f"[{cfg['projectName']}] KT板 1:1 完整可打印工程图（单张合版 · 图案零覆盖线）"
    sub = f"{model_label} | 1px={px_cm}cm (成品高 {32*px_cm:.1f}cm) | {cfg['boardThickMm']:.0f}mm KT板 ({sheet_w_cm:.0f}×{sheet_h_cm:.0f}cm) | 6大主盒 + {len(pieces)}块精简立体贴片"
    svg_parts.append(f'  <text x="3.2" y="2.8" class="title">{title}</text>')
    svg_parts.append(f'  <text x="3.2" y="4.7" class="subtitle">{sub}</text>')
    draw.text((int(3.2 * px_per_cm), int(0.8 * px_per_cm)), title, fill=(15, 23, 42, 255), font=f_title)
    draw.text((int(3.2 * px_per_cm), int(3.0 * px_per_cm)), sub, fill=(71, 85, 105, 255), font=f_sub)

    for part in parts:
        ox, oy = layout[part["id"]]
        draw_part_net(svg_parts, draw, png_img, px_per_cm, skin_img, part, ox, oy, relief_masks, px_cm, tab_cm, clean_print=True, f_part=f_part, f_small=f_small)

    draw_legend_box(svg_parts, draw, px_per_cm, lx, ly, lw, lh, True, f_part, f_leg)

    svg_parts.append(f'  <line x1="3.2" y1="{div_y:.1f}" x2="{sheet_w_cm - 3.2:.1f}" y2="{div_y:.1f}" stroke="#cbd5e1" stroke-width="0.16" stroke-dasharray="1.0 0.6"/>')
    draw.line([(int(3.2 * px_per_cm), int(div_y * px_per_cm)), (int((sheet_w_cm - 3.2) * px_per_cm), int(div_y * px_per_cm))], fill=(203, 213, 225, 255), width=2)

    sec_title = f"▼ 外层立体浮雕贴片区（共 {len(pieces)} 块整体加厚件 · 已剔除所有内侧接触面与小碎块 · 沿彩色轮廓直裁后按下方坐标粘贴）"
    svg_parts.append(f'  <text x="3.2" y="{div_y + 2.6:.2f}" class="part-label">{sec_title}</text>')
    draw.text((int(3.2 * px_per_cm), int((div_y + 1.1) * px_per_cm)), sec_title, fill=(15, 23, 42, 255), font=f_part)

    draw_relief_pieces_block(svg_parts, draw, png_img, px_per_cm, pieces, px_cm, 3.2, div_y + 4.8, sheet_w_cm - 3.0, clean_print=True, f_small=f_small)
    svg_parts.append('</svg>')

    svg_path = os.path.join(out_dir, "KT_PrintReady_Combined_SingleSheet.svg")
    png_path = os.path.join(out_dir, "KT_PrintReady_Combined_SingleSheet.png")
    with open(svg_path, "w", encoding="utf-8") as f:
        f.write("\n".join(svg_parts))
    png_img.save(png_path, format="PNG")
    return svg_path, png_path


def generate_html_guide(out_dir, parts, pieces, cfg):
    px_cm = cfg["scalePxCm"]
    rows = []
    for p in parts:
        w, h, d = p["w"] * px_cm, p["h"] * px_cm, p["d"] * px_cm
        net_w = (p["d"] * 2 + p["w"] * 2) * px_cm
        net_h = (p["d"] * 2 + p["h"]) * px_cm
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
            f"<td>{isl['w']*px_cm:.1f} × {isl['h']*px_cm:.1f} cm ({isl['pixel_count']} px)</td></tr>"
        )

    model_label = "Alex 纤细 (3px 臂)" if cfg["modelType"] == "alex" else "Steve 标准 (4px 臂)"
    html = f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>{cfg['projectName']} — KT板 Minecraft 皮肤工程说明书</title>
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
<h1>[{cfg['projectName']}] Minecraft KT板 工程图纸说明书（标准化交付）</h1>
<div class="card">
  <strong>关键规格与防干涉工艺</strong><br>
  • <strong>骨架与比例</strong>：{model_label} | 1px = {px_cm} cm（成品高 {32*px_cm:.1f} cm）| {cfg['boardThickMm']:.0f} mm KT板<br>
  • <strong>纯净印刷文件</strong>：<code>KT_PrintReady_Combined_SingleSheet.png/.svg</code>（单张合版）或分张 <code>Sheet1</code> + <code>Sheet2</code>。<strong>图案表面无任何额外线段或文字</strong>，所有刻度与标注均位于白色裁剪区或内折舌边。<br>
  • <strong>内侧接触面零干涉</strong>：两腿之间内侧面、手臂内侧与躯干接触面、颈部/髋部/脚底接触面均<strong>不设置凸起浮雕件</strong>（原图外层纹理已自动平印至主盒表面）。<br>
  • <strong>3D 空中演示交付包</strong>：直接将本目录内的 <code>.ktpack.json</code> 拖入「KT板 3D 复刻工作室」网页，即可立即播放 6 阶段空中 360° 正背面贴片动画并导出工程图。
</div>

<h2>一、六大主盒体尺寸与贴片面分配</h2>
<table>
  <thead><tr><th>编号</th><th>部件</th><th>成品三维尺寸</th><th>展开净尺寸</th><th>立体浮雕面分配</th></tr></thead>
  <tbody>{"".join(rows)}</tbody>
</table>

<h2>二、现实 KT 板加工 5 步工艺</h2>
<ol>
  <li><strong>纯净版喷绘覆膜</strong>：将 <code>KT_PrintReady_Combined_SingleSheet.svg</code>（或 <code>.png</code>）交图文店 1:1 喷绘覆膜至 {cfg['boardThickMm']:.0f}mm KT板（打印后用右下角 10cm 校准尺核对）。</li>
  <li><strong>外置蓝色刻度定位折痕</strong>：利用白色废料区里的蓝色短刻度，用钢直尺连线标出折痕，翻转到背面沿线斜切 45° V型半穿槽（保留正面彩膜不断）。</li>
  <li><strong>沿彩色边缘与浅灰舌边裁切</strong>：沿图案外缘与梯形浅灰粘合舌边全穿切下 6 张展开图。</li>
  <li><strong>折合粘接成盒</strong>：沿 V槽向背面折 90°，浅灰舌边内折涂热熔胶/UHU胶封闭成 6 个刚性立柱体。</li>
  <li><strong>正背面粘贴 {len(pieces)} 块整体浮雕并总装</strong>：按下方坐标表将 {len(pieces)} 块外露面浮雕贴上，最后对齐颈部、肩部、髋部与双腿内侧平面胶粘或插榫组装即可。</li>
</ol>

<h2>三、精简外层立体浮雕贴片清单（共 {len(pieces)} 块）</h2>
<table>
  <thead><tr><th>贴片编号</th><th>所属部件</th><th>贴合面</th><th>左上起点 (px)</th><th>贴片尺寸</th></tr></thead>
  <tbody>{"".join(isl_rows)}</tbody>
</table>
</body>
</html>"""
    guide_path = os.path.join(out_dir, "KT_Assembly_Guide.html")
    with open(guide_path, "w", encoding="utf-8") as f:
        f.write(html)
    return guide_path


def make_slug(name):
    s = re.sub(r"[^A-Za-z0-9_\-\u4e00-\u9fff]+", "_", name).strip("_")
    return s or "mc_skin"


def parse_eye_rect(val):
    nums = [int(x.strip()) for x in val.split(",")]
    if len(nums) != 4:
        raise ValueError("--eye-rect must be 4 comma-separated integers: x0,y0,x1,y1")
    return tuple(nums)


def run_pipeline(args):
    if not os.path.isfile(args.skin):
        raise FileNotFoundError(f"Input skin file not found: {args.skin}")

    raw_img = Image.open(args.skin)
    norm_img = normalize_skin_image(raw_img)
    detected_model = detect_model_type(norm_img)
    model_type = detected_model if args.model == "auto" else args.model

    cleaned_img, removed_px = clean_out_of_uv_watermarks(norm_img, model_type)
    parts = get_parts_config(model_type)
    eye_rect = parse_eye_rect(args.eye_rect)

    pieces, relief_masks = extract_craft_relief_pieces(
        cleaned_img, parts, min_pixels=args.min_px, eye_rect=eye_rect
    )

    project_name = args.name or os.path.splitext(os.path.basename(args.skin))[0]
    slug = make_slug(project_name)
    plaque_text = args.plaque or f"{re.sub(r'[^A-Za-z0-9 _.-]+', '', project_name).upper()[:12] or 'MC SKIN'} · KT 3D"

    out_dir = args.out_dir or os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "blueprints", slug)
    os.makedirs(out_dir, exist_ok=True)

    # Save cleaned 64x64 skin PNG
    cleaned_png_path = os.path.join(out_dir, "cleaned_skin_64x64.png")
    cleaned_img.save(cleaned_png_path, format="PNG")

    back_count = sum(1 for p in pieces if p["face"] == "Back")
    front_other_count = len(pieces) - back_count

    craft_notes = (
        args.notes
        or f"{'Alex 3px 纤细臂' if model_type == 'alex' else 'Steve 4px 标准臂'} · "
           f"自动清理 {removed_px}px UV外杂散水印 · "
           f"精简 {len(pieces)} 块整体浮雕（正面/顶侧 {front_other_count} 块 + 背面 {back_count} 块）· 内侧接触面零浮雕防干涉"
    )

    cfg = {
        "schema": KTPACK_SCHEMA,
        "projectName": project_name,
        "plaqueText": plaque_text,
        "modelType": model_type,
        "scalePxCm": float(args.scale),
        "boardThickMm": float(args.thickness),
        "minReliefPixels": int(args.min_px),
        "eyeProtectRect": {
            "x0": eye_rect[0],
            "y0": eye_rect[1],
            "x1": eye_rect[2],
            "y1": eye_rect[3],
        },
        "craftNotes": craft_notes,
        "stats": {
            "sourceSize": list(raw_img.size),
            "detectedModel": detected_model,
            "removedOutOfUvPixels": removed_px,
            "reliefPieceCount": len(pieces),
            "frontAndSideReliefCount": front_other_count,
            "backReliefCount": back_count,
        },
        "skinDataUrl": img_to_base64_png(cleaned_img, scale=1),
    }

    pack_path = os.path.join(out_dir, f"{slug}.ktpack.json")
    with open(pack_path, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)

    if args.copy_pack_to:
        os.makedirs(os.path.dirname(os.path.abspath(args.copy_pack_to)), exist_ok=True)
        with open(args.copy_pack_to, "w", encoding="utf-8") as f:
            json.dump(cfg, f, ensure_ascii=False, indent=2)

    generated = [pack_path, cleaned_png_path]
    if not args.pack_only:
        comb_svg, comb_png = generate_combined_printable_sheet(out_dir, cleaned_img, parts, pieces, relief_masks, cfg)
        s1_svg, s1_png = generate_main_sheet(out_dir, cleaned_img, parts, relief_masks, cfg, clean_print=True, filename_prefix="KT_PrintReady_Sheet1_Main")
        s2_svg, s2_png = generate_relief_sheet(out_dir, pieces, cfg, clean_print=True, filename_prefix="KT_PrintReady_Sheet2_Relief")
        cad_svg, cad_png = generate_main_sheet(out_dir, cleaned_img, parts, relief_masks, cfg, clean_print=False, filename_prefix="KT_Reference_CAD_DieCut")
        guide_html = generate_html_guide(out_dir, parts, pieces, cfg)
        generated.extend([comb_svg, comb_png, s1_svg, s1_png, s2_svg, s2_png, cad_svg, cad_png, guide_html])

    print(f"[OK] Project: {project_name} | Model: {model_type} (detected: {detected_model}) | Removed UV-outside px: {removed_px}")
    print(f"[OK] Relief pieces: {len(pieces)} total (Front/Side/Top: {front_other_count}, Back: {back_count})")
    print(f"[OK] Web Studio Deliverable: {pack_path}")
    for p in generated:
        print("  -", p)


def main():
    parser = argparse.ArgumentParser(description="Minecraft Skin -> Standardized KT-Board Blueprint & .ktpack.json Pipeline")
    parser.add_argument("skin", help="Input Minecraft skin image path (64x64, 64x32, or 128x128 PNG/JPG/WebP)")
    parser.add_argument("--name", default="", help="Project display name (e.g. MOON)")
    parser.add_argument("--plaque", default="", help="3D display pedestal plaque text (ASCII recommended, <=22 chars)")
    parser.add_argument("--model", choices=["auto", "alex", "steve"], default="auto", help="Arm skeleton model type")
    parser.add_argument("--scale", type=float, default=1.5, help="Physical cm per MC pixel (default 1.5 -> 48cm tall)")
    parser.add_argument("--thickness", type=float, default=5.0, help="KT board thickness in mm (default 5)")
    parser.add_argument("--min-px", type=int, default=10, help="Minimum pixel area for a relief piece (default 10)")
    parser.add_argument("--eye-rect", default="1,4,6,7", help="Protected HEAD Front eye window x0,y0,x1,y1 (default 1,4,6,7)")
    parser.add_argument("--notes", default="", help="Optional custom craft notes")
    parser.add_argument("--out-dir", default="", help="Output directory (defaults to blueprints/<slug>)")
    parser.add_argument("--copy-pack-to", default="", help="Optional extra path to copy the .ktpack.json deliverable")
    parser.add_argument("--pack-only", action="store_true", help="Only generate cleaned PNG and .ktpack.json (skip SVG/PNG blueprints)")
    args = parser.parse_args()
    run_pipeline(args)


if __name__ == "__main__":
    main()
