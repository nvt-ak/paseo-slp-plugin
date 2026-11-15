import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const OMNIROUTE_CONFIG_FILE = join("state", "omniroute.json");
export const OMNIROUTE_KEY_FILE = join("state", "omniroute.key");
export const omniRouteConfigPath = (stableRoot: string): string => join(stableRoot, OMNIROUTE_CONFIG_FILE);
export const omniRouteKeyPath = (stableRoot: string): string => join(stableRoot, OMNIROUTE_KEY_FILE);

export function readOmniRouteConfigFile(stableRoot: string) {
  const raw = readFileSync(omniRouteConfigPath(stableRoot), "utf8");
  const sha256 = createHash("sha256").update(raw).digest("hex");
  try { return { ok: true as const, value: JSON.parse(raw) as unknown, sha256 }; }
  catch (error) { return { ok: false as const, error: error as Error, sha256 }; }
}

type KeyInspection = { ok: true; mode: number } | {
  ok: false; reason: "missing" | "unreadable" | "not-regular" | "permissions";
  mode?: number; error?: NodeJS.ErrnoException;
};

function inspectKey(file: string): KeyInspection {
  let stat;
  try { stat = lstatSync(file); }
  catch (error) {
    const cause = error as NodeJS.ErrnoException;
    return { ok: false, reason: cause.code === "ENOENT" ? "missing" : "unreadable", error: cause };
  }
  if (!stat.isFile()) return { ok: false, reason: "not-regular" };
  const mode = stat.mode & 0o777;
  if ((stat.mode & 0o077) !== 0) return { ok: false, reason: "permissions", mode };
  return { ok: true, mode };
}

export function observeOmniRouteKey(stableRoot: string): { hasKey: boolean; keyPermissionsOk: boolean | null } {
  const observed = inspectKey(omniRouteKeyPath(stableRoot));
  if (observed.ok) return { hasKey: true, keyPermissionsOk: true };
  return observed.reason === "permissions"
    ? { hasKey: true, keyPermissionsOk: false }
    : { hasKey: false, keyPermissionsOk: null };
}

export type OmniRouteKeyRead = { ok: true; key: string; valid: boolean } | {
  ok: false; reason: "missing" | "unreadable" | "not-regular" | "permissions";
  stage: "stat" | "read"; mode?: number; error?: NodeJS.ErrnoException;
};

export function readOmniRouteKeyFile(stableRoot: string): OmniRouteKeyRead {
  const observed = inspectKey(omniRouteKeyPath(stableRoot));
  if (!observed.ok) return { ...observed, stage: "stat" };
  let key: string;
  try { key = readFileSync(omniRouteKeyPath(stableRoot), "utf8").trim(); }
  catch (error) { return { ok: false, reason: "unreadable", stage: "read", error: error as NodeJS.ErrnoException }; }
  return { ok: true, key, valid: key.length > 0 && !/[\r\n]/.test(key) };
}
