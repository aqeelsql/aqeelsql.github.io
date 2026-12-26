"""Turn public/media/clip.mp4 into the transparent hero video, its poster and the badge photo.

Needs ffmpeg, numpy and Pillow. Run from the project root:  python3 scripts/key_hero.py

How the key works
  * The exact wall and desk colours are sampled from the clip itself.
  * Above the desk line each pixel is split into "wall" and "subject". Edge pixels have the wall
    subtracted from them, so there is no red fringe. The soft shadow behind the chair
    becomes a dark, part-transparent shadow instead of a red smear.
  * Below the desk line everything stays solid, and its red is moved onto the site's desk colour.
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

MEDIA = Path("public/media")
CLIP = MEDIA / "clip.mp4"
WALL_OUT = np.array([0x24, 0x15, 0x0E], np.float32)   # --wall
DESK_OUT = np.array([0x1B, 0x0F, 0x09], np.float32)   # --desk
BADGE_TIME = 7.58      # seconds. The very last frame (7.96) has the eyes closed, mid-turn.
BADGE_BOX = (0.622, 0.055, 0.872, 0.61)  # left, top, right, bottom as fractions of the frame

info = json.loads(subprocess.check_output(
    ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
     "stream=width,height,r_frame_rate", "-of", "json", str(CLIP)]))["streams"][0]
W, H, FPS = info["width"], info["height"], info["r_frame_rate"]


def frames():
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", str(CLIP), "-f", "rawvideo",
                          "-pix_fmt", "rgb24", "-"],
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    while len(buf := p.stdout.read(W * H * 3)) == W * H * 3:
        yield np.frombuffer(buf, np.uint8).reshape(H, W, 3)


def sample(first):
    """Wall colour, desk line and desk colour, read from the empty left side of frame one."""
    f = first.astype(np.float32)
    wall = np.median(f[int(H * .05):int(H * .6), int(W * .03):int(W * .3)].reshape(-1, 3), 0)
    strip = np.median(f[int(H * .75):int(H * .95), int(W * .12):int(W * .3)], 1).sum(1)
    line = int(H * .75) + int(np.argmin(strip))      # the desk edge is the darkest row there
    desk = np.median(f[line + 8:H - 8, int(W * .03):int(W * .3)].reshape(-1, 3), 0)
    return wall, line, desk


def black_rows(first):
    """Count thin near-black rows left by the generator at the top and bottom."""
    dark = first.mean((1, 2)) < 45
    top = int(np.argmin(dark)); bottom = int(np.argmin(dark[::-1]))
    return top, bottom


def lum_filter(a, f):
    return np.asarray(Image.fromarray((a * 255).clip(0, 255).astype(np.uint8)).filter(f),
                      np.float32) / 255


def blur(a, r):
    return lum_filter(a, ImageFilter.GaussianBlur(r))


def ramp(x, lo, hi):
    return ((x - lo) / (hi - lo)).clip(0, 1)


def recolour(c, source, target):
    """Swap the clip's red light for a site colour, also where it only tints something:
    reflections, the laptop, the wool. Skin is orange (green above blue), so it is left alone."""
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    amount = ((r - np.maximum(g, b)) / (source[0] - max(source[1], source[2]))).clip(0, 1.15)
    skin = ramp(g - b, 5, 16)
    pure = ramp((r - np.maximum(g, b)) / np.maximum(r, 1), .48, .62)   # redder than any skin
    share = np.maximum((1 - skin) * .86, pure)
    return c + (amount * share)[..., None] * (target - source)


def key(rgb, wall, line, desk):
    c = rgb.astype(np.float32)
    # Alpha from "darker than the wall" (hair, outlines, shadow) and "less red" (skin, wool, metal)
    darker = ramp((wall[0] - c[..., 0]) / wall[0], .045, .78)
    less_red = np.minimum(c[..., 1] - wall[1], c[..., 2] - wall[2] + 6)
    a = np.maximum(darker, ramp(less_red, 12, 95))
    # Well inside the figure everything is solid, including shaded skin and lips.
    # Pure red is never forced solid, so the wall seen under the arm stays open.
    figure = (less_red > 26) | (darker > .6)
    closed = lum_filter(lum_filter(figure.astype(np.float32), ImageFilter.MaxFilter(15)),
                        ImageFilter.MinFilter(21))
    a = np.where((closed > .5) & ((less_red > 14) | (darker > .6)), 1, a)
    # Take the wall back out of the edge pixels
    fg = (c - (1 - a[..., None]) * wall) / np.maximum(a, .08)[..., None]
    fg = fg.clip(0, 255)
    # The soft shadow is plain darkness, without a tint of its own
    shade = (a < .9) & (less_red < 24)
    fg = np.where(shade[..., None], 10, fg)
    # An edge pixel cannot be redder than the figure is: cap leftover spill
    edge = (a < .98)
    cap = np.maximum(fg[..., 1], fg[..., 2]) * 1.35 + 22
    fg[..., 0] = np.where(edge, np.minimum(fg[..., 0], cap), fg[..., 0])
    fg[..., 0] = np.where(edge, np.maximum(fg[..., 0], np.maximum(fg[..., 1], fg[..., 2])), fg[..., 0])
    # Bleed figure colours outwards under the transparent area, so video chroma cannot turn red
    out, w = fg * (a[..., None] > .5), (a > .5).astype(np.float32)
    fill = np.full_like(fg, 24)
    for r in (24, 8, 3):
        wb = blur(w, r)[..., None]
        col = np.stack([blur(out[..., i] / 255, r) * 255 for i in range(3)], -1)
        fill = np.where(wb > .02, col / np.maximum(wb, .02), fill)
    fg = np.where(a[..., None] < .25, fill * .6, fg)

    # Desk: solid, with its reds shifted onto the site's desk colour
    graded = recolour(c, desk, DESK_OUT)
    # Reflections in the desk become warm brown. The hands are left out,
    lit = (c[..., 0] > 165) & (c[..., 1] > 84) & (c[..., 1] - c[..., 2] > 8)
    hand = lum_filter(lum_filter(lit.astype(np.float32), ImageFilter.MinFilter(5)), ImageFilter.MaxFilter(17))
    hand = lum_filter(hand, ImageFilter.MinFilter(9))
    tinted = ramp((c[..., 0] - np.maximum(c[..., 1], c[..., 2])) / desk[0], .08, .22) * (1 - blur(hand, 1.5))
    tinted = tinted * (1 - ramp(c[..., 1], 92, 114))      # nor the laptop, which is brighter
    light = (graded * np.array([.3, .5, .2], np.float32)).sum(-1, keepdims=True)
    warm = light * np.array([1.25, .95, .74], np.float32)
    graded = graded + (warm - graded) * tinted[..., None]
    y = np.arange(H, dtype=np.float32)[:, None]
    low = ramp(y, H * .56, H * .62)[..., None]           # the laptop and sleeves, not the face
    fg = fg + (recolour(fg, desk, DESK_OUT) - fg) * low
    # Stray specks of wall red in the hair
    redness = (fg[..., 0] - np.maximum(fg[..., 1], fg[..., 2])) / np.maximum(fg[..., 0], 1)
    speck = (ramp(redness, .6, .72) * (fg[..., 0] > 40))[..., None]
    fg = fg + (fg[..., 1:].mean(-1, keepdims=True) - fg) * speck
    below = ramp(y, line - 2.5, line - .5) * np.ones((1, W), np.float32)
    alpha = np.maximum(a, below)
    fg = np.where(below[..., None] > 0, graded, fg)
    return np.dstack([fg, alpha * 255]).clip(0, 255).round().astype(np.uint8)


def main():
    first = next(frames())
    wall, line, desk = sample(first)
    top, bottom = black_rows(first)
    print(f"{W}x{H} @ {FPS}  wall {wall}  desk {desk}  desk line y={line}  black rows {top}/{bottom}")
    enc = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{W}x{H}",
         "-r", FPS, "-i", "-", "-i", str(CLIP), "-map", "0:v", "-map", "1:a?",
         "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuva420p",
         "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
         "-color_range", "tv", "-c:v", "libvpx-vp9", "-crf", "22", "-b:v", "0",
         "-row-mt", "1", "-cpu-used", "2", "-auto-alt-ref", "0", "-g", "48",
         "-c:a", "libopus", "-b:a", "112k", str(MEDIA / "hero-alpha.webm")],
        stdin=subprocess.PIPE)
    badge_i = round(BADGE_TIME * eval(FPS))
    for i, f in enumerate(frames()):
        f = f.copy()
        if top: f[:top] = f[top]
        if bottom: f[H - bottom:] = f[H - bottom - 1]
        enc.stdin.write(key(f, wall, line, desk).tobytes())
        if i == badge_i:
            cut = key(f, wall, line, desk).astype(np.float32)
            c = WALL_OUT + (cut[..., :3] - WALL_OUT) * cut[..., 3:] / 255
            l, t, r, b = BADGE_BOX
            im = Image.fromarray(c.clip(0, 255).round().astype(np.uint8))
            im = im.crop((int(l * W), int(t * H), int(r * W), int(b * H)))
            im.resize((im.width * 2, im.height * 2), Image.LANCZOS).save(
                MEDIA / "badge.webp", quality=88)
    enc.stdin.close()
    if enc.wait(): sys.exit("ffmpeg failed")
    # Poster = the first frame of the finished webm, transparency included
    raw = subprocess.check_output(
        ["ffmpeg", "-v", "error", "-c:v", "libvpx-vp9", "-i", str(MEDIA / "hero-alpha.webm"),
         "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "-"])
    Image.fromarray(np.frombuffer(raw, np.uint8).reshape(H, W, 4)).save(
        MEDIA / "poster-alpha.webp", quality=92, exact=True)
    stacked()


def stacked():
    """The same film for Safari and every iPhone browser, which cannot show a transparent WebM.
    An ordinary H.264 file, twice as tall: the picture on top, its transparency in grey below.
    src/safari-clip.js puts the two halves back together."""
    subprocess.check_call(
        ["ffmpeg", "-v", "error", "-y", "-c:v", "libvpx-vp9", "-i", str(MEDIA / "hero-alpha.webm"),
         "-i", str(CLIP), "-filter_complex",
         "[0:v]format=yuva420p,split[a][b];[b]alphaextract,scale=in_range=pc:out_range=tv,format=yuv420p[m];"
         "[a]format=yuv420p[c];[c][m]vstack[v]",
         "-map", "[v]", "-map", "1:a", "-c:v", "libx264", "-profile:v", "high", "-crf", "19",
         "-preset", "slow", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709",
         "-color_trc", "bt709", "-color_range", "tv", "-c:a", "copy", "-movflags", "+faststart",
         str(MEDIA / "hero-stacked.mp4")])


if __name__ == "__main__":
    main()
