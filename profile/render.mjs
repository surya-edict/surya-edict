// Draws the animated profile cards as SVG, in light and dark versions,
// and writes README.md. Run after profile/fetch.mjs.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import subsetFont from "subset-font";
import * as simpleIcons from "simple-icons";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const cardsDir = join(here, "cards");

const config = JSON.parse(await readFile(join(here, "config.json"), "utf8"));

async function exists(path) {
  try { await access(path); return true; } catch { return false; }
}

// ---------- data ----------
let stats;
let sample = false;
if (await exists(join(here, "data", "github.json"))) {
  stats = JSON.parse(await readFile(join(here, "data", "github.json"), "utf8"));
} else if (await exists(join(here, "github-snapshot.json"))) {
  stats = JSON.parse(await readFile(join(here, "github-snapshot.json"), "utf8"));
} else {
  sample = true;
  stats = sampleData();
}

function sampleData() {
  const weeks = [];
  const start = new Date(Date.UTC(2025, 11, 14));
  for (let w = 0; w < 53; w++) {
    const week = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(start.getTime() + (w * 7 + d) * 86400000);
      const count = (w * 7 + d) % 5 === 0 ? 2 : 0;
      week.push({ date: date.toISOString().slice(0, 10), count, weekday: d });
    }
    weeks.push(week);
  }
  return {
    login: config.username, repos: 12, stars: 3, commits: 140, pullRequests: 4, issues: 2,
    totalContributions: 160, weeks,
    languages: [
      { name: "JavaScript", share: 0.4 }, { name: "Python", share: 0.3 },
      { name: "TypeScript", share: 0.2 }, { name: "Other", share: 0.1 },
    ],
  };
}

// ---------- themes ----------
const themes = {
  dark: {
    card: "#140A0B", border: "#2E1A1C", text: "#FBF3EC", muted: "#A98F8B",
    scale: ["#24100F", "#5A0D12", "#9A1218", "#E1141A", "#FF5A5E"],
    portrait: ["#24100F", "#3A0C10", "#5A0D12", "#7E1015", "#9A1218", "#E1141A", "#FF5A5E"],
    accent: "#E1141A", bright: "#FF5A5E", tile: "#1D0E10",
  },
  light: {
    card: "#FBF3EC", border: "#EAD3CC", text: "#1E0B0C", muted: "#7A5E5A",
    scale: ["#F1E2DD", "#F7C6BF", "#F08A80", "#E1141A", "#9A0B10"],
    portrait: ["#F1E2DD", "#F8D6D0", "#F7C6BF", "#F3A9A0", "#F08A80", "#E1141A", "#9A0B10"],
    accent: "#E1141A", bright: "#9A0B10", tile: "#F6EAE3",
  },
};

// Contribution count to a 0..4 level, close to GitHub's own shading.
function level(count) {
  if (count <= 0) return 0;
  if (count <= 2) return 1;
  if (count <= 5) return 2;
  if (count <= 9) return 3;
  return 4;
}

// ---------- fonts ----------
// JetBrains Mono (SIL Open Font License) is downloaded on first use and cached in profile/fonts/.
const FONT_BASE = "https://github.com/JetBrains/JetBrainsMono/raw/v2.304/fonts/ttf/";
async function loadFont(file) {
  const path = join(here, "fonts", file);
  if (await exists(path)) return readFile(path);
  const res = await fetch(FONT_BASE + file);
  if (!res.ok) throw new Error("Could not download " + file + ": " + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, buf);
  return buf;
}
const fontRegular = await loadFont("JetBrainsMono-Regular.ttf");
const fontBold = await loadFont("JetBrainsMono-Bold.ttf");

async function fontFaces(chars) {
  const text = [...new Set(chars)].join("");
  const [regular, bold] = await Promise.all([
    subsetFont(fontRegular, text, { targetFormat: "woff2" }),
    subsetFont(fontBold, text, { targetFormat: "woff2" }),
  ]);
  return [
    "@font-face{font-family:'JBM';font-weight:400;src:url(data:font/woff2;base64," + regular.toString("base64") + ") format('woff2');}",
    "@font-face{font-family:'JBM';font-weight:700;src:url(data:font/woff2;base64," + bold.toString("base64") + ") format('woff2');}",
  ].join("");
}

// ---------- animation ----------
// Every card loops: build, hold, clear, build again. Each element gets a class
// whose keyframes place its own entrance, because a delay would only apply to
// the first cycle. The resting state (no animation) is the finished card.
const LOOP = 12; // seconds
const BUILD_START = 0.02;
const BUILD_END = 0.30;
const CLEAR_START = 0.90;
const CLEAR_END = 0.97;
const BUCKETS = 28;

function pct(x) { return (x * 100).toFixed(2) + "%"; }

function animationCss(kind) {
  let css = "";
  for (let b = 0; b < BUCKETS; b++) {
    const t = BUCKETS === 1 ? 0 : b / (BUCKETS - 1);
    const s = BUILD_START + t * (BUILD_END - BUILD_START);
    const e = s + 0.035;
    const c = CLEAR_START + t * 0.03;
    const hidden = kind === "drop"
      ? "opacity:0;transform:translateY(-26px)"
      : kind === "flip"
        ? "opacity:0;transform:scaleX(0.1)"
        : kind === "fade"
          ? "opacity:0"
          : "opacity:0;transform:scale(0.2)";
    css += "@keyframes b" + b + "{0%," + pct(s) + "{" + hidden + "}" + pct(e) + "{opacity:1;transform:none}" +
      pct(c) + "{opacity:1;transform:none}" + pct(Math.min(c + 0.035, CLEAR_END + 0.02)) + ",100%{" + hidden + "}}";
    css += ".b" + b + "{animation:b" + b + " " + LOOP + "s ease-out infinite both;transform-box:fill-box;transform-origin:center}";
  }
  css += "@media (prefers-reduced-motion:reduce){[class^=b],[class*=\" b\"],.sweep,.grow,.draw{animation:none!important}}";
  return css;
}

function bucket(fraction) {
  const f = Math.max(0, Math.min(1, fraction));
  return "b" + Math.round(f * (BUCKETS - 1));
}

// ---------- helpers ----------
function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function text(x, y, value, opts = {}) {
  const { size = 20, fill = "#fff", weight = 400, anchor = "start", cls = "", spacing = 0, opacity } = opts;
  return "<text x=\"" + x + "\" y=\"" + y + "\" font-family=\"JBM\" font-size=\"" + size + "\" font-weight=\"" + weight +
    "\" fill=\"" + fill + "\" text-anchor=\"" + anchor + "\"" + (cls ? " class=\"" + cls + "\"" : "") +
    (spacing ? " letter-spacing=\"" + spacing + "\"" : "") + (opacity !== undefined ? " opacity=\"" + opacity + "\"" : "") +
    ">" + esc(value) + "</text>";
}

function square(x, y, size, fill, cls, rx) {
  return "<rect x=\"" + x.toFixed(1) + "\" y=\"" + y.toFixed(1) + "\" width=\"" + size.toFixed(1) + "\" height=\"" + size.toFixed(1) +
    "\" rx=\"" + (rx ?? Math.max(1.5, size * 0.18)).toFixed(1) + "\" fill=\"" + fill + "\"" + (cls ? " class=\"" + cls + "\"" : "") + "/>";
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrap(value, maxChars) {
  const words = String(value).split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if ((line + " " + word).trim().length > maxChars && line) { lines.push(line); line = word; }
    else line = (line + " " + word).trim();
  }
  if (line) lines.push(line);
  return lines;
}

async function svgDoc(width, height, theme, body, chars, kind, label, extraCss = "") {
  const t = themes[theme];
  const fonts = await fontFaces(chars + " ");
  return "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"" + width + "\" height=\"" + height + "\" viewBox=\"0 0 " + width + " " + height +
    "\" role=\"img\" aria-label=\"" + esc(label) + "\"><title>" + esc(label) + "</title><style>" + fonts +
    "text{font-family:'JBM',monospace}" + animationCss(kind) + extraCss + "</style>" +
    "<rect x=\"1\" y=\"1\" width=\"" + (width - 2) + "\" height=\"" + (height - 2) + "\" rx=\"18\" fill=\"" + t.card + "\" stroke=\"" + t.border + "\" stroke-width=\"2\"/>" +
    body + (sample && /\d/.test(label) ? "" : "") + "</svg>";
}

function cardTitle(theme, label, x = 36, y = 46) {
  const t = themes[theme];
  return square(x, y - 13, 14, t.accent, "", 3) + text(x + 26, y, label, { size: 20, fill: t.muted });
}

function sampleLabel(theme, width, height) {
  if (!sample) return "";
  const t = themes[theme];
  return text(width - 30, height - 22, "Sample data", { size: 16, fill: t.muted, anchor: "end" });
}

function shortHash(value) {
  return createHash("sha1").update(value).digest("hex").slice(0, 7);
}

// ---------- portrait ----------
async function portraitGrid() {
  const N = 40;
  const avatar = join(here, "avatar.jpg");
  if (await exists(avatar)) {
    const crop = config.portrait?.crop;
    let img = sharp(avatar);
    if (crop) img = img.extract(crop);
    const { data } = await img.resize(N, N, { kernel: "lanczos3", fit: "fill" }).greyscale().raw().toBuffer({ resolveWithObject: true });
    const lum = Array.from(data);
    const sorted = [...lum].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * (config.portrait?.lowPercentile ?? 0.03))];
    const hi = sorted[Math.floor(sorted.length * (config.portrait?.highPercentile ?? 0.97))];
    const grid = [];
    for (let y = 0; y < N; y++) {
      const row = [];
      for (let x = 0; x < N; x++) {
        const v = Math.max(0, Math.min(1, (lum[y * N + x] - lo) / (hi - lo || 1)));
        row.push(Math.round((1 - v) * 6));
      }
      grid.push(row);
    }
    return grid;
  }
  const saved = join(here, "portrait.json");
  if (await exists(saved)) return JSON.parse(await readFile(saved, "utf8"));
  return Array.from({ length: N }, () => Array(N).fill(0));
}

// ---------- pixel font, 5x7 ----------
const PIXEL = {
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
};

// ---------- icons ----------
const AWS_ICON = "<g fill=\"none\" stroke=\"CURRENT\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\">" +
  "<path d=\"M3.2 14.6c4.9 3.2 12.7 3.2 17.6 0\"/><path d=\"M18.6 13.4l2.6 1-1 2.6\"/>" +
  "<path d=\"M6.6 11.2l1.6-5 1.6 5M7.1 9.7h2.2\"/><path d=\"M11.4 6.2l1.1 5 1.2-3.6 1.2 3.6 1.1-5\"/><path d=\"M18.9 6.6c-.4-.4-1-.6-1.6-.6-.9 0-1.5.5-1.5 1.2 0 1.7 3.2.8 3.2 2.6 0 .8-.7 1.4-1.7 1.4-.7 0-1.3-.2-1.7-.7\"/></g>";
const LINKEDIN_ICON = "<g fill=\"CURRENT\"><rect x=\"2\" y=\"2\" width=\"20\" height=\"20\" rx=\"3\" fill=\"none\" stroke=\"CURRENT\" stroke-width=\"1.6\"/>" +
  "<circle cx=\"7.2\" cy=\"7.4\" r=\"1.4\"/><rect x=\"6\" y=\"10\" width=\"2.4\" height=\"7.6\"/><path d=\"M10.4 10h2.3v1.1c.5-.8 1.4-1.3 2.5-1.3 2 0 2.9 1.2 2.9 3.4v4.4h-2.4v-4c0-1.1-.4-1.8-1.4-1.8s-1.5.7-1.5 1.8v4h-2.4z\"/></g>";
const MAIL_ICON = "<g fill=\"none\" stroke=\"CURRENT\" stroke-width=\"1.7\" stroke-linejoin=\"round\"><rect x=\"2.5\" y=\"5\" width=\"19\" height=\"14\" rx=\"2\"/><path d=\"M3 6.5l9 6.5 9-6.5\"/></g>";

function iconMarkup(name, color) {
  if (name === "aws") return AWS_ICON.replace(/CURRENT/g, color);
  if (name === "linkedin") return LINKEDIN_ICON.replace(/CURRENT/g, color);
  if (name === "email") return MAIL_ICON.replace(/CURRENT/g, color);
  const key = "si" + name.charAt(0).toUpperCase() + name.slice(1);
  const icon = simpleIcons[key];
  if (!icon) {
    return "<g fill=\"none\" stroke=\"" + color + "\" stroke-width=\"1.7\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/></g>";
  }
  return "<path d=\"" + icon.path + "\" fill=\"" + color + "\"/>";
}

function iconColor(name, theme) {
  const t = themes[theme];
  if (name === "aws") return theme === "dark" ? "#FF9900" : "#C76E00";
  if (name === "linkedin") return "#0A66C2";
  if (name === "email") return t.accent;
  const key = "si" + name.charAt(0).toUpperCase() + name.slice(1);
  const icon = simpleIcons[key];
  if (!icon) return t.accent;
  // Very dark brand colours disappear on the dark card; use the light text colour instead.
  const hex = icon.hex;
  const lum = (parseInt(hex.slice(0, 2), 16) * 0.2126 + parseInt(hex.slice(2, 4), 16) * 0.7152 + parseInt(hex.slice(4, 6), 16) * 0.0722) / 255;
  if (theme === "dark" && lum < 0.22) return t.text;
  if (theme === "light" && lum > 0.8) return t.text;
  return "#" + hex;
}

// ---------- 1. header ----------
async function header(theme) {
  const t = themes[theme];
  const W = 1280, H = 420;
  const grid = await portraitGrid();
  let body = "";
  // Portrait panel
  const px = 30, py = 30, panel = 360;
  body += "<rect x=\"" + px + "\" y=\"" + py + "\" width=\"" + panel + "\" height=\"" + panel + "\" rx=\"14\" fill=\"" + t.tile + "\" stroke=\"" + t.border + "\"/>";
  const cell = 8.2, gap = 0.6;
  const size = cell - gap;
  const ox = px + (panel - 40 * cell) / 2, oy = py + (panel - 40 * cell) / 2;
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const s = grid[y][x];
      const frac = (x + y) / 78;
      body += square(ox + x * cell, oy + y * cell, size, t.portrait[s], bucket(frac), 1.6);
    }
  }

  // Name panel
  const nx = 420, ny = 30, nw = 830, nh = 360;
  body += "<rect x=\"" + nx + "\" y=\"" + ny + "\" width=\"" + nw + "\" height=\"" + nh + "\" rx=\"14\" fill=\"" + t.tile + "\" stroke=\"" + t.border + "\"/>";
  const name = config.headerName.toUpperCase();
  const letters = [...name].map((ch) => PIXEL[ch] || PIXEL[" "]);
  const cols = letters.length * 6 - 1;
  const rows = 7;
  const pitch = Math.min(30, Math.floor((nw - 80) / (cols + 4)), Math.floor((nh - 150) / (rows + 2)));
  const gridCols = cols + 4;
  const gridRows = rows + 2;
  const gx = nx + (nw - gridCols * pitch) / 2;
  const gy = ny + 34;
  const rnd = mulberry32(20261216);
  const lit = new Set();
  letters.forEach((glyph, li) => {
    glyph.forEach((rowStr, ry) => {
      [...rowStr].forEach((c, rx) => {
        if (c === "#") lit.add((ry + 1) + ":" + (li * 6 + rx + 2));
      });
    });
  });
  const nameCells = [];
  for (let y = 0; y < gridRows; y++) {
    for (let x = 0; x < gridCols; x++) {
      const r = rnd();
      const shade = r < 0.55 ? 0 : r < 0.75 ? 1 : r < 0.88 ? 2 : r < 0.96 ? 3 : 4;
      const cx = gx + x * pitch, cy = gy + y * pitch;
      const isLit = lit.has(y + ":" + x);
      const frac = (x + y) / (gridCols + gridRows);
      body += square(cx, cy, pitch - 4, t.scale[shade], bucket(frac * 0.5), 4);
      if (isLit) nameCells.push({ x: cx, y: cy, col: x });
    }
  }
  // Name squares light up from left to right, on top of the random graph.
  const maxCol = Math.max(...nameCells.map((c) => c.col));
  const minCol = Math.min(...nameCells.map((c) => c.col));
  let defs = "<defs><linearGradient id=\"sweep\" x1=\"0\" y1=\"0\" x2=\"1\" y2=\"0\"><stop offset=\"0\" stop-color=\"#FFFFFF\" stop-opacity=\"0\"/><stop offset=\"0.5\" stop-color=\"#FFFFFF\" stop-opacity=\"0.55\"/><stop offset=\"1\" stop-color=\"#FFFFFF\" stop-opacity=\"0\"/></linearGradient>" +
    "<clipPath id=\"nameclip\"><rect x=\"" + gx + "\" y=\"" + gy + "\" width=\"" + gridCols * pitch + "\" height=\"" + gridRows * pitch + "\"/></clipPath></defs>";
  let nameCss = "";
  nameCells.forEach((c, i) => {
    const f = (c.col - minCol) / Math.max(1, maxCol - minCol);
    const s = 0.20 + f * 0.16;
    nameCss += "@keyframes n" + i + "{0%," + pct(s) + "{opacity:0;transform:scale(0.4)} " + pct(s + 0.04) + "{opacity:1;transform:none} " +
      pct(CLEAR_START + 0.02) + "{opacity:1;transform:none} " + pct(CLEAR_END) + ",100%{opacity:0;transform:scale(0.4)}}" +
      ".n" + i + "{animation:n" + i + " " + LOOP + "s ease-out infinite both;transform-box:fill-box;transform-origin:center}";
    body += square(c.x, c.y, pitch - 4, t.scale[4], "n" + i, 4);
  });
  nameCss += "@keyframes sweep{0%,36%{transform:translateX(-260px);opacity:0}40%{opacity:1}62%{opacity:1}66%,100%{transform:translateX(" + (gridCols * pitch + 40) + "px);opacity:0}}.sweep{animation:sweep " + LOOP + "s ease-in-out infinite}";
  body = defs + body;
  body += "<g clip-path=\"url(#nameclip)\"><rect class=\"sweep\" x=\"" + (gx - 120) + "\" y=\"" + gy + "\" width=\"220\" height=\"" + gridRows * pitch + "\" fill=\"url(#sweep)\" transform=\"skewX(-12)\"/></g>";

  // Role and location
  const ty = gy + gridRows * pitch + 44;
  body += text(nx + 44, ty, config.role, { size: 24, fill: t.text, cls: bucket(0.8) });
  body += square(nx + 44, ty + 22, 12, t.accent, bucket(0.9), 3);
  body += text(nx + 66, ty + 34, config.location, { size: 20, fill: t.muted, cls: bucket(0.9) });

  const chars = config.role + config.location + "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ,.-";
  return svgDoc(W, H, theme, body, chars, "pop", config.fullName + ", " + config.role + ", " + config.location, nameCss);
}

// ---------- 2. about ----------
async function about(theme) {
  const t = themes[theme];
  const W = 1280;
  const entries = config.about;
  const lineH = 50;
  const H = 100 + entries.length * lineH + 20;
  let body = cardTitle(theme, "about  git log --graph");
  const top = 104;
  const gx = 58;
  // Branch line draws down as the commits appear.
  const lineTop = top - 8, lineBottom = top + (entries.length - 1) * lineH + 8;
  body += "<line class=\"draw\" x1=\"" + gx + "\" y1=\"" + lineTop + "\" x2=\"" + gx + "\" y2=\"" + lineBottom + "\" stroke=\"" + t.accent + "\" stroke-width=\"3\" stroke-linecap=\"round\"/>";
  const drawCss = "@keyframes draw{0%{stroke-dashoffset:" + (lineBottom - lineTop) + "}28%{stroke-dashoffset:0}" + pct(CLEAR_START) + "{stroke-dashoffset:0}" + pct(CLEAR_END) + ",100%{stroke-dashoffset:" + (lineBottom - lineTop) + "}}.draw{stroke-dasharray:" + (lineBottom - lineTop) + ";animation:draw " + LOOP + "s ease-out infinite}";
  entries.forEach((entry, i) => {
    const y = top + i * lineH;
    const cls = bucket(i / Math.max(1, entries.length - 1));
    const hash = shortHash(entry.message);
    body += "<g class=\"" + cls + "\">";
    body += "<circle cx=\"" + gx + "\" cy=\"" + (y - 7) + "\" r=\"9\" fill=\"" + t.card + "\" stroke=\"" + t.accent + "\" stroke-width=\"3\"/>";
    if (i === 0) body += "<circle cx=\"" + gx + "\" cy=\"" + (y - 7) + "\" r=\"4\" fill=\"" + t.accent + "\"/>";
    let x = gx + 34;
    body += text(x, y, hash, { size: 22, fill: t.muted });
    x += 7 * 13.3 + 14;
    if (i === 0) {
      body += text(x, y, "(HEAD -> main)", { size: 22, fill: t.bright, weight: 700 });
      x += 14 * 13.3 + 14;
    }
    body += text(x, y, entry.message, { size: 22, fill: t.text });
    body += text(W - 44, y, entry.date, { size: 20, fill: t.muted, anchor: "end" });
    body += "</g>";
  });
  const chars = entries.map((e) => e.message + e.date).join("") + "about git log --graph (HEAD -> main) 0123456789abcdef";
  return svgDoc(W, H, theme, body, chars, "fade", "About: " + entries.map((e) => e.message).join("; "), drawCss);
}

// ---------- 3. stack ----------
async function stack(theme) {
  const t = themes[theme];
  const W = 1280;
  const items = config.stack.slice(0, 16);
  const perRow = 8;
  const rows = Math.ceil(items.length / perRow);
  const tile = 124, gap = 18;
  const gridW = perRow * tile + (perRow - 1) * gap;
  const sx = (W - gridW) / 2;
  const sy = 84;
  const H = sy + rows * tile + (rows - 1) * gap + 36;
  let body = cardTitle(theme, "stack  ls ~/stack | wc -l  " + items.length);
  items.forEach((item, i) => {
    const col = i % perRow, row = Math.floor(i / perRow);
    const x = sx + col * (tile + gap), y = sy + row * (tile + gap);
    const cls = bucket(i / Math.max(1, items.length - 1));
    body += "<g class=\"" + cls + "\">";
    body += "<rect x=\"" + x + "\" y=\"" + y + "\" width=\"" + tile + "\" height=\"" + tile + "\" rx=\"14\" fill=\"" + t.tile + "\" stroke=\"" + t.border + "\"/>";
    const iconSize = 52;
    body += "<g transform=\"translate(" + (x + (tile - iconSize) / 2) + " " + (y + 20) + ") scale(" + (iconSize / 24) + ")\">" + iconMarkup(item.icon, iconColor(item.icon, theme)) + "</g>";
    body += text(x + tile / 2, y + tile - 18, item.name, { size: item.name.length > 12 ? 13 : 15, fill: t.text, anchor: "middle" });
    body += "</g>";
  });
  const chars = items.map((i) => i.name).join("") + "stack ls ~/stack | wc -l 0123456789";
  return svgDoc(W, H, theme, body, chars, "flip", "Stack: " + items.map((i) => i.name).join(", "));
}

// ---------- 4. stats ----------
async function statsCard(theme) {
  const t = themes[theme];
  const W = 630, H = 400;
  const values = [
    ["Commits", stats.commits], ["PRs", stats.pullRequests], ["Issues", stats.issues],
    ["Stars", stats.stars], ["Repos", stats.repos],
  ];
  let body = cardTitle(theme, "stats  git shortlog -s");
  const base = 330, maxH = 200, block = 14, gapY = 4;
  const maxBlocks = Math.floor(maxH / (block + gapY));
  const maxLog = Math.max(1, ...values.map(([, v]) => Math.log10((v || 0) + 1)));
  const colW = 100, startX = (W - colW * values.length) / 2;
  values.forEach(([label, value], i) => {
    const v = value || 0;
    const n = v === 0 ? 0 : Math.max(1, Math.round((Math.log10(v + 1) / maxLog) * maxBlocks));
    const cx = startX + i * colW + colW / 2;
    const bw = 56;
    for (let k = 0; k < n; k++) {
      const y = base - (k + 1) * (block + gapY);
      const shade = 1 + Math.min(3, Math.floor((k / Math.max(1, n - 1)) * 3.999));
      const order = (i * maxBlocks + (n - k)) / (values.length * maxBlocks);
      body += "<rect class=\"" + bucket(order * 0.9) + "\" x=\"" + (cx - bw / 2) + "\" y=\"" + y + "\" width=\"" + bw + "\" height=\"" + block + "\" rx=\"3\" fill=\"" + t.scale[shade] + "\"/>";
    }
    const topY = base - n * (block + gapY) - 14;
    body += text(cx, topY, String(v), { size: 26, fill: t.text, weight: 700, anchor: "middle", cls: bucket(0.85) });
    body += text(cx, base + 34, label, { size: 18, fill: t.muted, anchor: "middle" });
  });
  body += "<line x1=\"" + (startX - 6) + "\" y1=\"" + (base + 2) + "\" x2=\"" + (W - startX + 6) + "\" y2=\"" + (base + 2) + "\" stroke=\"" + t.border + "\" stroke-width=\"2\"/>";
  body += sampleLabel(theme, W, H);
  const chars = "stats git shortlog -s CommitsPRsIssuesStarsReposSample data0123456789";
  return svgDoc(W, H, theme, body, chars, "drop", "Stats: " + values.map(([l, v]) => v + " " + l.toLowerCase()).join(", "));
}

// ---------- 5. languages ----------
const LANG_COLORS_DARK = ["#FF5A5E", "#E1141A", "#9A1218", "#C2410C", "#F08A80", "#7A5E5A"];
const LANG_COLORS_LIGHT = ["#9A0B10", "#E1141A", "#F08A80", "#C2410C", "#F7C6BF", "#7A5E5A"];

function languageShares() {
  const langs = stats.languages || [];
  const top = langs.slice(0, 5).map((l) => ({ name: l.name, share: l.share }));
  const rest = langs.slice(5).reduce((s, l) => s + l.share, 0);
  if (rest > 0.0001) top.push({ name: "Other", share: rest });
  // 100 squares, largest remainder rounding.
  const raw = top.map((l) => l.share * 100);
  const counts = raw.map(Math.floor);
  let left = 100 - counts.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; k < order.length && left > 0; k++, left--) counts[order[k][1]]++;
  return top.map((l, i) => ({ ...l, count: counts[i] }));
}

async function languages(theme) {
  const t = themes[theme];
  const W = 630, H = 400;
  const colors = theme === "dark" ? LANG_COLORS_DARK : LANG_COLORS_LIGHT;
  const shares = languageShares();
  let body = cardTitle(theme, "languages  per 100 squares");
  const cell = 27, size = 22;
  const gx = 40, gy = 80;
  const owners = [];
  shares.forEach((l, i) => { for (let k = 0; k < l.count; k++) owners.push(i); });
  while (owners.length < 100) owners.push(shares.length - 1);
  for (let k = 0; k < 100; k++) {
    const col = k % 10, row = Math.floor(k / 10);
    body += square(gx + col * cell, gy + row * cell, size, colors[owners[k] % colors.length], bucket(k / 99), 4);
  }
  const lx = gx + 10 * cell + 18;
  shares.forEach((l, i) => {
    const y = gy + 16 + i * 44;
    body += square(lx, y - 15, 18, colors[i % colors.length], bucket(0.6), 4);
    body += text(lx + 28, y, l.name, { size: 16, fill: t.text, cls: bucket(0.6 + i * 0.05) });
    body += text(W - 32, y, (l.share * 100).toFixed(1) + "%", { size: 16, fill: t.muted, anchor: "end", cls: bucket(0.6 + i * 0.05) });
  });
  body += sampleLabel(theme, W, H);
  const chars = shares.map((l) => l.name).join("") + "languages per 100 squares Sample data0123456789.%";
  return svgDoc(W, H, theme, body, chars, "pop", "Languages: " + shares.map((l) => l.name + " " + (l.share * 100).toFixed(1) + "%").join(", "));
}

// ---------- 6. streak ----------
function streakInfo() {
  const days = stats.weeks.flat().slice().sort((a, b) => a.date.localeCompare(b.date));
  let longest = { len: 0, start: null, end: null };
  let run = 0, runStart = null;
  for (const d of days) {
    if (d.count > 0) {
      if (run === 0) runStart = d.date;
      run++;
      if (run > longest.len) longest = { len: run, start: runStart, end: d.date };
    } else run = 0;
  }
  // Current streak: consecutive active days ending today, or yesterday if today has none yet.
  let idx = days.length - 1;
  if (idx >= 0 && days[idx].count === 0) idx--;
  let current = 0, curStart = null, curEnd = null;
  while (idx >= 0 && days[idx].count > 0) {
    if (current === 0) curEnd = days[idx].date;
    current++; curStart = days[idx].date; idx--;
  }
  return { days, longest, current, curStart, curEnd, total: stats.totalContributions };
}

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00Z");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
function fmtMonth(iso) {
  const d = new Date(iso + "T00:00:00Z");
  return d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });
}

async function streak(theme) {
  const t = themes[theme];
  const W = 1280, H = 330;
  const info = streakInfo();
  const weeks = stats.weeks;
  let body = cardTitle(theme, "streak  git log --since=1.year");
  const cell = 15, size = 12;
  const gx = 70, gy = 96;
  let lastMonth = "";
  weeks.forEach((week, wi) => {
    const first = week[0];
    const m = fmtMonth(first.date);
    if (m !== lastMonth && first.date.slice(8) <= "07") {
      body += text(gx + wi * cell, gy - 12, m, { size: 14, fill: t.muted });
      lastMonth = m;
    } else if (m !== lastMonth) lastMonth = m;
    week.forEach((day) => {
      const inLongest = info.longest.len > 0 && day.date >= info.longest.start && day.date <= info.longest.end && day.count > 0;
      const x = gx + wi * cell, y = gy + day.weekday * cell;
      const frac = wi / Math.max(1, weeks.length - 1);
      body += square(x, y, size, t.scale[level(day.count)], bucket(frac * 0.6), 3);
      if (inLongest) {
        const span = Math.max(1, (new Date(info.longest.end) - new Date(info.longest.start)) / 86400000);
        const pos = (new Date(day.date) - new Date(info.longest.start)) / 86400000 / span;
        body += square(x - 1.5, y - 1.5, size + 3, "none", "lg" + Math.round(pos * 20), 4)
          .replace("fill=\"none\"", "fill=\"none\" stroke=\"" + t.text + "\" stroke-width=\"2\"");
      }
    });
  });
  ["Mon", "Wed", "Fri"].forEach((d, i) => {
    body += text(gx - 12, gy + (i * 2 + 1) * cell + 11, d, { size: 13, fill: t.muted, anchor: "end" });
  });
  // Longest streak squares get an outline that appears day by day.
  let css = "";
  for (let b = 0; b <= 20; b++) {
    const s = 0.34 + (b / 20) * 0.22;
    css += "@keyframes lg" + b + "{0%," + pct(s) + "{opacity:0}" + pct(s + 0.02) + "{opacity:1}" + pct(CLEAR_START + 0.02) + "{opacity:1}" + pct(CLEAR_END) + ",100%{opacity:0}}.lg" + b + "{animation:lg" + b + " " + LOOP + "s ease-out infinite both}";
  }

  const sx = gx + weeks.length * cell + 50;
  const rows = [
    ["Total contributions", String(info.total), fmtDate(info.days[0]?.date) + ", " + info.days[0]?.date.slice(0, 4) + " to " + fmtDate(info.days.at(-1)?.date) + ", " + info.days.at(-1)?.date.slice(0, 4)],
    ["Current streak", info.current + (info.current === 1 ? " day" : " days"), info.current ? fmtDate(info.curStart) + " to " + fmtDate(info.curEnd) : "No active streak"],
    ["Longest streak", info.longest.len + (info.longest.len === 1 ? " day" : " days"), info.longest.len ? fmtDate(info.longest.start) + " to " + fmtDate(info.longest.end) : ""],
  ];
  rows.forEach(([label, value, sub], i) => {
    const y = 96 + i * 76;
    body += text(sx, y, label, { size: 17, fill: t.muted, cls: bucket(0.6 + i * 0.1) });
    body += text(sx, y + 32, value, { size: 28, fill: i === 2 ? t.bright : t.text, weight: 700, cls: bucket(0.65 + i * 0.1) });
    body += text(sx, y + 52, sub, { size: 14, fill: t.muted, cls: bucket(0.65 + i * 0.1) });
  });
  body += sampleLabel(theme, W, H);
  const chars = rows.flat().join("") + "streak git log --since=1.year MonWedFri JanFebMarAprMayJunJulAugSepOctNovSample data0123456789,";
  return svgDoc(W, H, theme, body, chars, "pop", "Contributions: " + info.total + " in the last year, current streak " + info.current + " days, longest streak " + info.longest.len + " days", css);
}

// ---------- 7. projects ----------
const LANG_DOT = { Python: "#3572A5", TypeScript: "#3178C6", JavaScript: "#F1E05A", Go: "#00ADD8", HCL: "#844FBA", Shell: "#89E051" };

async function projectsHeading(theme) {
  const t = themes[theme];
  const W = 1280, H = 76;
  const body = cardTitle(theme, "projects  ls ~/projects", 36, 48);
  return svgDoc(W, H, theme, body, "projects ls ~/projects", "fade", "Projects");
}

async function project(theme, p, index) {
  const t = themes[theme];
  const W = 630, H = 230;
  let body = "<g class=\"" + bucket(0.1) + "\">";
  body += square(36, 34, 16, t.accent, "", 4);
  body += text(66, 49, p.name, { size: 26, fill: t.text, weight: 700 });
  body += "</g>";
  const lines = wrap(p.description, 52).slice(0, 3);
  lines.forEach((line, i) => {
    body += text(36, 96 + i * 30, line, { size: 19, fill: t.muted, cls: bucket(0.3 + i * 0.1) });
  });
  const y = H - 38;
  body += "<g class=\"" + bucket(0.7) + "\">";
  body += "<circle cx=\"45\" cy=\"" + (y - 6) + "\" r=\"8\" fill=\"" + (LANG_DOT[p.language] || t.accent) + "\"/>";
  body += text(62, y, p.language, { size: 17, fill: t.text });
  let x = 62 + p.language.length * 10.3 + 28;
  for (const tag of p.tags || []) {
    const w = tag.length * 9.4 + 22;
    body += "<rect x=\"" + x + "\" y=\"" + (y - 22) + "\" width=\"" + w + "\" height=\"30\" rx=\"8\" fill=\"" + t.tile + "\" stroke=\"" + t.border + "\"/>";
    body += text(x + w / 2, y, tag, { size: 15, fill: t.muted, anchor: "middle" });
    x += w + 10;
  }
  body += "</g>";
  const chars = p.name + p.description + p.language + (p.tags || []).join("");
  return svgDoc(W, H, theme, body, chars, "fade", p.name + ": " + p.description);
}

// ---------- 8. links ----------
async function linkButton(theme, link, index) {
  const t = themes[theme];
  const W = 300, H = 84;
  let body = "<g class=\"" + bucket(0.2) + "\">";
  const iconSize = 34;
  body += "<g transform=\"translate(34 " + (H - iconSize) / 2 + ") scale(" + iconSize / 24 + ")\">" + iconMarkup(link.icon, iconColor(link.icon, theme)) + "</g>";
  body += text(88, H / 2 + 9, link.name, { size: 24, fill: t.text, weight: 700 });
  body += "</g>";
  return svgDoc(W, H, theme, body, link.name, "fade", link.name);
}

// ---------- 9. footer ----------
async function footer(theme) {
  const t = themes[theme];
  const W = 1280, H = 120;
  let body = text(40, 70, "$ git push origin main", { size: 24, fill: t.text, cls: bucket(0) });
  const n = 28, cell = 14, size = 11;
  const bx = 470;
  for (let i = 0; i < n; i++) {
    body += square(bx + i * cell, 54, size, t.scale[1 + Math.min(3, Math.floor(i / (n / 4)))], bucket(0.1 + (i / n) * 0.75), 2.5);
  }
  body += text(W - 40, 70, "Everything up-to-date", { size: 24, fill: t.bright, anchor: "end", cls: bucket(0.95) });
  return svgDoc(W, H, theme, body, "$ git push origin main Everything up-to-date", "pop", "git push origin main. Everything up-to-date.");
}

// ---------- write ----------
await mkdir(cardsDir, { recursive: true });
const grid = await portraitGrid();
await writeFile(join(here, "portrait.json"), JSON.stringify(grid) + "\n");

const outputs = {};
for (const theme of ["dark", "light"]) {
  outputs["header-" + theme] = await header(theme);
  outputs["about-" + theme] = await about(theme);
  outputs["stack-" + theme] = await stack(theme);
  outputs["stats-" + theme] = await statsCard(theme);
  outputs["languages-" + theme] = await languages(theme);
  outputs["streak-" + theme] = await streak(theme);
  outputs["projects-" + theme] = await projectsHeading(theme);
  for (let i = 0; i < config.projects.length; i++) outputs["project-" + (i + 1) + "-" + theme] = await project(theme, config.projects[i], i);
  for (let i = 0; i < config.links.length; i++) outputs["link-" + (i + 1) + "-" + theme] = await linkButton(theme, config.links[i], i);
  outputs["footer-" + theme] = await footer(theme);
}
for (const [name, svg] of Object.entries(outputs)) {
  await writeFile(join(cardsDir, name + ".svg"), svg + "\n");
}

function picture(name, alt, width) {
  return "<picture>" +
    "<source media=\"(prefers-color-scheme: dark)\" srcset=\"./profile/cards/" + name + "-dark.svg\">" +
    "<source media=\"(prefers-color-scheme: light)\" srcset=\"./profile/cards/" + name + "-light.svg\">" +
    "<img src=\"./profile/cards/" + name + "-dark.svg\" width=\"" + width + "\" alt=\"" + esc(alt) + "\">" +
    "</picture>";
}

const info = streakInfo();
let readme = "";
readme += "<div align=\"center\">\n\n";
readme += picture("header", config.fullName + ", " + config.role + ", " + config.location, "100%") + "\n";
readme += picture("about", "About: " + config.about.map((e) => e.message).join("; "), "100%") + "\n";
readme += picture("stack", "Stack: " + config.stack.map((s) => s.name).join(", "), "100%") + "\n";
readme += picture("stats", "GitHub stats: " + stats.commits + " commits, " + stats.pullRequests + (stats.pullRequests === 1 ? " pull request, " : " pull requests, ") + stats.issues + " issues, " + stats.stars + " stars, " + stats.repos + " repositories", "49%") + "\n";
readme += picture("languages", "Languages used across public repositories", "49%") + "\n";
readme += picture("streak", "Contribution graph for the last year: " + info.total + " contributions, longest streak " + info.longest.len + " days", "100%") + "\n";
readme += picture("projects", "Projects", "100%") + "\n";
config.projects.forEach((p, i) => {
  readme += "<a href=\"" + p.url + "\">" + picture("project-" + (i + 1), p.name + ": " + p.description, "49%") + "</a>\n";
});
readme += "\n";
const linkWidth = config.links.length >= 4 ? "23%" : Math.floor(96 / config.links.length) + "%";
config.links.forEach((l, i) => {
  readme += "<a href=\"" + l.url + "\">" + picture("link-" + (i + 1), l.name, linkWidth) + "</a>\n";
});
readme += picture("footer", "git push origin main. Everything up-to-date.", "100%") + "\n\n";
readme += "</div>\n";
await writeFile(join(root, "README.md"), readme);

const s = streakInfo();
console.log("Rendered " + Object.keys(outputs).length + " cards" + (sample ? " with sample data" : "") +
  ". Contributions: " + s.total + ", current streak: " + s.current + ", longest streak: " + s.longest.len + ".");
