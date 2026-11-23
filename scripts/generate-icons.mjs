// Original icon generator for Codex for Firefox.
// Pure-math rasterizer (pngjs): renders each design once at 1536x1536 and
// box-downsamples to every manifest size, so all sizes derive from one source.
// Run: node scripts/generate-icons.mjs --design A --out extension-src/public/images
//       node scripts/generate-icons.mjs --preview icon-candidates   (all designs + preview sheet)
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

const MASTER = 1536;            // divisible by 16, 32, 48, 128, 512
const S = MASTER / 512;         // scale from 512 design space to master pixels
const TAU = Math.PI * 2;
const D2R = Math.PI / 180;

const hex = (value) => [(value >> 16) & 255, (value >> 8) & 255, value & 255];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---- geometry predicates (operate in 512 design space) ----
const roundedRect = (rx) => (x, y) => {
  const cx = clamp(x, rx, 512 - rx), cy = clamp(y, rx, 512 - rx);
  const dx = x - cx, dy = y - cy;
  return dx * dx + dy * dy <= rx * rx;
};
const disk = (cx, cy, r) => { const r2 = r * r; return (x, y) => { const dx = x - cx, dy = y - cy; return dx * dx + dy * dy <= r2; }; };
const ring = (cx, cy, rO, rI) => { const o2 = rO * rO, i2 = rI * rI; return (x, y) => { const dx = x - cx, dy = y - cy, d2 = dx * dx + dy * dy; return d2 <= o2 && d2 >= i2; }; };
const capsule = (x1, y1, x2, y2, w) => {
  const r = w / 2, vx = x2 - x1, vy = y2 - y1, len2 = vx * vx + vy * vy || 1;
  return (x, y) => {
    const t = clamp(((x - x1) * vx + (y - y1) * vy) / len2, 0, 1);
    const dx = x - (x1 + t * vx), dy = y - (y1 + t * vy);
    return dx * dx + dy * dy <= r * r;
  };
};
// Circular-arc stroke with round end caps. Angles in degrees, screen space (y down).
const arcStroke = (cx, cy, r, a0, a1, w) => {
  const capR = w / 2;
  const p0 = [cx + r * Math.cos(a0 * D2R), cy + r * Math.sin(a0 * D2R)];
  const p1 = [cx + r * Math.cos(a1 * D2R), cy + r * Math.sin(a1 * D2R)];
  const inCap = (p, q) => { const dx = p[0] - q[0], dy = p[1] - q[1]; return dx * dx + dy * dy <= capR * capR; };
  let lo = a0, hi = a1;
  const normalize = (a) => { let v = a % 360; if (v < 0) v += 360; return v; };
  const spin = normalize(a1 - a0);
  return (x, y) => {
    if (inCap([x, y], p0) || inCap([x, y], p1)) return true;
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
    if (Math.abs(d - r) > capR) return false;
    const ang = normalize(Math.atan2(dy, dx) / D2R);
    const rel = normalize(ang - lo);
    return rel <= spin;
  };
};
// Rotate a predicate by deg around center.
const rotated = (pred, deg) => {
  const a = deg * D2R, cos = Math.cos(-a), sin = Math.sin(-a);
  return (x, y) => {
    const dx = x - 256, dy = y - 256;
    return pred(256 + dx * cos - dy * sin, 256 + dx * sin + dy * cos);
  };
};

// ---- candidate designs: ordered layers, last wins ----
const DESIGNS = {
  A: { name: "prompt-badge", layers: [
    { test: roundedRect(115), color: hex(0x14181f) },
    { test: ring(256, 256, 188, 132), color: hex(0x10a37f) },
    { test: capsule(205, 203, 258, 256, 40), color: hex(0xececf1) },
    { test: capsule(258, 256, 205, 309, 40), color: hex(0xececf1) },
    { test: capsule(288, 309, 336, 309, 40), color: hex(0xececf1) },
  ] },
  B: { name: "orbit-bloom", layers: [
    { test: roundedRect(115), color: hex(0x14181f) },
    { test: arcStroke(256, 256, 160, -80, 20, 56), color: hex(0x10a37f) },
    { test: arcStroke(256, 256, 160, 40, 140, 56), color: hex(0x2dd4bf) },
    { test: arcStroke(256, 256, 160, 160, 260, 56), color: hex(0x8b5cf6) },
    { test: disk(256, 256, 58), color: hex(0xececf1) },
  ] },
  C: { name: "bracket-bloom", layers: [
    { test: roundedRect(115), color: hex(0xf7f7f8) },
    { test: rotated((x, y) => capsule(150, 0, 100, -52, 36)(x, y), 0), color: hex(0x10a37f) },
    { test: rotated((x, y) => capsule(150, 0, 100, 52, 36)(x, y), 0), color: hex(0x10a37f) },
    { test: rotated((x, y) => capsule(150, 0, 100, -52, 36)(x, y), 120), color: hex(0x10a37f) },
    { test: rotated((x, y) => capsule(150, 0, 100, 52, 36)(x, y), 120), color: hex(0x10a37f) },
    { test: rotated((x, y) => capsule(150, 0, 100, -52, 36)(x, y), 240), color: hex(0x10a37f) },
    { test: rotated((x, y) => capsule(150, 0, 100, 52, 36)(x, y), 240), color: hex(0x10a37f) },
    { test: disk(256, 256, 30), color: hex(0x14181f) },
  ] },
};

function renderMaster(layers) {
  const data = new Uint8Array(MASTER * MASTER * 4);
  for (let py = 0; py < MASTER; py++) {
    const y = (py + 0.5) / S;
    for (let px = 0; px < MASTER; px++) {
      const x = (px + 0.5) / S;
      let color = null;
      for (const layer of layers) if (layer.test(x, y)) color = layer.color;
      const i = (py * MASTER + px) * 4;
      if (color) { data[i] = color[0]; data[i + 1] = color[1]; data[i + 2] = color[2]; data[i + 3] = 255; }
    }
  }
  return data;
}

function downsample(master, size) {
  const block = MASTER / size; // integer for all supported sizes
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      const x0 = Math.round(x * block), y0 = Math.round(y * block);
      const x1 = Math.round((x + 1) * block), y1 = Math.round((y + 1) * block);
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * MASTER + sx) * 4, alpha = master[i + 3] / 255;
          r += master[i] * alpha; g += master[i + 1] * alpha; b += master[i + 2] * alpha; a += alpha;
        }
      }
      const out = (y * size + x) * 4;
      if (a > 0) { png.data[out] = Math.round(r / a); png.data[out + 1] = Math.round(g / a); png.data[out + 2] = Math.round(b / a); }
      png.data[out + 3] = Math.round((a / ((x1 - x0) * (y1 - y0))) * 255);
    }
  }
  return png;
}

function writePng(file, png) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, PNG.sync.write(png)); }

// Preview sheet: rows = designs, cols = 128/48/16 on a checkerboard.
function previewSheet(images, file) {
  const cell = 176, pad = 24, size = images.length * (cell + pad) + pad;
  const png = new PNG({ width: size, height: size });
  const tile = 16;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, c = (Math.floor(x / tile) + Math.floor(y / tile)) % 2 ? 0x9a : 0xcd;
    png.data[i] = png.data[i + 1] = png.data[i + 2] = c; png.data[i + 3] = 255;
  }
  const sizes = [128, 48, 16];
  images.forEach((set, row) => sizes.forEach((s, col) => {
    const ox = pad + col * (cell + pad) + (cell - s) / 2, oy = pad + row * (cell + pad) + (cell - s) / 2;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const src = (y * s + x) * 4, a = set[s].data[src + 3] / 255;
      if (!a) continue;
      const dst = ((oy + y | 0) * size + (ox + x | 0)) * 4;
      for (let k = 0; k < 3; k++) png.data[dst + k] = Math.round(png.data[dst + k] * (1 - a) + set[s].data[src + k] * a);
    }
  }));
  writePng(file, png);
}

const args = process.argv.slice(2);
const previewOnly = args.includes("--preview");
const outDirIdx = args.indexOf("--out");
const designArg = args.indexOf("--design");

if (previewOnly) {
  const out = args[args.indexOf("--preview") + 1] ?? "icon-candidates";
  const all = {};
  for (const [key, design] of Object.entries(DESIGNS)) {
    const master = renderMaster(design.layers);
    const set = {};
    for (const size of [16, 32, 48, 128, 512]) { set[size] = downsample(master, size); writePng(path.join(out, design.name, `icon${size}.png`), set[size]); }
    all[key] = set;
    console.log(`design ${key} (${design.name}): wrote 16/32/48/128/512`);
  }
  previewSheet([all.A, all.B, all.C], path.join(out, "preview-sheet.png"));
  console.log("preview sheet:", path.join(out, "preview-sheet.png"));
} else {
  const key = (designArg >= 0 ? args[designArg + 1] : "A").toUpperCase();
  const design = DESIGNS[key];
  if (!design) { console.error(`Unknown design ${key}; expected A, B or C`); process.exit(1); }
  const out = outDirIdx >= 0 ? args[outDirIdx + 1] : "extension-src/public/images";
  const master = renderMaster(design.layers);
  for (const size of [16, 32, 48, 128]) writePng(path.join(out, `icon${size}.png`), downsample(master, size));
  console.log(`design ${key} (${design.name}) written to ${out}`);
}
