// Small on-disk state: catalog cache, last-used choices and price history.
// Every write is best effort; Binancio works the same on a read-only disk.

import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const home = homedir();
const dirs = {
  cache: process.env.XDG_CACHE_HOME ? join(process.env.XDG_CACHE_HOME, "binancio") : join(home, ".cache", "binancio"),
  config: process.env.XDG_CONFIG_HOME ? join(process.env.XDG_CONFIG_HOME, "binancio") : join(home, ".config", "binancio"),
  state: process.env.XDG_STATE_HOME ? join(process.env.XDG_STATE_HOME, "binancio") : join(home, ".local", "state", "binancio"),
};

let disabled = process.env.BINANCIO_NO_STORE === "1";
export const disableStore = () => (disabled = true);

function readJSON(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJSON(dir, name, value) {
  if (disabled) return;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), JSON.stringify(value));
  } catch {}
}

/** Return a cached value younger than `ttl` ms, or compute and store it. */
export async function cached(key, ttl, compute) {
  const file = join(dirs.cache, `${key}.json`);
  const hit = disabled ? null : readJSON(file, null);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  try {
    const value = await compute();
    writeJSON(dirs.cache, `${key}.json`, { at: Date.now(), value });
    return value;
  } catch (err) {
    if (hit) return hit.value; // stale beats nothing when offline
    throw err;
  }
}

export const loadPrefs = () => (disabled ? {} : readJSON(join(dirs.config, "prefs.json"), {}));
export const savePrefs = (prefs) => writeJSON(dirs.config, "prefs.json", { ...loadPrefs(), ...prefs });

const historyFile = () => join(dirs.state, "history.jsonl");
const MAX_HISTORY_BYTES = 2_000_000;

/** Last recorded snapshot for this market key, if any. */
export function lastSnapshot(key) {
  if (disabled) return null;
  let text;
  try {
    text = readFileSync(historyFile(), "utf8");
  } catch {
    return null;
  }
  const lines = text.trimEnd().split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const snap = JSON.parse(lines[i]);
      if (snap.key === key) return snap;
    } catch {}
  }
  return null;
}

export function recordSnapshot(snap) {
  if (disabled) return;
  try {
    mkdirSync(dirs.state, { recursive: true });
    const file = historyFile();
    let text = "";
    try {
      text = readFileSync(file, "utf8");
    } catch {}
    if (text.length > MAX_HISTORY_BYTES) {
      // Keep the newer half so the file never grows without bound.
      writeFileSync(file, text.slice(text.indexOf("\n", text.length / 2) + 1));
    }
    appendFileSync(file, JSON.stringify(snap) + "\n");
  } catch {}
}
