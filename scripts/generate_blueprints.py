"""Generate the default black-line example in blueprints/ using the shared pipeline."""
from pathlib import Path
from PIL import Image
from kt_pipeline import (clean_out_of_uv_watermarks, detect_model_type, extract_craft_relief_pieces,
                         generate_sheets, get_parts_config, normalize_skin_image)

ROOT = Path(__file__).resolve().parents[1]


def main():
    with Image.open(ROOT / 'public' / 'skin.png') as image:
        skin = normalize_skin_image(image)
    model = detect_model_type(skin)
    skin, _ = clean_out_of_uv_watermarks(skin, model)
    parts = get_parts_config(model)
    pieces, masks = extract_craft_relief_pieces(skin, parts)
    cfg = dict(projectName='MOON', modelType=model, scalePxCm=1.0, boardThickMm=5)
    for path in generate_sheets(ROOT / 'blueprints', skin, parts, pieces, masks, cfg):
        print(path)


if __name__ == '__main__':
    main()
