"""Run: python -B scripts/test_blueprints.py"""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
import xml.etree.ElementTree as ET

import pymupdf
from PIL import Image
from kt_pipeline import (clean_out_of_uv_watermarks, extract_craft_relief_pieces,
                         generate_sheets, get_parts_config, normalize_skin_image)


class CutSheetTests(unittest.TestCase):
    def test_combined_and_guide(self):
        with Image.open(Path(__file__).resolve().parents[1] / 'public' / 'skin.png') as image:
            source = normalize_skin_image(image)
        with TemporaryDirectory() as tmp:
            for model, scale, threshold in [('alex', 1, 10), ('steve', 1.5, 999)]:
                with self.subTest(model=model):
                    skin, _ = clean_out_of_uv_watermarks(source, model)
                    parts = get_parts_config(model)
                    pieces, masks = extract_craft_relief_pieces(skin, parts, min_pixels=threshold)
                    cfg = dict(projectName='test', modelType=model, scalePxCm=scale, boardThickMm=5)
                    generate_sheets(tmp, skin, parts, pieces, masks, cfg)
                    base = Path(tmp) / 'KT_PrintReady_Combined_SingleSheet'
                    printed = ET.parse(base.with_suffix('.svg')).getroot()
                    guide = ET.parse(Path(tmp) / 'KT_Reference_CAD_DieCut.svg').getroot()
                    self.assertEqual(printed.get('viewBox'), guide.get('viewBox'))
                    self.assertFalse(printed.findall('.//{*}text'))
                    self.assertFalse(printed.findall('.//*[@stroke-dasharray]'))
                    self.assertEqual(len(guide.findall('.//*[@stroke-dasharray]/{*}path')), 72)
                    def cuts(root):
                        return [p.get('d') for p in root.findall('.//{*}g[@stroke="#000000"]/{*}path')]
                    self.assertEqual(cuts(printed), cuts(guide))
                    self.assertTrue(all(path.endswith(' Z') for path in cuts(printed)))
                    with pymupdf.open(base.with_suffix('.pdf')) as doc:
                        self.assertEqual(len(doc), 1)
                        self.assertFalse(doc.is_repaired)
                        for size, attr in [(doc[0].rect.width, 'width'), (doc[0].rect.height, 'height')]:
                            self.assertAlmostEqual(size * 25.4 / 72, float(printed.get(attr)[:-2]), places=3)
                    if model == 'alex':
                        self.assertEqual(printed.get('viewBox'), '0 0 600 500')
                        self.assertEqual(len(pieces), 19)
                        self.assertEqual(len(cuts(printed)), 25 + 4)
                    else:
                        self.assertEqual(len(cuts(printed)), 6)
                        self.assertFalse(list(Path(tmp).glob('KT_PrintReady_Sheet2_Relief.*')))


if __name__ == '__main__':
    unittest.main()
