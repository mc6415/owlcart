// Box art from the libretro thumbnail collection (the one RetroArch uses),
// for the build scripts. It's sorted by system and named after the same
// No-Intro / Redump file names as Minerva's listings, so a match is the right
// game on the right platform: unlike SteamGridDB, which has one entry per game
// across every platform and can hand back, say, the GBA box for an Xbox game.
//
// Read from its GitHub repos (one per system), where the app also loads the
// images from. GitHub allows 60 listings an hour without a token, and each
// console needs one; set GITHUB_TOKEN to raise that.

import { coverUrl, parseName } from "../src/lib/names.ts";

const API = "https://api.github.com/repos/libretro-thumbnails/";

/** Titles compared ignoring case and punctuation. libretro file names also
 *  swap characters that aren't allowed in file names (&*:/ etc.) for "_". */
function key(title: string): string {
  return title
    .replace(/[&*/:`<>?\\|"]/g, "_")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface LibretroIndex {
  system: string;
  /** Title key -> box art file names (without .png). */
  files: Map<string, string[]>;
  /** Every box art file name (without .png) -> whether it's a symlink. */
  symlinks: Map<string, boolean>;
}

/** Lists a system's box art. `system` is a libretro folder, e.g. "Microsoft - Xbox". */
export async function libretroIndex(system: string): Promise<LibretroIndex> {
  const repo = encodeURIComponent(system.replaceAll(" ", "_"));
  const token = process.env.GITHUB_TOKEN;
  const res = await fetch(`${API}${repo}/git/trees/HEAD:Named_Boxarts`, {
    headers: { "User-Agent": "owlcart-scripts", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  if (!res.ok) throw new Error(`libretro ${system}: ${res.status}`);
  const { tree, truncated } = (await res.json()) as {
    tree: { path: string; mode: string }[];
    truncated: boolean;
  };
  if (truncated) throw new Error(`libretro ${system}: too many files to list`);
  const files = new Map<string, string[]>();
  const symlinks = new Map<string, boolean>();
  for (const { path, mode } of tree) {
    if (!path.endsWith(".png")) continue;
    const name = path.slice(0, -".png".length);
    symlinks.set(name, mode === "120000");
    const k = key(parseName(name).title);
    const list = files.get(k);
    if (list) list.push(name);
    else files.set(k, [name]);
  }
  return { system, files, symlinks };
}

/** Follows symlinks to the real file's name, or null if it doesn't exist.
 *  GitHub serves a symlink as text (the name it points to), not the image. */
async function realFile(index: LibretroIndex, name: string): Promise<string | null> {
  for (let hops = 0; hops < 5; hops++) {
    const isLink = index.symlinks.get(name);
    if (isLink === undefined) return null;
    if (!isLink) return name;
    const res = await fetch(coverUrl(`l:${index.system}/${name}`));
    if (!res.ok) throw new Error(`libretro ${index.system}/${name}: ${res.status}`);
    name = (await res.text()).trim().replace(/^\.\//, "").replace(/\.png$/, "");
  }
  return null;
}

const REGION_ORDER = ["USA", "World", "Europe", "UK", "Australia", "Japan"];

/** Compact cover reference ("l:<system>/<file>") for a title, or null.
 *  With several versions, prefers USA, then World, then Europe box art, and
 *  plain releases over revisions, demos and the like. */
export async function libretroCover(index: LibretroIndex, title: string): Promise<string | null> {
  const names = index.files.get(key(title));
  if (!names?.length) return null;
  const rank = (name: string) => {
    const p = parseName(name);
    const r = Math.min(...p.regions.map((x) => REGION_ORDER.indexOf(x)).filter((i) => i >= 0), REGION_ORDER.length);
    return r * 100 + p.tags.length;
  };
  for (const name of [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
    const file = await realFile(index, name);
    if (file) return `l:${index.system}/${file}`;
  }
  return null;
}
