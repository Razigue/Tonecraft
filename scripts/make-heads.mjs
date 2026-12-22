/**
 * Bakes everything the four later heads put on screen — BRIAR, UMBRA, FACET
 * and GALA — out of their two renders each (`assets/heads/<name>/`).
 *
 * They were rendered to GUILT's template, so they need what GUILT needed, and
 * for the same reasons (see `make-guilt-head.mjs`, `make-guilt-layers.mjs`,
 * `make-guilt-cap.mjs`, `make-power-switch.mjs`):
 *
 *   <name>.webp        the head, its signature moved out of the rocker's way
 *   <name>-shade.webp  black over what is lit: the amplifier being off
 *   <name>-bloom.webp  the light alone, blurred, screened back on
 *   <name>-cap.webp    one knob face, for the dials in the bands
 *   <name>-power-*     GUILT's rocker, in this head's metal and lamp
 *   bg-<name>.webp     the room, as supplied
 *
 * What differs is only what each head's light looks like, which is `lit`.
 *
 *   node scripts/make-heads.mjs
 */
import { copyFile } from 'node:fs/promises';
import sharp from 'sharp';

/** The same window as GUILT's, so `app/AmpHead.svelte` places one crop. */
const GLASS = { left: 95, top: 174, width: 1486, height: 477 };
const BLUR = 5;

/**
 * The signature's patch of plate, clear of LEVEL's cap and shadow on the left
 * and of the plate's lip on the right. It is wider than GUILT's: these four
 * signatures run up to 197 px, more than the gap beside the rocker, so they
 * are drawn smaller as well as moved.
 */
const PATCH = { x0: 1300, x1: 1530, y0: 672, y1: 786 };
/** The middle of the gap between LEVEL's cap (1260) and the rocker (1470). */
const SIGN_X = 1366;
const SIGN_W = 154;
/** How far the engraving's own shadow and lip reach past its strokes. */
const HALO = 5;

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const ramp = (v, lo, hi) => { const t = clamp((v - lo) / (hi - lo)); return t * t * (3 - 2 * t); };
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** 1 inside a circle of the raster, softened over 4 px at its edge. */
const disc = (x, y, cx, cy, r) => clamp((r + 2 - Math.hypot(x - cx, y - cy)) / 4);

/** GALA's fan, the one lit thing on it: its arc, then its two lower edges. */
const FAN = [[412, 330], [515, 265], [640, 215], [770, 194], [838, 191], [910, 194], [1040, 216], [1160, 264],
  [1255, 327], [1282, 348], [1250, 408], [1170, 486], [1140, 530], [882, 612], [800, 612], [535, 530], [500, 480], [440, 395]];
function inside(x, y, polygon) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/**
 * `lit` returns how much black the pixel takes when the lamps are out, and how
 * much it gives to the halo when they are on, both 0 to 1. `soft` is the
 * luminance around the pixel, relief blurred away.
 */
const HEADS = {
  briar: {
    ink: 45, cap: { x: 322, y: 730, r: 37 }, metal: [0.44, 0.33, 0.25], lamp: [120, 195, 255],
    // The moon is nearly white, so no hue finds it: it is keyed by its shape.
    lit: (r, g, b, x, y) => {
      const a = Math.max(ramp(b - r, 12, 70), disc(x, y, 837, 398, 127));
      return [a, a];
    },
  },
  umbra: {
    ink: 26, cap: { x: 321, y: 731, r: 36 }, metal: [0.24, 0.24, 0.25], lamp: [255, 60, 75],
    lit: (r, g, b) => { const a = ramp(r - Math.max(g, b), 10, 90); return [a, a]; },
  },
  facet: {
    ink: 26, cap: { x: 321, y: 727, r: 36 }, metal: [0.24, 0.24, 0.25], lamp: [255, 110, 195],
    // Pink and cyan by their colour; the brilliant, mostly white, by its shape.
    lit: (r, g, b, x, y) => {
      const a = Math.max(ramp(Math.max(r, g, b) - Math.min(r, g, b), 14, 70), disc(x, y, 839, 401, 163));
      return [a, a];
    },
  },
  gala: {
    ink: 26, cap: { x: 322, y: 731, r: 37 }, metal: [0.8, 0.64, 0.4], lamp: [255, 190, 90],
    // The lamps are behind brass that is lit anyway. A flat key would leave the
    // hot spots as dark blots, so the black is what brings each pixel down to
    // the unlit brass around it: more where it was brighter. It follows the
    // light and not the ribs, or it would flatten them, and it is brown, or the
    // blown-out centres would come down to grey.
    tint: [58, 36, 12],
    lit: (r, g, b, x, y, soft) => {
      if (!inside(x, y, FAN)) return [0, 0];
      return [clamp(1 - 80 / Math.max(soft, 80)), ramp(luma(r, g, b), 150, 235)];
    },
  },
};

/** Lifts the signature off its plate and lays it back, smaller, at SIGN_X. */
function moveSignature(data, width, channels, threshold) {
  const w = PATCH.x1 - PATCH.x0, h = PATCH.y1 - PATCH.y0;
  const at = (x, y, c) => ((y + PATCH.y0) * width + x + PATCH.x0) * channels + c;
  const strokes = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = Array.from({ length: w }, (_, x) => luma(data[at(x, y, 0)], data[at(x, y, 1)], data[at(x, y, 2)]));
    const plate = [...row].sort((a, b) => a - b)[w >> 1];
    for (let x = 0; x < w; x++) if (Math.abs(row[x] - plate) > threshold) strokes[y * w + x] = 1;
  }
  let left = w, right = 0, top = h, bottom = 0;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!strokes[y * w + x]) continue;
    // One stray speck of grain is not ink: a stroke has neighbours.
    let near = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) near += strokes[(y + dy) * w + x + dx] ?? 0;
    if (near < 5) continue;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    for (let dy = -HALO; dy <= HALO; dy++) for (let dx = -HALO; dx <= HALO; dx++) {
      const yy = y + dy, xx = x + dx;
      if (dx * dx + dy * dy <= HALO * HALO && yy >= 0 && yy < h && xx >= 0 && xx < w) mask[yy * w + xx] = 1;
    }
  }

  // The plate behind the ink: each row carried across from the clean plate on
  // either side of the stroke. Grain and brushing run along the rows.
  const ink = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      let end = x;
      while (end < w && mask[y * w + end]) end++;
      const a = Math.max(0, x - 1), b = Math.min(w - 1, end);
      for (let c = 0; c < 3; c++) {
        const from = data[at(a, y, c)], to = data[at(b, y, c)];
        for (let i = x; i < end; i++) {
          const bg = from + ((to - from) * (i - a)) / (b - a || 1);
          ink[(y * w + i) * 3 + c] = data[at(i, y, c)] - bg;
          data[at(i, y, c)] = Math.round(bg);
        }
      }
      x = end;
    }
  }

  const scale = Math.min(1, SIGN_W / (right - left));
  const cx = (left + right) / 2, cy = (top + bottom) / 2, to = SIGN_X - PATCH.x0;
  const sample = (x, y, c) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const p = (i, j) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : ink[(j * w + i) * 3 + c]);
    return (p(x0, y0) * (1 - fx) + p(x0 + 1, y0) * fx) * (1 - fy) + (p(x0, y0 + 1) * (1 - fx) + p(x0 + 1, y0 + 1) * fx) * fy;
  };
  // Starts left of the patch: the signature now does too.
  for (let y = 0; y < h; y++) for (let x = -40; x < w; x++) for (let c = 0; c < 3; c++) {
    let sum = 0;
    for (const dy of [-0.25, 0.25]) for (const dx of [-0.25, 0.25]) sum += sample(cx + (x + dx - to) / scale, cy + (y + dy - cy) / scale, c);
    data[at(x, y, c)] = clamp(Math.round(data[at(x, y, c)] + sum / 4), 0, 255);
  }
  return `signature ${right - left}px at ${left + PATCH.x0}, now x${scale.toFixed(2)}`;
}

/** GUILT's ivory rocker in another metal, its violet lamp in another colour. */
async function rocker(name, { metal, lamp }) {
  for (const state of ['on', 'off']) {
    const { data, info } = await sharp(`public/images/guilt-power-${state}.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      const l = luma(r, g, b);
      const glow = state === 'on' ? ramp((r + b) / 2 - g, 6, 60) : 0;
      const hot = state === 'on' ? ramp(l, 225, 250) * disc((i / 4) % info.width, Math.floor(i / 4 / info.width), 120, 95, 17) : 0;
      for (let c = 0; c < 3; c++) {
        const body = l * metal[c] * (1 - glow) + lamp[c] * glow;
        data[i + c] = Math.round(clamp(body * (1 - hot) + 255 * hot, 0, 255));
      }
    }
    await sharp(data, { raw: info }).webp({ quality: 90, alphaQuality: 90, effort: 6 }).toFile(`public/images/${name}-power-${state}.webp`);
  }
}

for (const [name, head] of Object.entries(HEADS)) {
  const { data, info } = await sharp(`assets/heads/${name}/head.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  if (width !== 1672 || height !== 941) throw new Error(`${name}: ${width}x${height}, not the heads' 1672x941 template`);
  const moved = moveSignature(data, width, channels, head.ink);
  // The lead runs off the bottom of the picture: it fades there, as GUILT's
  // does, or it reads as a cable cut with scissors. Nothing else is that low.
  for (let y = 882; y < height; y++) for (let x = 0; x < width; x++) {
    const p = (y * width + x) * channels + 3;
    data[p] = Math.round(data[p] * (1 - ramp(y, 882, height - 4)));
  }
  const raster = () => sharp(data, { raw: { width, height, channels } });
  await raster().webp({ quality: 90, alphaQuality: 100, effort: 6 }).toFile(`public/images/${name}.webp`);

  const soft = await raster().extract(GLASS).removeAlpha().greyscale().blur(14).raw().toBuffer();
  const n = GLASS.width * GLASS.height;
  const shade = Buffer.alloc(n * 4), bloom = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const x = GLASS.left + (i % GLASS.width), y = GLASS.top + Math.floor(i / GLASS.width);
    const p = (y * width + x) * channels;
    const [dark, glow] = head.lit(data[p], data[p + 1], data[p + 2], x, y, soft[i]);
    for (let c = 0; c < 3; c++) shade[i * 4 + c] = head.tint?.[c] ?? 0;
    shade[i * 4 + 3] = Math.round(dark * 255);
    for (let c = 0; c < 3; c++) bloom[i * 3 + c] = Math.round(data[p + c] * glow);
  }
  const raw = (c) => ({ raw: { width: GLASS.width, height: GLASS.height, channels: c } });
  await sharp(shade, raw(4)).webp({ quality: 40, alphaQuality: 70, effort: 6 }).toFile(`public/images/${name}-shade.webp`);
  await sharp(bloom, raw(3)).blur(BLUR).webp({ quality: 82, effort: 6 }).toFile(`public/images/${name}-bloom.webp`);

  const { x, y, r } = head.cap;
  const circle = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${r * 2}" height="${r * 2}"><circle cx="${r}" cy="${r}" r="${r - 0.5}" fill="#fff"/></svg>`);
  await raster().extract({ left: x - r, top: y - r, width: r * 2, height: r * 2 })
    .composite([{ input: circle, blend: 'dest-in' }])
    .webp({ quality: 88, alphaQuality: 90, effort: 6 }).toFile(`public/images/${name}-cap.webp`);

  await rocker(name, head);
  await copyFile(`assets/heads/${name}/room.webp`, `public/images/bg-${name}.webp`);
  console.log(`${name} — ${moved}`);
}
