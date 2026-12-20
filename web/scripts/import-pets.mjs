#!/usr/bin/env node
// Imports desktop pets from a checkout of github.com/legeling/awesome-codex-pet into
// web/public/pets/ and regenerates the catalog the Pet page reads
// (src/lib/pet/catalog.json) plus the attribution notice served next to the sprites.
//
// The whole upstream gallery is ~760 MB and every byte under public/ is embedded in the
// ORCUS binary, so pets are re-encoded (WebP q80, alpha kept lossless: ~2 MB → ~0.55 MB
// each, indistinguishable at display size) and only a curated set is bundled by default.
//
// Usage: npm run pets:import -- --source <path-to-awesome-codex-pet> [selection] [options]
//
// Selection (a union):
//   --preset default       bundled set: readme-featured + the 20 most installed + the most
//                          installed v2 pets until 12 v2 pets are included
//   --featured             every pet in readme-featured.json
//   --top <N>              the N most installed pets (web/public/stats.json)
//   --top-v2 <N>           the N most installed v2 pets (16 look directions)
//   --category <name>      every pet of one primary_category, e.g. "Animals"
//   --pets <id,id,...>     explicit pet ids
//   --all                  every pet in the checkout
// Options:
//   --include-restricted   also take pets whose license is personal-use only, unknown or
//                          requires permission; they are skipped by default and listed
//   --quality <1-100>      WebP quality of the re-encoded sheet (default 80)
//   --original             copy spritesheet.webp byte for byte instead of re-encoding
//   --prune                remove already-imported pets that the selection does not include
//   --dry-run              report what would change without writing
//
// Without --prune an import only adds: pets bundled earlier stay in place.
// Re-encoding needs sharp. It is an optional dependency of Next.js and usually present;
// without it the original bytes are copied and the catalog records that.

// biome-ignore-all lint/suspicious/noUnnecessaryConditions: Biome infers the options object from its literal defaults and does not see the assignments inside the argument loop, so every check of an option reads as constant to it.

import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const petsDir = join(webRoot, "public", "pets");
const catalogFile = join(webRoot, "src", "lib", "pet", "catalog.json");
const licenseFile = join(petsDir, "LICENSE.txt");

const DEFAULT_QUALITY = 80;
const PRESET_TOP = 20;
const PRESET_V2 = 12;

const UPSTREAM = "https://github.com/legeling/awesome-codex-pet";

// Sheet geometry of the Codex pet contract: 8 columns of 192x208 cells, 9 animation rows
// for v1 and two more look-direction rows for v2.
const SHEET_WIDTH = 1536;
const SHEET_HEIGHT = { 1: 1872, 2: 2288 };

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");

function usage(hint) {
  if (hint) console.error(hint);
  console.error("See the header of scripts/import-pets.mjs for usage.");
  process.exit(2);
}

/**
 * @typedef {object} Options
 * @property {string} source Absolute path of the awesome-codex-pet checkout.
 * @property {string} preset Name of a selection preset; empty when none was asked for.
 * @property {boolean} featured
 * @property {number} top
 * @property {number} topV2
 * @property {string} category
 * @property {string[]} pets
 * @property {boolean} all
 * @property {boolean} includeRestricted
 * @property {number} quality
 * @property {boolean} original
 * @property {boolean} prune
 * @property {boolean} dryRun
 */

/** @returns {Options} */
function defaultOptions() {
  return {
    source: "",
    preset: "",
    featured: false,
    top: 0,
    topV2: 0,
    category: "",
    pets: [],
    all: false,
    includeRestricted: false,
    quality: DEFAULT_QUALITY,
    original: false,
    prune: false,
    dryRun: false,
  };
}

/**
 * @param {string[]} argv
 * @returns {Options}
 */
function parseArgs(argv) {
  const options = defaultOptions();
  const needsValue = new Set(["--source", "--preset", "--top", "--top-v2", "--category", "--pets", "--quality"]);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (
      !needsValue.has(arg) &&
      !["--featured", "--all", "--include-restricted", "--original", "--prune", "--dry-run"].includes(arg)
    ) {
      usage(`Unknown argument: ${arg}`);
    }
    const value = needsValue.has(arg) ? argv[++i] : "";
    if (needsValue.has(arg) && value === undefined) usage(`${arg} needs a value`);
    switch (arg) {
      case "--source":
        options.source = resolve(value);
        break;
      case "--preset":
        options.preset = value;
        break;
      case "--featured":
        options.featured = true;
        break;
      case "--top":
        options.top = Number.parseInt(value, 10);
        break;
      case "--top-v2":
        options.topV2 = Number.parseInt(value, 10);
        break;
      case "--category":
        options.category = value;
        break;
      case "--pets":
        options.pets.push(
          ...value
            .split(",")
            .map((id) => id.trim())
            .filter(Boolean),
        );
        break;
      case "--all":
        options.all = true;
        break;
      case "--include-restricted":
        options.includeRestricted = true;
        break;
      case "--quality":
        options.quality = Number.parseInt(value, 10);
        break;
      case "--original":
        options.original = true;
        break;
      case "--prune":
        options.prune = true;
        break;
      case "--dry-run":
        options.dryRun = true;
        break;
      default:
    }
  }
  if (!options.source) usage("--source <path-to-awesome-codex-pet> is required");
  if (options.preset && options.preset !== "default") usage(`Unknown preset: ${options.preset}`);
  if (options.original && options.quality !== DEFAULT_QUALITY) usage("--original and --quality exclude each other");
  if (!options.original && !(options.quality >= 1 && options.quality <= 100)) {
    usage("--quality must be between 1 and 100");
  }
  const selectsNothing =
    !options.preset &&
    !options.featured &&
    !options.top &&
    !options.topV2 &&
    !options.category &&
    !options.pets.length &&
    !options.all;
  if (selectsNothing) {
    usage("Choose pets with --preset default, --featured, --top, --top-v2, --category, --pets or --all");
  }
  return options;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (fallback !== undefined && error.code === "ENOENT") return fallback;
    throw new Error(`${relative(webRoot, file)}: ${error.message}`);
  }
}

/** Canvas size of a WebP file, read from its VP8 / VP8L / VP8X header chunk. */
export function webpSize(buffer) {
  // 12 bytes of RIFF/WEBP header plus the 8 bytes of the first chunk header.
  if (buffer.length < 20 || buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WEBP") {
    throw new Error("not a WebP file");
  }
  for (let offset = 12; offset + 8 <= buffer.length; ) {
    const kind = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const data = offset + 8;
    if (kind === "VP8X") {
      return { width: 1 + buffer.readUIntLE(data + 4, 3), height: 1 + buffer.readUIntLE(data + 7, 3) };
    }
    if (kind === "VP8 ") {
      return { width: buffer.readUInt16LE(data + 6) & 0x3fff, height: buffer.readUInt16LE(data + 8) & 0x3fff };
    }
    if (kind === "VP8L") {
      const bits = buffer.readUInt32LE(data + 1);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
    }
    offset = data + size + (size & 1);
  }
  throw new Error("WebP file without an image chunk");
}

// License texts are free-form. Only texts that plainly allow (re)use get bundled: an open
// license (CC BY, MIT, ...), or a "non-commercial use only" statement without further
// limits. Anything personal-use only, unknown or permission-gated is "restricted".
export function classifyLicense(text) {
  const s = String(text ?? "").toLowerCase();
  if (/\bcc[- ]by|\bmit\b|\bcc0\b|public domain/.test(s)) return "open";
  if (
    /personal|unknown license|requires? permission|no explicit .{0,60}redistribution|redistribution (?:is )?not|not (?:be )?(?:authorized|permitted|allowed)|gallery display and personal/.test(
      s,
    )
  ) {
    return "restricted";
  }
  if (/non-?commercial|仅限非商业|禁止商用/.test(s)) return "noncommercial";
  return "unclear";
}

/** Reads every pet of the checkout plus the ranking used to pick the popular ones. */
async function loadSource(root) {
  const petsDir = join(root, "pets");
  const stats = await readJson(join(root, "web", "public", "stats.json"), {});
  const featured = await readJson(join(root, "readme-featured.json"), { pets: [] });
  const pets = new Map();
  for (const id of (await readdir(petsDir)).sort()) {
    const dir = join(petsDir, id);
    if (!(await stat(dir)).isDirectory()) continue;
    try {
      const submission = await readJson(join(dir, "submission.json"));
      const manifest = await readJson(join(dir, "pet.json"));
      if (manifest.id && manifest.id !== id) throw new Error(`pet.json id "${manifest.id}" differs from the folder`);
      if (!submission.name) throw new Error("submission.json has no name");
      pets.set(id, {
        id,
        submission,
        sourceSha256: sha256(await readFile(join(dir, "spritesheet.webp"))),
        version: manifest.spriteVersionNumber === 2 ? 2 : 1,
        installs: stats.pets?.[id]?.installs ?? 0,
        likes: stats.pets?.[id]?.likes ?? 0,
      });
    } catch (error) {
      console.warn(`skip ${id}: ${error.message}`);
    }
  }
  return { root, pets, featured: featured.pets ?? [] };
}

function selectPets(source, options) {
  const byPopularity = (a, b) => b.installs - a.installs || b.likes - a.likes || a.id.localeCompare(b.id);
  const isRestricted = (pet) => {
    const licenseClass = classifyLicense(pet.submission.license);
    return licenseClass === "restricted" || licenseClass === "unclear";
  };
  // The license filter comes first, so no selector and no popularity cut (--top, the v2
  // top-up) can reach a pet that must not be bundled.
  const every = [...source.pets.values()].sort(byPopularity);
  const ranked = every.filter((pet) => options.includeRestricted || !isRestricted(pet));
  const importable = new Set(ranked.map((pet) => pet.id));
  const chosen = new Set();
  const take = (list) => {
    for (const pet of list) chosen.add(pet.id);
  };
  const byId = new Map(source.pets);

  if (options.all) take(ranked);
  if (options.featured || options.preset) {
    for (const id of source.featured) {
      if (!byId.has(id)) console.warn(`featured pet not found in the checkout: ${id}`);
      else if (importable.has(id)) chosen.add(id);
    }
  }
  if (options.top || options.preset) take(ranked.slice(0, options.top || PRESET_TOP));
  if (options.category) {
    take(ranked.filter((pet) => pet.submission.primary_category.toLowerCase() === options.category.toLowerCase()));
  }
  for (const id of options.pets) {
    if (!byId.has(id)) console.warn(`pet not found in the checkout: ${id}`);
    else if (importable.has(id)) chosen.add(id);
  }
  const v2 = ranked.filter((pet) => pet.version === 2);
  // --top-v2 takes the N best v2 pets; the preset only tops v2 up to PRESET_V2 pets in total.
  if (options.topV2) take(v2.slice(0, options.topV2));
  else if (options.preset) {
    let have = v2.filter((pet) => chosen.has(pet.id)).length;
    for (const pet of v2) {
      if (have >= PRESET_V2) break;
      if (!chosen.has(pet.id)) have += 1;
      chosen.add(pet.id);
    }
  }

  // Restricted pets a selector would have taken, listed so a gap in a ranking is explainable.
  const skipped = [];
  if (!options.includeRestricted) {
    const inCategory = (pet) => pet.submission.primary_category.toLowerCase() === options.category.toLowerCase();
    const wouldTake = new Set(options.pets);
    if (options.all) for (const pet of every) wouldTake.add(pet.id);
    if (options.featured || options.preset) for (const id of source.featured) wouldTake.add(id);
    if (options.top || options.preset) {
      for (const pet of every.slice(0, options.top || PRESET_TOP)) wouldTake.add(pet.id);
    }
    if (options.topV2) {
      for (const pet of every.filter((pet) => pet.version === 2).slice(0, options.topV2)) wouldTake.add(pet.id);
    }
    if (options.category) for (const pet of every) if (inCategory(pet)) wouldTake.add(pet.id);
    for (const pet of every) {
      if (wouldTake.has(pet.id) && isRestricted(pet)) {
        skipped.push({ pet, licenseClass: classifyLicense(pet.submission.license) });
      }
    }
  }
  return { selected: every.filter((pet) => chosen.has(pet.id)), skipped };
}

async function loadSharp() {
  try {
    // biome-ignore lint/correctness/noUndeclaredDependencies: sharp is an optional dependency of Next.js; the import is only used when it happens to be installed.
    return (await import("sharp")).default;
  } catch {
    return null;
  }
}

function toCatalogEntry(pet, sheet, encoded) {
  const s = pet.submission;
  return {
    id: pet.id,
    name: s.localized_names?.en || s.name,
    nameZh: s.localized_names?.zh || null,
    fallbackName: s.name,
    author: s.author || s.author_handle || "",
    authorUrl: s.author_url || "",
    category: s.primary_category || "Others",
    description: s.description || "",
    version: pet.version,
    license: s.license || "",
    attribution: s.attribution || "",
    sourceUrl: `${UPSTREAM}/tree/main/pets/${pet.id}`,
    installs: pet.installs,
    encoded,
    bytes: sheet.length,
    sha256: sha256(sheet),
    sourceSha256: pet.sourceSha256,
  };
}

function licenseNotice(entries) {
  const lines = [
    "Desktop pet spritesheets bundled with ORCUS",
    "",
    `Source: ${UPSTREAM} by Lingxiaotian and contributors (repository code: MIT).`,
    "Each pet keeps the license and attribution its author gave it. Unless a pet says",
    "otherwise its artwork is licensed CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/):",
    "share and adapt with attribution for non-commercial purposes only.",
    'Files marked "original" are byte-identical to upstream; the others were re-encoded for size',
    "(full resolution, lossless alpha, WebP at the quality shown). Character rights remain",
    "with their respective owners.",
    "",
  ];
  for (const e of entries) {
    lines.push(
      `${e.id}`,
      `  ${e.name}${e.nameZh ? ` / ${e.nameZh}` : ""} by ${e.author}${e.authorUrl ? ` (${e.authorUrl})` : ""}`,
      `  ${e.sourceUrl}`,
      `  License: ${e.license}`,
    );
    if (e.attribution) lines.push(`  Attribution: ${e.attribution}`);
    lines.push(`  File: spritesheet.webp (${e.encoded})`, "");
  }
  return lines.join("\n");
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const source = await loadSource(options.source);
  const { selected, skipped } = selectPets(source, options);
  if (!selected.length) {
    console.error("No pet selected; nothing to import.");
    process.exit(1);
  }

  const sharp = options.original ? null : await loadSharp();
  if (!options.original && !sharp) {
    console.warn("sharp is not installed: spritesheets are copied unmodified (~2 MB each).");
  }
  const encodedTag = options.original || !sharp ? "original" : `webp-q${options.quality}`;

  const previous = await readJson(catalogFile, []);
  const previousById = new Map((Array.isArray(previous) ? previous : []).map((entry) => [entry.id, entry]));
  const entries = [];
  const report = { added: [], updated: [], unchanged: [], removed: [], stale: [] };

  for (const pet of selected) {
    const before = previousById.get(pet.id);
    const target = join(petsDir, pet.id, "spritesheet.webp");
    // An import is a no-op when the upstream sheet, the encoding and the bundled file all agree.
    let current = null;
    try {
      current = await readFile(target);
    } catch {
      // not imported yet
    }
    if (
      before?.encoded === encodedTag &&
      before.sourceSha256 === pet.sourceSha256 &&
      current?.length === before.bytes &&
      sha256(current) === before.sha256 &&
      webpSize(current).height === SHEET_HEIGHT[before.version]
    ) {
      entries.push(toCatalogEntry(pet, current, encodedTag));
      report.unchanged.push(pet.id);
      continue;
    }

    let sheet = pet.sheet;
    let encoded = "original";
    if (sharp) {
      const file = join(source.root, "pets", pet.id, "spritesheet.webp");
      sheet = await sharp(file).webp({ quality: options.quality, effort: 6, smartSubsample: true }).toBuffer();
      encoded = encodedTag;
    }
    const { width, height } = webpSize(sheet);
    if (width !== SHEET_WIDTH || height !== SHEET_HEIGHT[pet.version]) {
      throw new Error(`${pet.id}: ${width}x${height} sheet does not match the v${pet.version} contract`);
    }
    entries.push(toCatalogEntry(pet, sheet, encoded));
    report[before ? "updated" : "added"].push(pet.id);
    if (!options.dryRun) {
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, sheet);
    }
  }

  // Pets bundled earlier that this run did not select stay, unless --prune drops them.
  const imported = new Set(entries.map((entry) => entry.id));
  for (const [id, before] of previousById) {
    if (imported.has(id)) continue;
    const exists = await stat(join(petsDir, id, "spritesheet.webp")).then(
      () => true,
      () => false,
    );
    if (!exists) {
      report.stale.push(id);
    } else if (options.prune) {
      report.removed.push(id);
      if (!options.dryRun) await rm(join(petsDir, id), { recursive: true, force: true });
    } else {
      entries.push(before);
    }
  }

  entries.sort((a, b) => a.id.localeCompare(b.id));
  if (!options.dryRun) {
    await writeFile(catalogFile, `${JSON.stringify(entries, null, 2)}\n`);
    await writeFile(licenseFile, licenseNotice(entries));
  }
  for (const [action, ids] of Object.entries(report)) {
    for (const id of ids) console.log(`${action.padEnd(10)}${id}`);
  }
  for (const { pet, licenseClass } of skipped) {
    console.warn(`skipped ${pet.id}: ${licenseClass} license — ${pet.submission.license.slice(0, 90)}`);
  }
  const total = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  console.log(
    `${options.dryRun ? "dry run: " : ""}${entries.length} pets in the catalog, ${(total / 1048576).toFixed(1)} MB of spritesheets, ${skipped.length} skipped.`,
  );
  if (skipped.length) console.log("Pass --include-restricted to bundle the skipped pets as well.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
