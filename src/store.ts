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
export const disableStore = (): void => {
  disabled = true;
};

function readJSON<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

function writeJSON(dir: string, name: string, value: unknown): void {
  if (disabled) return;
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), JSON.stringify(value));
  } catch {}
}

/** Return a cached value younger than `ttl` ms, or compute and store it. */
export async function cached<T>(key: string, ttl: number, compute: () => Promise<T>): Promise<T> {
  const file = join(dirs.cache, `${key}.json`);
  const hit = disabled ? null : readJSON<{ at: number; value: T } | null>(file, null);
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

/** The last market looked at. */
export interface Prefs {
  asset?: string;
  fiat?: string;
  /** Binance payment method identifiers. */
  pay?: string[];
}

export const loadPrefs = (): Prefs => (disabled ? {} : readJSON<Prefs>(join(dirs.config, "prefs.json"), {}));
export const savePrefs = (prefs: Prefs): void => writeJSON(dirs.config, "prefs.json", { ...loadPrefs(), ...prefs });

/** Best and median price of one side at one moment. */
export interface SidePoint {
  best: number;
  median: number;
}

export interface Snapshot {
  /** Market and filters, so only like is compared with like. */
  key: string;
  at: string;
  buy: SidePoint | null;
  sell: SidePoint | null;
}

const historyFile = () => join(dirs.state, "history.jsonl");
const MAX_HISTORY_BYTES = 2_000_000;

/** Last recorded snapshot for this market key, if any. */
export function lastSnapshot(key: string): Snapshot | null {
  if (disabled) return null;
  let text: string;
  try {
    text = readFileSync(historyFile(), "utf8");
  } catch {
    return null;
  }
  const lines = text.trimEnd().split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const snap = JSON.parse(lines[i]!) as Snapshot;
      if (snap.key === key) return snap;
    } catch {}
  }
  return null;
}

export function recordSnapshot(snap: Snapshot): void {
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
