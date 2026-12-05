import { createHash, randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface WorkflowObservation {
  schemaVersion: 1;
  requestId: string;
  assessedAt: string;
  source: "devkit" | "external";
  decisionType: string;
  status: "approved" | "escalated";
  reason: string;
  jev: "consulted" | "not-consulted" | "failed";
  receiptSha256: string | null;
}

const LIMIT = 64;
const FILE = /^\d{13}-[a-f0-9-]{36}\.json$/;
const TYPES = ["workflow", "technical", "business", "scope", "acceptance", "tool", "external"];
const KEYS = ["schemaVersion", "requestId", "assessedAt", "source", "decisionType", "status", "reason", "jev", "receiptSha256"];
const safeId = (value: string) => /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value)
  ? value : `sha256:${createHash("sha256").update(value).digest("hex")}`;

function valid(value: unknown): value is WorkflowObservation {
  if (!value || typeof value !== "object") return false;
  const row = value as WorkflowObservation;
  return Object.keys(row).length === KEYS.length && KEYS.every(key => Object.hasOwn(row, key))
    && row.schemaVersion === 1 && typeof row.requestId === "string" && row.requestId === safeId(row.requestId)
    && typeof row.assessedAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(row.assessedAt)
    && Number.isFinite(Date.parse(row.assessedAt)) && TYPES.includes(row.decisionType)
    && ["devkit", "external"].includes(row.source) && ["approved", "escalated"].includes(row.status)
    && typeof row.reason === "string" && /^[a-z][a-z0-9,:-]{0,199}$/.test(row.reason)
    && ["consulted", "not-consulted", "failed"].includes(row.jev)
    && (row.receiptSha256 === null || typeof row.receiptSha256 === "string" && /^[a-f0-9]{64}$/.test(row.receiptSha256));
}

function directory(stableRoot: string, create: boolean): string {
  const state = join(stableRoot, "state"), observations = join(state, "workflow-observations");
  for (const path of [stableRoot, state, observations]) {
    if (create) {
      try { mkdirSync(path, { mode: 0o700 }); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    }
    if (!lstatSync(path).isDirectory()) throw new Error("observation-directory-unavailable");
  }
  return observations;
}

export function recordWorkflowObservation(stableRoot: string, input: WorkflowObservation): boolean {
  let temporary: string | null = null;
  try {
    const row: WorkflowObservation = {
      schemaVersion: 1, requestId: safeId(input.requestId), assessedAt: input.assessedAt,
      source: input.source, decisionType: input.decisionType, status: input.status,
      reason: input.reason, jev: input.jev, receiptSha256: input.receiptSha256,
    };
    if (!valid(row)) return false;
    const root = directory(stableRoot, true);
    const file = join(root, `${String(Date.now()).padStart(13, "0")}-${randomUUID()}.json`);
    temporary = `${file}.tmp`;
    writeFileSync(temporary, JSON.stringify(row), { mode: 0o600, flag: "wx" });
    renameSync(temporary, file);
    temporary = null;
    const files = readdirSync(root).filter(name => FILE.test(name)).sort().reverse();
    for (const name of files.slice(LIMIT)) {
      try { unlinkSync(join(root, name)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    }
    return true;
  } catch {
    return false;
  } finally {
    if (temporary !== null) { try { unlinkSync(temporary); } catch {} }
  }
}

export function readWorkflowObservations(stableRoot: string): {
  status: "available" | "not-recorded" | "unavailable";
  observations: WorkflowObservation[];
} {
  const observations: WorkflowObservation[] = [];
  try {
    const root = directory(stableRoot, false);
    const files = readdirSync(root).filter(name => FILE.test(name)).sort().reverse().slice(0, LIMIT);
    let unavailable = false;
    for (const file of files) {
      let descriptor: number | null = null;
      try {
        descriptor = openSync(join(root, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        const stat = fstatSync(descriptor);
        if (!stat.isFile() || stat.size > 4096 || stat.mode & 0o077) throw new Error("observation-file-unavailable");
        const row: unknown = JSON.parse(readFileSync(descriptor, "utf8"));
        if (!valid(row)) throw new Error("observation-invalid");
        observations.push(row);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") unavailable = true;
      } finally {
        if (descriptor !== null) closeSync(descriptor);
      }
    }
    return { status: unavailable ? "unavailable" : observations.length ? "available" : "not-recorded", observations };
  } catch (error) {
    return { status: (error as NodeJS.ErrnoException).code === "ENOENT" ? "not-recorded" : "unavailable", observations };
  }
}
