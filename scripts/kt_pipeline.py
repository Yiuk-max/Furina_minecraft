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
  3. Compact black cut sheets and a separate fold guide in PDF / SVG / PNG
  4. KT_Assembly_Guide.html (placement table for the combined sheet)
"""

import argparse
import base64
import io
import json
from pathlib import Path
import subprocess
from html import escape
import os
import re
from collections import deque
from PIL import Image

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


def bridge_mask(mask, protect_fn=None, passes=1):
    """Bridge 1-pixel gaps between pieces of the same accessory so outer-layer
    details stay one coherent, cuttable relief piece (never adds cells inside
    the protected eye window)."""
    fh = len(mask)
    fw = len(mask[0])
    m = [row[:] for row in mask]
    for _ in range(passes):
        nxt = [row[:] for row in m]
        for y in range(fh):
            for x in range(fw):
                if m[y][x] or (protect_fn and protect_fn(x, y)):
                    continue

                def g(xx, yy):
                    return 0 <= xx < fw and 0 <= yy < fh and m[yy][xx]

                if ((g(x - 1, y) and g(x + 1, y))
                        or (g(x, y - 1) and g(x, y + 1))):
                    nxt[y][x] = 1
        m = nxt
    return m


def extract_craft_relief_pieces(skin_img, parts, min_pixels=10, eye_rect=(1, 4, 6, 7), all_components=False, bridge_passes=0):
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
            if bridge_passes:
                sol = bridge_mask(sol, protect_fn=protect_fn, passes=bridge_passes)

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
            chosen = comps if all_components else comps[:1]
            kept = relief_masks.setdefault((part["id"], fname), set())

            for best_cells in chosen:
                kept.update(best_cells)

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


def bake_bridged_outer(skin_img, parts, relief_masks):
    """Write the bridged relief cells into the outer layer with their merged
    (inner+outer) colour, so the web studio extracts the same coherent pieces.
    Visually identical; only the alpha of bridge cells changes."""
    out = skin_img.copy()
    px = out.load()
    src = skin_img.load()
    for part in parts:
        w, h, d = part["w"], part["h"], part["d"]
        inner_faces = get_face_rects(*part["inner"], w, h, d)
        outer_faces = get_face_rects(*part["outer"], w, h, d)
        for fname in part["allowed_relief_faces"]:
            kept = relief_masks.get((part["id"], fname))
            if not kept:
                continue
            ix, iy, iw, ih, iflip = inner_faces[fname]
            ox, oy, ow, oh, oflip = outer_faces[fname]
            if iflip or oflip:
                continue
            for (x, y) in kept:
                if not (0 <= x < ow and 0 <= y < oh) or px[ox + x, oy + y][3] >= 120:
                    continue
                r, g, b, a = src[ix + x, iy + y]
                if a < 255:
                    r = (r * a + 255 * (255 - a)) // 255
                    g = (g * a + 255 * (255 - a)) // 255
                    b = (b * a + 255 * (255 - a)) // 255
                px[ox + x, oy + y] = (r, g, b, 255)
    return out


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


def colored_cells(img):
    return [[x, y, '#%02x%02x%02x' % img.getpixel((x, y))[:3]]
            for y in range(img.height) for x in range(img.width) if img.getpixel((x, y))[3]]


def add_accents(pieces, parts, min_pixels, eye_rect):
    """Use the exact same second-layer support mask and accent selection as the studio."""
    faces = {p['id']: get_face_rects(*p['inner'], p['w'], p['h'], p['d']) for p in parts}
    bases = []
    for p in pieces:
        _, _, fw, fh, _ = faces[p['part_id']][p['face']]
        cells = [dict(gx=x+p['x0'], gy=y+p['y0'], r=r, g=g, b=b)
                 for x, y in p['cells'] for r, g, b, _ in [p['image'].getpixel((x, y))]]
        bases.append(dict(code=p['code'], partId=p['part_id'], face=p['face'],
                          faceW=fw, faceH=fh, cells=cells))
    payload = dict(bases=bases, minPixels=min_pixels, eye=dict(zip(('x0','y0','x1','y1'), eye_rect)))
    result = subprocess.run(['node', str(Path(__file__).with_name('render_sheets.mjs')), '--accents'],
                            input=json.dumps(payload), capture_output=True, encoding='utf-8', check=True)
    by_code = {p['code']: p for p in pieces}
    accents = []
    for a in json.loads(result.stdout):
        image = Image.new('RGBA', (a['w'], a['h']))
        for c in a['cells']:
            image.putpixel((c['x'], c['y']), (c['r'], c['g'], c['b'], 255))
        accents.append({**by_code[a['parentCode']], 'code': a['code'], 'parent': a['parentCode'],
                        'x0': a['x0'], 'y0': a['y0'], 'w': a['w'], 'h': a['h'], 'image': image,
                        'cells': [(c['x'], c['y']) for c in a['cells']], 'pixel_count': a['pixelCount']})
    return pieces + accents


def generate_sheets(out_dir, skin, parts, pieces, relief_masks, cfg):
    # Use the same geometry, rotations and vector print files as the web app.
    import pymupdf
    dest = Path(out_dir)
    dest.mkdir(parents=True, exist_ok=True)
    mains = []
    for p in parts:
        net, _, _ = build_net_image(skin, p, relief_masks)
        mains.append(dict(id=p['id'], w=p['w'], h=p['h'], d=p['d'], pixels=colored_cells(net)))
    patches = [dict(id=p['code'], pixels=colored_cells(p['image'])) for p in pieces]
    payload = dict(mains=mains, patches=patches, scale=cfg['scalePxCm'])
    result = subprocess.run(['node', str(Path(__file__).with_name('render_sheets.mjs')), str(dest)],
                            input=json.dumps(payload), capture_output=True, encoding='utf-8')
    if result.returncode:
        raise RuntimeError(result.stderr)
    sheets = json.loads(result.stdout)
    generated = []
    if not patches:
        # Never leave a previous skin's relief sheet in a reused output directory.
        for ext in ('svg', 'pdf', 'png'):
            (dest / f'KT_PrintReady_Sheet2_Relief.{ext}').unlink(missing_ok=True)
    for sheet in sheets.values():
        base = dest / sheet['name']
        pdf = base.with_suffix('.pdf')
        png = base.with_suffix('.png')
        with pymupdf.open(pdf) as doc:
            doc[0].get_pixmap(dpi=127).save(str(png))
        generated.extend([pdf, base.with_suffix('.svg'), png])
    generated.append(generate_html_guide(dest, parts, pieces, cfg, sheets['combined']))
    return generated


def generate_html_guide(out_dir, parts, pieces, cfg, sheet):
    def position(code):
        item = sheet['placements'][code]
        col, row = item['cell']
        return f"({col}, {row}) 格 · {'↑→↓←'[item['turns']]}"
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
            f"<td>{position(p['id'])}</td><td>仅 {allowed_cn}（内侧接触面已清零）</td></tr>"
        )

    isl_rows = []
    for isl in pieces:
        layer = '三层 → ' + isl['parent'] if 'parent' in isl else '二层'
        isl_rows.append(
            f"<tr><td><code>{isl['code']}</code></td><td>{layer}</td><td>{isl['part_id']}</td>"
            f"<td>{isl['face_cn']} ({isl['face']})</td><td>({isl['x0']}, {isl['y0']})</td>"
            f"<td>{position(isl['code'])}</td><td>{isl['w']*px_cm:.1f} × {isl['h']*px_cm:.1f} cm ({isl['pixel_count']} px)</td></tr>"
        )

    model_label = "Alex 纤细 (3px 臂)" if cfg["modelType"] == "alex" else "Steve 标准 (4px 臂)"
    cfg = {**cfg, 'projectName': escape(cfg['projectName'])}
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
  • <strong>黑线合版 {sheet['width']} × {sheet['height']} mm</strong>：<a href="KT_PrintReady_Combined_SingleSheet.pdf">原尺寸打印 PDF</a> · <a href="KT_Reference_CAD_DieCut.pdf">折线示意（不印）</a>。<br>
  • 每格 {10*px_cm:g} mm，每 5 格加深。灰线只供量尺寸，不裁。合版位置从板面左上角 (0, 0) 按（列，行）数到图案外接框左上角，不计粘舌。箭头指原图上方。<br>
  • <strong>内侧接触面零干涉</strong>：两腿之间内侧面、手臂内侧与躯干接触面、颈部/髋部/脚底接触面均<strong>不设置凸起浮雕件</strong>（原图外层纹理已自动平印至主盒表面）。<br>
  • <strong>3D 空中演示交付包</strong>：直接将本目录内的 <code>.ktpack.json</code> 拖入「KT板 3D 复刻工作室」网页，即可立即播放 6 阶段空中 360° 正背面贴片动画并导出工程图。
</div>

<h2>一、六大主盒体尺寸与贴片面分配</h2>
<table>
  <thead><tr><th>编号</th><th>部件</th><th>成品三维尺寸</th><th>展开净尺寸</th><th>合版位置 / 朝向</th><th>立体浮雕面分配</th></tr></thead>
  <tbody>{"".join(rows)}</tbody>
</table>

<h2>二、现实 KT 板加工 5 步工艺</h2>
<ol>
  <li>合版 PDF 按 100% 原尺寸印在 {cfg['boardThickMm']:g} mm KT 板上，关闭适应页面。分版与合版二选一。</li>
  <li>对照合版示意图，沿蓝虚线位置在背面开 V 槽，保留正面纸，不切穿。</li>
  <li>按黑实线裁穿：先裁 {sheet['holes']} 个内孔，再裁 {sheet['count']} 个外轮廓。保留黑线内的白色粘舌。</li>
  <li>沿 V 槽内折 90°，粘舌向内涂胶封盒。</li>
  <li><strong>正背面粘贴 {len(pieces)} 块整体浮雕并总装</strong>：按原面左上角坐标先贴 R 件，再将 A 件贴到同号 R 件上（如有），最后对齐颈部、肩部、髋部与双腿内侧平面胶粘或插榫组装即可。</li>
</ol>

<h2>三、精简外层立体浮雕贴片清单（共 {len(pieces)} 块）</h2>
<table>
  <thead><tr><th>贴片编号</th><th>层级 / 贴到</th><th>所属部件</th><th>贴合面</th><th>贴合起点 (px)</th><th>合版位置 / 朝向</th><th>贴片尺寸</th></tr></thead>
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
        cleaned_img, parts, min_pixels=args.min_px, eye_rect=eye_rect, all_components=args.all_components,
        bridge_passes=args.bridge_passes
    )

    if args.bridge_passes:
        # Bake the bridged outer pixels into the exported skin so the web studio's
        # own extractor reproduces the same coherent relief pieces.
        cleaned_img = bake_bridged_outer(cleaned_img, parts, relief_masks)

    base_count = len(pieces)
    if args.relief_depth == 'sculpted':
        pieces = add_accents(pieces, parts, args.min_px, eye_rect)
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
           + (f"保留全部外层细节件 {len(pieces)} 块（阈值 {args.min_px}px，含发丝/袖口/腿饰）· "
              if args.all_components else
              f"精简 {len(pieces)} 块整体浮雕（正面/顶侧 {front_other_count} 块 + 背面 {back_count} 块）· ")
           + (f"相邻碎片桥接合形 {args.bridge_passes} 轮 · " if args.bridge_passes else "")
           + "内侧接触面零浮雕防干涉"
    )

    cfg = {
        "schema": KTPACK_SCHEMA,
        "projectName": project_name,
        "plaqueText": plaque_text,
        "modelType": model_type,
        "scalePxCm": float(args.scale),
        "boardThickMm": float(args.thickness),
        "minReliefPixels": int(args.min_px),
        "reliefDepth": args.relief_depth,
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
            "accentPieceCount": len(pieces) - base_count,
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
        generated.extend(generate_sheets(out_dir, cleaned_img, parts, pieces, relief_masks, cfg))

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
    parser.add_argument("--scale", type=float, default=1.0, help="Physical cm per MC pixel (default 1.0 -> 32cm tall)")
    parser.add_argument("--thickness", type=float, default=5.0, help="KT board thickness in mm (default 5)")
    parser.add_argument('--relief-depth', choices=['standard', 'sculpted'], default='standard',
                        help='standard: two layers; sculpted: add third-layer accents')
    parser.add_argument("--min-px", type=int, default=10, help="Minimum pixel area for a relief piece (default 10)")
    parser.add_argument("--all-components", action="store_true",
                        help="Extract every outer-layer connected component >= min-px per face instead of only the largest (matches web studio; keeps hair/sleeve/leg details as relief pieces)")
    parser.add_argument("--bridge-passes", type=int, default=0,
                        help="Bridge 1-cell gaps between nearby outer fragments so each accessory stays one coherent piece (e.g. 1)")
    parser.add_argument("--eye-rect", default="1,4,6,7", help="Protected HEAD Front eye window x0,y0,x1,y1 (default 1,4,6,7)")
    parser.add_argument("--notes", default="", help="Optional custom craft notes")
    parser.add_argument("--out-dir", default="", help="Output directory (defaults to blueprints/<slug>)")
    parser.add_argument("--copy-pack-to", default="", help="Optional extra path to copy the .ktpack.json deliverable")
    parser.add_argument("--pack-only", action="store_true", help="Only generate cleaned PNG and .ktpack.json (skip PDF/SVG/PNG blueprints)")
    args = parser.parse_args()
    run_pipeline(args)


if __name__ == "__main__":
    main()
