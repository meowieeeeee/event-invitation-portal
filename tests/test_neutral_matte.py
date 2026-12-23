"""Run: .venv-cutout/bin/python -m unittest discover -s tests -p test_neutral_matte.py"""
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
from neutral_matte import refine_neutral_hair


class NeutralHairMatteTests(unittest.TestCase):
    def fixture(self):
        source = np.full((240, 160, 4), 146, dtype=np.uint8)
        source[:, :, 3] = 255
        source[30:130, 55:106, :3] = [40, 26, 18]  # Hair.
        source[60:115, 65:96, :3] = [205, 153, 119]  # Face.
        source[115:145, 70:92, :3] = [190, 139, 105]  # Neck.
        source[145:, 45:116, :3] = [146, 146, 146]  # Grey clothing, same as screen.
        rgba = source.copy()
        rgba[:, :, 3] = 0
        rgba[25:135, 50:111, 3] = 255  # AI mask retains grey around hair/ears.
        rgba[115:145, 70:92, 3] = 255
        rgba[145:, 45:116, 3] = 255
        face = {"x": 65/160, "y": 60/240, "width": 31/160, "height": 55/240}
        return source, rgba, lambda: face

    def test_removes_neutral_pockets_without_changing_face_hair_or_grey_clothes(self):
        source, rgba, face = self.fixture()
        result = refine_neutral_hair(source, rgba, face)
        self.assertEqual(result[85, 52, 3], 0)
        self.assertEqual(result[110, 108, 3], 0)
        np.testing.assert_array_equal(result[60:115, 65:96], rgba[60:115, 65:96])
        np.testing.assert_array_equal(result[40:110, 57:64], rgba[40:110, 57:64])
        np.testing.assert_array_equal(result[145:], rgba[145:])

    def test_clears_screen_between_raised_fist_and_long_hair_outside_old_face_region(self):
        source, rgba, face = self.fixture()
        source[100:142, 30:40, :3] = [205, 153, 119]  # Raised hand.
        rgba[100:142, 30:40] = source[100:142, 30:40]
        rgba[115:134, 40:55, 3] = 200  # Retained screen beside hand/hair.
        result = refine_neutral_hair(source, rgba, face)
        self.assertEqual(result[123, 43, 3], 0)
        np.testing.assert_array_equal(result[100:142, 30:40], rgba[100:142, 30:40])
        np.testing.assert_array_equal(result[145:], rgba[145:])

    def test_preserves_soft_dark_strand_and_unmixes_gray(self):
        source, rgba, face = self.fixture()
        source[70:80, 54, :3] = [93, 86, 82]  # Half hair, half background.
        result = refine_neutral_hair(source, rgba, face)
        self.assertGreater(result[75, 54, 3], 110)
        self.assertLess(result[75, 54, 3], 145)
        self.assertLess(result[75, 54, 0], 55)

    def test_removes_bright_background_and_tiny_enclosed_island(self):
        source, rgba, face = self.fixture()
        source[75:90, 51:54, :3] = [164, 160, 161]
        source[55, 59, :3] = [146, 146, 146]
        result = refine_neutral_hair(source, rgba, face)
        self.assertEqual(result[80, 52, 3], 0)
        self.assertEqual(result[55, 59, 3], 0)

    def test_coloured_background_is_unchanged(self):
        source, rgba, face = self.fixture()
        source[:25, :, :3] = [180, 40, 120]
        source[:, :45, :3] = [180, 40, 120]
        source[:, 116:, :3] = [180, 40, 120]
        source[-3:, :, :3] = [180, 40, 120]
        np.testing.assert_array_equal(refine_neutral_hair(source, rgba, face), rgba)

    def test_transparent_source_is_unchanged(self):
        source, rgba, face = self.fixture()
        source[:, :, 3] = rgba[:, :, 3]
        np.testing.assert_array_equal(refine_neutral_hair(source, rgba, face), rgba)

    def test_missing_face_is_unchanged(self):
        source, rgba, _ = self.fixture()
        np.testing.assert_array_equal(refine_neutral_hair(source, rgba, lambda: None), rgba)


if __name__ == "__main__":
    unittest.main()
