// Historical launch sets may contain an OmniRoute Codex alias catalog.
// New launch sets no longer publish one: model context, compaction and tool
// truncation policy belong to Paseo/Codex and the selected backing model, not
// to the SLP policy plugin. These helpers remain only so immutable launch sets
// created by older plugin versions can still be verified byte-for-byte.
export const CODEX_ALIAS_CATALOG_FILE = "omniroute-models.json";

type CatalogModel = {
  model_messages?: { instructions_template?: unknown };
  include_skills_usage_instructions?: unknown;
};

export function codexAliasCatalogDiagnostics(catalogBytes: Buffer) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(catalogBytes.toString("utf8"));
  } catch {
    throw new Error("OmniRoute Codex alias catalog is not valid JSON");
  }
  const models = (parsed as { models?: unknown } | null)?.models;
  if (!Array.isArray(models)) throw new Error("OmniRoute Codex alias catalog has no models array");
  const instructionBytes = models.map(model => {
    const template = (model as CatalogModel | null)?.model_messages?.instructions_template;
    return typeof template === "string" ? Buffer.byteLength(template, "utf8") : 0;
  });
  return {
    catalogBytes: catalogBytes.byteLength,
    modelCount: models.length,
    instructionsBytesPerModel: instructionBytes[0] ?? 0,
    totalInstructionsBytes: instructionBytes.reduce((sum, bytes) => sum + bytes, 0),
    automaticSkillsInstructions: models.some(
      model => (model as CatalogModel | null)?.include_skills_usage_instructions !== false,
    ),
  } as const;
}
