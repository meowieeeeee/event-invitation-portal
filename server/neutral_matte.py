"""Refine a measured neutral studio background around the head and adjacent raised-hand gaps."""
import numpy as np


def refine_neutral_hair(source, rgba, locate_face):
    """Remove background retained between loose hair and the neck.

    Require a neutral, uniform opaque border and a detected face. Colour alone
    never erases the torso: grey clothes and logos remain under the AI mask.
    """
    import cv2
    from scipy.ndimage import distance_transform_edt

    height, width = source.shape[:2]
    if min(height, width) < 20:
        return rgba
    rgb = source[:, :, :3].astype(np.float32)
    border = np.concatenate((source[2, :, :], source[-3, :, :], source[:, 2, :], source[:, -3, :]))
    opaque = border[border[:, 3] >= 250, :3].astype(np.float32)
    if len(opaque) < len(border) * .65:
        return rgba
    neutral = opaque[np.ptp(opaque, axis=1) <= 12]
    if len(neutral) < len(opaque) * .65:
        return rgba
    background = np.median(neutral, axis=0)
    if not 75 <= np.mean(background) <= 225:
        return rgba
    if np.quantile(np.linalg.norm(neutral - background, axis=1), .9) > 28:
        return rgba
    face = locate_face()
    if not face:
        return rgba
    x, y, fw, fh = (face[key] for key in ("x", "y", "width", "height"))
    # Long hair and a raised fist can enclose screen pixels beyond the face
    # box. Include both sides and the lower hair tips, while stopping above
    # the torso instead of applying a grey colour key to the whole garment.
    left, right = max(0, int((x - fw) * width)), min(width, int((x + fw * 2) * width))
    top, bottom = max(0, int((y - fh) * height)), min(height, int((y + fh * 1.5) * height))
    if right <= left or bottom <= top:
        return rgba

    # Background must connect to the exterior in the SOURCE image. This also
    # reaches the pockets which segmentation incorrectly made opaque.
    distance = np.linalg.norm(rgb - background, axis=2)
    candidates = ((distance < 55) & (np.ptp(rgb, axis=2) < 14) & (source[:, :, 3] >= 250)).astype(np.uint8)
    _, labels = cv2.connectedComponents(candidates, connectivity=8)
    exterior = np.unique(np.concatenate((labels[0], labels[-1], labels[:, 0], labels[:, -1])))
    exterior = exterior[exterior != 0]
    connected = np.isin(labels, exterior)
    region = np.s_[top:bottom, left:right]
    screen = connected[region]
    # Fine strands can enclose tiny islands of the same studio colour. Only
    # bridge those colour-matching islands; never close over the strands.
    screen = screen | ((candidates[region] > 0) & (distance_transform_edt(~screen) <= 6))
    if not screen.any():
        return rgba
    colours = rgb[region]
    alpha = rgba[region][:, :, 3].astype(np.float32) / 255
    # A nearby dark/coloured foreground provides a conservative local hair
    # colour. Unmix only pixels which fit C = a*F + (1-a)*B closely.
    foreground = (alpha > .9) & ~screen & (distance[region] > 50)
    foreground = cv2.erode(foreground.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    if not foreground.any():
        return rgba
    nearest_distance, nearest = distance_transform_edt(~foreground, return_indices=True)
    foreground_rgb = colours[nearest[0], nearest[1]]
    vector = foreground_rgb - background
    denominator = np.sum(vector * vector, axis=2)
    estimate = np.clip(np.sum((colours - background) * vector, axis=2) / np.maximum(denominator, 1), 0, 1)
    residual = np.linalg.norm(colours - (background + estimate[:, :, None] * vector), axis=2)
    edge = cv2.dilate(screen.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    # A bright neutral screen pixel is not a hair mixture. Recover only
    # darker, slightly coloured strands inside the background candidates.
    strand = (np.mean(colours, axis=2) < np.mean(background) - 8) & (np.ptp(colours, axis=2) > 8)
    mixed = edge & (~screen | strand) & (nearest_distance <= 16) & (residual < 9) & (denominator > 2500) & (estimate < .98)
    refined = alpha.copy()
    refined[screen] = 0
    refined[mixed] = np.minimum(alpha[mixed], estimate[mixed])
    output = rgba.copy()
    target = output[region]
    target[:, :, 3] = np.round(refined * 255).astype(np.uint8)
    keep = mixed & (refined > .03)
    unmixed = (colours - (1 - estimate[:, :, None]) * background) / np.maximum(estimate[:, :, None], .03)
    target[keep, :3] = np.clip(unmixed[keep], 0, 255).astype(np.uint8)
    target[refined <= .03] = 0
    return output
