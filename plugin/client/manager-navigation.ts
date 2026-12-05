import type { PluginScreenParams } from "@getpaseo/plugin/client";

export const MANAGER_SCREEN_ID = "manager";
export const MANAGER_SECTIONS = [
  { id: "overview", label: "Overview", glyph: "⌂", group: "Workspace", description: "Runtime health, active binding and configuration at a glance." },
  { id: "worktrees", label: "Worktrees", glyph: "◇", group: "Workspace", description: "Find, open and safely archive Paseo worktrees on the selected host." },
  { id: "profiles", label: "Profiles", glyph: "◎", group: "Workspace", description: "Choose the provider, model and execution settings for Supervisor and Lead." },
  { id: "pool", label: "Peer pool", glyph: "◇", group: "Workspace", description: "Build the reusable Peer presets available to Lead during formation." },
  { id: "omniroute", label: "Custom", glyph: "↗", group: "Providers", description: "Connect an OpenAI-compatible endpoint and discover its model catalog." },
  { id: "jev", label: "Routing / Jev", glyph: "⇄", group: "Automation", description: "Connect Jev, arm bounded routing and inspect routing, approval and supervision evidence." },
  { id: "supervision", label: "Supervision", glyph: "◉", group: "Automation", description: "Monitor Lead–Peer communication and route confirmed findings." },
  { id: "language", label: "Language", glyph: "文", group: "Preferences", description: "Set the communication language injected into managed sessions." },
  { id: "maintenance", label: "Maintenance", glyph: "⚙", group: "System", description: "Activate, inspect drift, recover interrupted work or deactivate the runtime." },
] as const;
export type ManagerSectionId = (typeof MANAGER_SECTIONS)[number]["id"];

export function managerSection(params: PluginScreenParams): ManagerSectionId {
  return MANAGER_SECTIONS.find(section => section.id === params.section)?.id ?? "overview";
}

/** Only closed section identifiers enter the host URL. */
export const managerLocation = (section: ManagerSectionId = "overview") => ({
  screenId: MANAGER_SCREEN_ID, params: { section },
});
export const managerTitle = (params: PluginScreenParams): string =>
  `SLP · ${MANAGER_SECTIONS.find(section => section.id === managerSection(params))!.label}`;
