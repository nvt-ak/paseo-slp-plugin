// OmniRoute per-daemon configuration and credential lifecycle. The API key
// is write-only, stored in a private sibling file, and never enters the
// activation journal, receipts, logs, or RPC responses.
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import {
  GetOmniRouteInput,
  OmniRouteConfig,
  OperationConflict,
  RefreshOmniRouteModelsInput,
  SetOmniRouteInput,
  SetOmniRouteKeyInput,
  type CatalogResult,
  type GetOmniRouteResult,
  type OmniRouteConfigValue,
  type OmniRouteViewValue,
  type RefreshOmniRouteModelsResult,
  type SetOmniRouteKeyResult,
  type SetOmniRouteResult,
} from "../shared/contracts.ts";
import { detectDaemonHome, resolveDaemonHome } from "./daemon-home.ts";
import { writePrivate } from "./state-store.ts";
import {
  OMNIROUTE_CONFIG_FILE,
  OMNIROUTE_KEY_FILE,
  observeOmniRouteKey,
  omniRouteKeyPath,
  readOmniRouteConfigFile,
  readOmniRouteKeyFile,
} from "./runtime/omniroute-state.ts";

export const DEFAULT_OMNIROUTE_BASE_URL = "http://localhost:20128/v1";

type OmniRouteCatalogModels = Pick<CatalogResult, "models" | "error">;

/**
 * OmniRoute owns model discovery. Codex is queried only to reuse compatible
 * mode/feature metadata, so its availability must never make the OmniRoute
 * catalog unavailable or claim that Codex served the model list.
 */
export function mergeOmniRouteCatalog(
  base: CatalogResult,
  custom: OmniRouteCatalogModels,
  modelPrefix?: string,
): CatalogResult {
  const { resolvedProvider: _resolvedProvider, modelConstraint: _modelConstraint, ...metadata } = base;
  return {
    ...metadata,
    models: modelPrefix === undefined
      ? custom.models
      : custom.models.filter(model => model.id.startsWith(modelPrefix)),
    error: custom.error,
  };
}

export interface OmniRouteDeps {
  uuid?: () => string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

const resolveHome = (target: { hostId: string; daemonHome: string }) =>
  resolveDaemonHome(target, "daemon home lacks a readable regular config.json");

function readConfig(stableRoot: string): { config: OmniRouteConfigValue | null; sha256: string | null; error: string | null } {
  let observed: ReturnType<typeof readOmniRouteConfigFile>;
  try { observed = readOmniRouteConfigFile(stableRoot); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { config: null, sha256: null, error: null };
    throw error;
  }
  if (!observed.ok) return { config: null, sha256: observed.sha256, error: `omniroute.json is not valid JSON: ${observed.error.message}` };
  const parsed = OmniRouteConfig.safeParse(observed.value);
  return parsed.success
    ? { config: parsed.data, sha256: observed.sha256, error: null }
    : { config: null, sha256: observed.sha256, error: `omniroute.json failed schema validation: ${parsed.error.issues[0]?.message ?? "schema"}` };
}

function view(stableRoot: string): OmniRouteViewValue {
  const { config, sha256, error } = readConfig(stableRoot);
  const key = observeOmniRouteKey(stableRoot);
  return {
    configured: config !== null,
    baseUrl: config?.baseUrl ?? null,
    models: config?.models ?? [],
    ...key,
    sha256,
    error,
  };
}

/** Non-secret provider metadata needed while Paseo constructs the derived
 * Codex client. The bearer key deliberately remains in sessionEnv(). */
export function configuredOmniRouteBaseUrl(stableRoot: string): string | null {
  return readConfig(stableRoot).config?.baseUrl ?? null;
}

/** Cached non-secret model descriptors are safe to project into managed
 * provider entries so the host snapshot and Jev see the same catalog. */
export function configuredOmniRouteModels(stableRoot: string): OmniRouteConfigValue["models"] {
  return readConfig(stableRoot).config?.models ?? [];
}

function assertCas(stableRoot: string, expected: string | null): void {
  const current = readConfig(stableRoot).sha256;
  if (current !== expected) {
    throw new OperationConflict("IDEMPOTENCY_CONFLICT", "Custom provider settings changed; reload before saving", {
      path: "slp-runtime/state/omniroute.json",
    });
  }
}

function parseModels(payload: unknown): OmniRouteConfigValue["models"] {
  if (payload === null || typeof payload !== "object" || !Array.isArray((payload as { data?: unknown }).data)) {
    throw new Error("GET /models returned an invalid OpenAI-compatible response");
  }
  const unique = new Map<string, OmniRouteConfigValue["models"][number]>();
  for (const item of (payload as { data: unknown[] }).data) {
    if (item === null || typeof item !== "object") continue;
    const id = (item as { id?: unknown }).id;
    if (typeof id !== "string" || id.trim() === "" || id.length > 512) continue;
    const displayNameValue = (item as { display_name?: unknown }).display_name;
    const nameValue = (item as { name?: unknown }).name;
    const labelValue = typeof displayNameValue === "string" && displayNameValue.trim() !== ""
      ? displayNameValue
      : nameValue;
    const label = typeof labelValue === "string" && labelValue.trim() !== "" ? labelValue.trim() : id.trim();
    const descriptionValue = (item as { description?: unknown }).description;
    const description = typeof descriptionValue === "string" && descriptionValue.trim() !== ""
      ? descriptionValue.trim().slice(0, 4000)
      : null;
    const thinkingValue = (item as { thinkingOptions?: unknown }).thinkingOptions;
    const declaredThinkingOptions = Array.isArray(thinkingValue)
      ? thinkingValue.slice(0, 64).flatMap(raw => {
          if (raw === null || typeof raw !== "object") return [];
          const optionId = (raw as { id?: unknown }).id;
          if (typeof optionId !== "string" || optionId.trim() === "" || optionId.length > 512) return [];
          const optionLabel = (raw as { label?: unknown }).label;
          const optionDescription = (raw as { description?: unknown }).description;
          const isDefault = (raw as { isDefault?: unknown }).isDefault;
          return [{ id: optionId.trim(),
            label: typeof optionLabel === "string" && optionLabel.trim() !== "" ? optionLabel.trim().slice(0, 512) : optionId.trim(),
            ...(typeof optionDescription === "string" && optionDescription.trim() !== ""
              ? { description: optionDescription.trim().slice(0, 4000) } : {}),
            ...(typeof isDefault === "boolean" ? { isDefault } : {}) }];
        })
      : [];
    const capabilities = (item as { capabilities?: unknown }).capabilities;
    const nestedEffortTiers = capabilities !== null && typeof capabilities === "object"
      ? (capabilities as { effort_tiers?: unknown }).effort_tiers
      : undefined;
    const effortTiersValue = Array.isArray((item as { effort_tiers?: unknown }).effort_tiers)
      ? (item as { effort_tiers: unknown[] }).effort_tiers
      : nestedEffortTiers;
    const seenEfforts = new Set<string>();
    const effortOptions = Array.isArray(effortTiersValue)
      ? effortTiersValue.slice(0, 64).flatMap(raw => {
          if (typeof raw !== "string") return [];
          const effort = raw.trim();
          if (effort === "" || effort.length > 512 || seenEfforts.has(effort)) return [];
          seenEfforts.add(effort);
          return [{ id: effort, label: effort }];
        })
      : [];
    const thinkingOptions = declaredThinkingOptions.length > 0 ? declaredThinkingOptions : effortOptions;
    unique.set(id.trim(), { id: id.trim(), label: label.slice(0, 512),
      ...(description ? { description } : {}),
      ...(thinkingOptions.length ? { thinkingOptions } : {}) });
  }
  const models = [...unique.values()].sort((a, b) => a.id.localeCompare(b.id));
  if (models.length === 0) throw new Error("GET /models returned no usable model IDs");
  if (models.length > 2048) throw new Error("GET /models returned more than 2048 models");
  return models;
}

export function createOmniRoute(deps: OmniRouteDeps = {}) {
  const uuid = deps.uuid ?? randomUUID;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;

  async function getOmniRoute(input: unknown): Promise<GetOmniRouteResult> {
    const parsed = GetOmniRouteInput.safeParse(input);
    if (!parsed.success) throw new OperationConflict("INVALID_REQUEST", `invalid get-omniroute input: ${parsed.error.issues[0]?.message ?? "schema"}`);
    const ctx = resolveHome(parsed.data.target);
    return { schemaVersion: 1, omniRoute: view(ctx.stableRoot) };
  }

  async function setOmniRoute(input: unknown): Promise<SetOmniRouteResult> {
    const parsed = SetOmniRouteInput.safeParse(input);
    if (!parsed.success) throw new OperationConflict("INVALID_REQUEST", `invalid set-omniroute input: ${parsed.error.issues[0]?.message ?? "schema"}`);
    const ctx = resolveHome(parsed.data.target);
    assertCas(ctx.stableRoot, parsed.data.expectedSha256);
    writePrivate(ctx.stableRoot, OMNIROUTE_CONFIG_FILE, `${JSON.stringify(parsed.data.omniRoute, null, 2)}\n`, uuid);
    return { schemaVersion: 1, omniRoute: view(ctx.stableRoot) };
  }

  async function setOmniRouteKey(input: unknown): Promise<SetOmniRouteKeyResult> {
    const parsed = SetOmniRouteKeyInput.safeParse(input);
    if (!parsed.success) throw new OperationConflict("INVALID_REQUEST", `invalid set-omniroute-key input: ${parsed.error.issues[0]?.message ?? "schema"}`);
    const ctx = resolveHome(parsed.data.target);
    if (parsed.data.key === null) rmSync(omniRouteKeyPath(ctx.stableRoot), { force: true });
    else writePrivate(ctx.stableRoot, OMNIROUTE_KEY_FILE, `${parsed.data.key}\n`, uuid);
    return { schemaVersion: 1, hasKey: parsed.data.key !== null };
  }

  async function refreshModels(input: unknown): Promise<RefreshOmniRouteModelsResult> {
    const parsed = RefreshOmniRouteModelsInput.safeParse(input);
    if (!parsed.success) throw new OperationConflict("INVALID_REQUEST", `invalid refresh-omniroute-models input: ${parsed.error.issues[0]?.message ?? "schema"}`);
    const ctx = resolveHome(parsed.data.target);
    assertCas(ctx.stableRoot, parsed.data.expectedSha256);
    const current = readConfig(ctx.stableRoot).config;
    if (current === null) throw new OperationConflict("INVALID_REQUEST", "save Custom provider settings before refreshing models");
    const key = readOmniRouteKeyFile(ctx.stableRoot);
    if (!key.ok || !key.valid) throw new OperationConflict("INVALID_REQUEST", "a private, non-empty Custom provider API key is required");
    const started = now();
    let response: Response;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      response = await fetchImpl(`${current.baseUrl.replace(/\/+$/, "")}/models`, {
        method: "GET",
        headers: { Authorization: `Bearer ${key.key}`, Accept: "application/json" },
        signal: controller.signal,
      });
    } catch {
      // Do not propagate transport error text: custom fetch stacks and proxy
      // errors are outside our control and could include request headers.
      throw new OperationConflict("IO_FAILURE", "Custom provider model discovery failed");
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) throw new OperationConflict("IO_FAILURE", `Custom provider model discovery returned HTTP ${response.status}`);
    let payload: unknown;
    try { payload = await response.json(); }
    catch { throw new OperationConflict("IO_FAILURE", "Custom provider model discovery returned invalid JSON"); }
    const models = parseModels(payload);
    assertCas(ctx.stableRoot, parsed.data.expectedSha256);
    writePrivate(ctx.stableRoot, OMNIROUTE_CONFIG_FILE, `${JSON.stringify({ ...current, models }, null, 2)}\n`, uuid);
    return { schemaVersion: 1, omniRoute: view(ctx.stableRoot), latencyMs: Math.max(0, now() - started) };
  }

  function catalogModels(daemonHome?: string): { models: OmniRouteConfigValue["models"]; error: string | null } {
    const home = daemonHome ?? detectDaemonHome().daemonHome;
    const ctx = resolveHome({ hostId: "local", daemonHome: home });
    const observed = readConfig(ctx.stableRoot);
    return observed.config === null
      ? { models: [], error: observed.error }
      : { models: observed.config.models, error: observed.error };
  }

  function sessionEnv(daemonHome: string): Record<string, string> {
    const ctx = resolveHome({ hostId: "local", daemonHome });
    const observed = readConfig(ctx.stableRoot);
    if (observed.config === null) throw new Error(`Custom provider session cannot open: ${observed.error ?? "settings are not configured"}`);
    const key = readOmniRouteKeyFile(ctx.stableRoot);
    if (!key.ok || !key.valid) throw new Error("Custom provider session cannot open: a private, non-empty API key is required");
    return { OPENAI_BASE_URL: observed.config.baseUrl, OPENAI_API_KEY: key.key };
  }

  return { getOmniRoute, setOmniRoute, setOmniRouteKey, refreshModels, catalogModels, sessionEnv };
}
