/**
 * Keeps a small, fast copy of every cover in public/covers.
 *
 * The covers in books.ts live on other people's servers: some take seconds to
 * answer, others are far larger than a spine needs. This saves two WebP sizes
 * of each, plus the spine colours read from it, and lists them by source URL in
 * src/data/coverAssets.json. Change a book's cover and its entry simply stops
 * matching: the site uses the original until this runs again.
 *
 *   npm run covers
 */
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "covers");
const manifestPath = join(root, "src", "data", "coverAssets.json");
const CONCURRENT = 6;

async function loadBooks() {
  const source = await readFile(join(root, "src", "data", "books.ts"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return (await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`)).books;
}

const hex = (...rgb) =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** Same reading as sampleSpinePaletteFromCover in BookSpine.tsx: edge colour plus an accent. */
async function readPalette(buffer) {
  const { data, info } = await sharp(buffer)
    .resize({ width: 120 })
    .flatten({ background: "#ffffff" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const at = (x, y) => {
    const i = (y * width + x) * channels;
    return [data[i], data[i + 1], data[i + 2]];
  };

  const edge = [0, 0, 0];
  let count = 0;
  let band = "#7c5f48";
  let best = -1;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width * 0.08; x += 2) {
      at(x, y).forEach((v, i) => (edge[i] += v));
      count++;
    }
    for (let x = Math.floor(width * 0.12); x < width * 0.76; x += 2) {
      const [r, g, b] = at(x, y);
      const max = Math.max(r, g, b);
      const sat = max === 0 ? 0 : (max - Math.min(r, g, b)) / max;
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      const score = sat * 1.8 + (1 - Math.abs(lum - 0.55)) * 0.65;
      if (score > best) {
        best = score;
        band = hex(r, g, b);
      }
    }
  }
  return { spine: hex(...edge.map((v) => v / count)), band };
}

async function download(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    } catch {
      // Slow host: try again.
    }
  }
  return null;
}

const previous = existsSync(manifestPath) ? JSON.parse(await readFile(manifestPath, "utf8")) : {};
const books = (await loadBooks()).filter((book) => book.cover?.startsWith("https://"));
const manifest = {};
const failed = [];
await mkdir(outDir, { recursive: true });

async function process(book) {
  const known = previous[book.cover];
  if (known && existsSync(join(root, "public", known.small)) && existsSync(join(root, "public", known.large))) {
    manifest[book.cover] = known;
    return;
  }
  const original = await download(book.cover);
  if (!original) {
    failed.push(book.title);
    return;
  }
  const name = `${book.id}.${createHash("sha256").update(original).digest("hex").slice(0, 8)}`;
  const save = (suffix, height, quality) =>
    sharp(original)
      .resize({ height, withoutEnlargement: true })
      .webp({ quality, effort: 6 })
      .toFile(join(outDir, `${name}${suffix}.webp`));
  const [, , palette] = await Promise.all([
    save("", 400, 74),
    save("-large", 960, 80),
    readPalette(original),
  ]);
  manifest[book.cover] = {
    small: `/covers/${name}.webp`,
    large: `/covers/${name}-large.webp`,
    ...palette,
  };
}

const queue = [...books];
await Promise.all(
  Array.from({ length: CONCURRENT }, async () => {
    for (let book = queue.shift(); book; book = queue.shift()) await process(book);
  }),
);

const sorted = Object.fromEntries(
  books.filter((b) => manifest[b.cover]).map((b) => [b.cover, manifest[b.cover]]),
);
await writeFile(manifestPath, `${JSON.stringify(sorted, null, 2)}\n`);

// Drop copies no book uses any more.
const used = new Set(Object.values(sorted).flatMap((e) => [e.small, e.large]));
for (const file of await readdir(outDir)) {
  if (file.endsWith(".webp") && !used.has(`/covers/${file}`)) await unlink(join(outDir, file));
}

console.log(`${Object.keys(sorted).length} of ${books.length} covers ready.`);
if (failed.length) console.log(`Could not download: ${failed.join(", ")}. The site uses the originals.`);
