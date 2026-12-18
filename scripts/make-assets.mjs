#!/usr/bin/env node
// Brand art. Until the owner sends files, everything is drawn from the OBLUM lettering in src/config/letters.ts.
//   node scripts/make-assets.mjs                 public/brand/*.webp from the drawn mark (kept if present; --redraw replaces them),
//                                                then the favicon set and the share image; prints OG_V for src/lib/seo.ts
//   node scripts/make-assets.mjs --from <dir>    first converts the owner's originals (never edited): <dir>/OBLUM.png, the mark on
//                                                a transparent ground, and <dir>/OBLUM.jpg, the square logo
import sharp from "sharp";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const p = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url));
mkdirSync(p("public/brand"), { recursive: true });
const src = readFileSync(p("src/config/letters.ts"), "utf8");
const MARK = src.match(/path: "([^"]+)"/)[1];
const glyph = Object.fromEntries([...src.matchAll(/^const ([A-Z]) = "([^"]+)"/gm)].map((m) => [m[1], m[2]]));
const LETTERS = [...src.matchAll(/\{ x: (\d+), d: ([A-Z]) \}/g)].map((m) => ({ x: Number(m[1]), d: glyph[m[2]] }));

// The light wall of the site, as soft ellipses with a thin tube in each.
const tube = (x, y, w, warm, k = 1) => {
  const c = warm ? "#e9a06c" : "#8fb0e6";
  const t = warm ? "#ffdcc2" : "#e0ebff";
  return `<g filter="url(#b${k})"><rect x="${x}" y="${y - 64 * k}" width="${w}" height="${128 * k}" rx="${20 * k}" fill="${c}" opacity=".62"/></g><g filter="url(#s${k})"><rect x="${x}" y="${y - 12 * k}" width="${w}" height="${24 * k}" fill="${c}" opacity=".8"/></g><rect x="${x}" y="${y - 1.5 * k}" width="${w}" height="${3 * k}" fill="${t}"/>`;
};
const blur = (k) => `<filter id="b${k}" x="-60%" y="-160%" width="220%" height="420%"><feGaussianBlur stdDeviation="${46 * k}"/></filter><filter id="s${k}" x="-30%" y="-300%" width="160%" height="700%"><feGaussianBlur stdDeviation="${14 * k}"/></filter>`;
const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs>${blur(2)}</defs><rect width="1024" height="1024" fill="#101113"/>${tube(-60, 230, 620, false, 2)}${tube(520, 800, 640, true, 2)}<rect width="1024" height="1024" fill="#0b0c0e" opacity=".42"/><g transform="translate(192 192) scale(6.4)"><path d="${MARK}" fill="#fff" fill-rule="evenodd"/></g></svg>`;

const at = process.argv.indexOf("--from");
if (at > 0) {
  const from = process.argv[at + 1];
  await sharp(`${from}/OBLUM.png`).ensureAlpha().trim({ threshold: 1 }).resize({ height: 1024 }).webp({ quality: 92, alphaQuality: 100 }).toFile(p("public/brand/oblum-mark.webp"));
  await sharp(`${from}/OBLUM.jpg`).resize(1024, 1024).webp({ quality: 90 }).toFile(p("public/brand/oblum-logo.webp"));
  console.log("public/brand written from the owner's files");
} else if (!existsSync(p("public/brand/oblum-logo.webp")) || process.argv.includes("--redraw")) {
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 100 100"><path d="${MARK}" fill="#fff" fill-rule="evenodd"/></svg>`)).webp({ quality: 92, alphaQuality: 100 }).toFile(p("public/brand/oblum-mark.webp"));
  await sharp(Buffer.from(tile)).webp({ quality: 92 }).toFile(p("public/brand/oblum-logo.webp"));
  console.log("public/brand drawn from the lettering");
}

const logo = readFileSync(p("public/brand/oblum-logo.webp"));
const { width: W } = await sharp(logo).metadata();
const crop = (keep) => {
  const side = Math.round(W * keep);
  const off = Math.round((W - side) / 2);
  return sharp(logo).extract({ left: off, top: off, width: side, height: side });
};
await crop(0.82).resize(192, 192).png().toFile(p("src/app/icon.png"));
await crop(0.82).resize(180, 180).png().toFile(p("src/app/apple-icon.png"));

// favicon.ico with 16, 32 and 48 px PNG images. Small sizes are cropped tight so the ring fills the square.
const sizes = [16, 32, 48];
const tight = await crop(0.68).png().toBuffer();
const pngs = await Promise.all(sizes.map((s) => sharp(tight).resize(s, s, { kernel: "lanczos3" }).sharpen({ sigma: 0.6 }).ensureAlpha().png().toBuffer()));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
sizes.forEach((s, i) => {
  const o = 6 + 16 * i;
  head.writeUInt8(s, o);
  head.writeUInt8(s, o + 1);
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(pngs[i].length, o + 8);
  head.writeUInt32LE(offset, o + 12);
  offset += pngs[i].length;
});
writeFileSync(p("src/app/favicon.ico"), Buffer.concat([head, ...pngs]));

// Share image, 1200x630: the light wall and the lettering in shadow on it, with the headline below. No numbers.
const word = LETTERS.map((l) => `<path transform="translate(${l.x} 0)" d="${l.d}" fill-rule="evenodd"/>`).join("");
const og = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><defs>${blur(1)}<clipPath id="f"><rect x="14" y="14" width="1172" height="470" rx="26"/></clipPath><filter id="sh" x="-10%" y="-40%" width="120%" height="180%"><feGaussianBlur stdDeviation="3"/></filter></defs>
<rect width="1200" height="630" fill="#161616"/><g clip-path="url(#f)"><rect x="14" y="14" width="1172" height="470" fill="#111214"/>${tube(180, 120, 300, false)}${tube(640, 70, 330, true)}${tube(880, 190, 260, false)}${tube(420, 400, 330, false)}${tube(70, 350, 220, true)}${tube(860, 420, 260, true)}
<g transform="translate(275 190) scale(1.26)" fill="#050506"><g opacity=".5" filter="url(#sh)" transform="translate(2 5)">${word}</g>${word}</g></g>
<rect x="14" y="14" width="1172" height="470" rx="26" fill="none" stroke="#fff" stroke-opacity=".16"/>
<text x="46" y="568" font-family="Times New Roman, Georgia, serif" font-size="54" fill="#fff">Trade from a <tspan font-style="italic">Private Balance</tspan></text>
<g transform="translate(1082 528) scale(.62)"><path d="${MARK}" fill="#fff" fill-rule="evenodd"/></g></svg>`;
await sharp(Buffer.from(og)).jpeg({ quality: 90 }).toFile(p("src/app/opengraph-image.jpg"));
const v = createHash("sha256").update(readFileSync(p("src/app/opengraph-image.jpg"))).digest("hex").slice(0, 8);
console.log(`assets written; OG_V = "${v}"`);
