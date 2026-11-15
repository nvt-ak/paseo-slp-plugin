import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import {
  OmniRouteConfig,
  type GetOmniRouteRequest,
  type GetOmniRouteResult,
  type RefreshOmniRouteModelsRequest,
  type RefreshOmniRouteModelsResult,
  type SetOmniRouteKeyRequest,
  type SetOmniRouteKeyResult,
  type SetOmniRouteRequest,
  type SetOmniRouteResult,
  type TargetValue,
} from "../../shared/contracts.ts";
import { useTargetSnapshot } from "../target-async.ts";
import { errorMessage } from "../manager-state.ts";
import type { Colors } from "../ui-kit.tsx";
import { Badge, Button, Card, Field, SummaryTile, styles } from "../ui-kit.tsx";

export const DEFAULT_OMNIROUTE_BASE_URL = "http://localhost:20128/v1";

export function useOmniRouteCard({ target, targetKey, callGet, callSet, callSetKey, callRefresh, onModelsChanged, update }: {
  target: TargetValue | null;
  targetKey: string | null;
  callGet: (input: GetOmniRouteRequest) => Promise<GetOmniRouteResult>;
  callSet: (input: SetOmniRouteRequest) => Promise<SetOmniRouteResult>;
  callSetKey: (input: SetOmniRouteKeyRequest) => Promise<SetOmniRouteKeyResult>;
  callRefresh: (input: RefreshOmniRouteModelsRequest) => Promise<RefreshOmniRouteModelsResult>;
  onModelsChanged: () => Promise<unknown>;
  update: (patch: { lastError: string | null }, target: TargetValue) => void;
}) {
  const snapshot = useTargetSnapshot(target, targetKey, async next =>
    (await callGet({ schemaVersion: 1, target: next })).omniRoute, "omniroute");
  const { data: view, replace, capture } = snapshot;
  const [baseUrl, setBaseUrl] = useState(DEFAULT_OMNIROUTE_BASE_URL);
  const [keyInput, setKeyInput] = useState("");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [keyBusy, setKeyBusy] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    setDirty(false); setKeyInput(""); setResult(null);
    setBusy(false); setKeyBusy(false); setRefreshBusy(false);
  }, [targetKey]);
  useEffect(() => { if (!dirty) setBaseUrl(view?.baseUrl ?? DEFAULT_OMNIROUTE_BASE_URL); }, [view, dirty]);

  const save = async () => {
    if (!target || !snapshot.fresh) return;
    const parsed = OmniRouteConfig.safeParse({ schemaVersion: 1, baseUrl: baseUrl.trim(), models: view?.models ?? [] });
    if (!parsed.success) { update({ lastError: parsed.error.issues[0]?.message ?? "Invalid Custom provider settings" }, target); return; }
    const ticket = capture(); setBusy(true); setResult(null);
    try {
      const next = await callSet({ schemaVersion: 1, target, omniRoute: parsed.data, expectedSha256: view?.sha256 ?? null });
      if (!ticket.isCurrent()) return;
      replace(next.omniRoute); setDirty(false); setResult("Settings saved");
    } catch (error) { if (ticket.isCurrent()) update({ lastError: errorMessage(error) }, target); }
    finally { if (ticket.isCurrent()) setBusy(false); }
  };

  const saveKey = async (key: string | null) => {
    if (!target || !snapshot.fresh) return;
    const ticket = capture(); setKeyBusy(true); setResult(null);
    try {
      await callSetKey({ schemaVersion: 1, target, key });
      const next = await callGet({ schemaVersion: 1, target });
      if (!ticket.isCurrent()) return;
      replace(next.omniRoute); setKeyInput(""); setResult(key === null ? "API key removed" : "API key saved");
    } catch (error) { if (ticket.isCurrent()) update({ lastError: errorMessage(error) }, target); }
    finally { if (ticket.isCurrent()) setKeyBusy(false); }
  };

  const refresh = async () => {
    if (!target || !snapshot.fresh || !view?.sha256) return;
    const ticket = capture(); setRefreshBusy(true); setResult(null);
    try {
      const next = await callRefresh({ schemaVersion: 1, target, expectedSha256: view.sha256 });
      if (!ticket.isCurrent()) return;
      replace(next.omniRoute);
      await onModelsChanged();
      if (!ticket.isCurrent()) return;
      setResult(`Loaded ${next.omniRoute.models.length} models in ${next.latencyMs} ms`);
    } catch (error) { if (ticket.isCurrent()) update({ lastError: errorMessage(error) }, target); }
    finally { if (ticket.isCurrent()) setRefreshBusy(false); }
  };

  return {
    view, fresh: snapshot.fresh, loadError: snapshot.error, baseUrl, keyInput, dirty,
    busy, keyBusy, refreshBusy, result,
    setBaseUrl: (value: string) => { setBaseUrl(value); setDirty(true); setResult(null); },
    setKeyInput: (value: string) => { setKeyInput(value); setResult(null); },
    save, saveKey, refresh,
    retry: () => { if (target) void snapshot.reload(target); },
  };
}

export type OmniRouteCardState = ReturnType<typeof useOmniRouteCard>;

export function OmniRouteCard({ colors, target, omni }: { colors: Colors; target: TargetValue | null; omni: OmniRouteCardState }) {
  const endpointReady = omni.view?.configured === true;
  const credentialReady = omni.view?.hasKey === true && omni.view.keyPermissionsOk !== false;
  const catalogReady = (omni.view?.models.length ?? 0) > 0;
  const nextStep = !endpointReady
    ? omni.view?.hasKey
      ? "The API key is stored, but sessions will not use it until you save the endpoint below."
      : "Save the endpoint first. Then add an API key and refresh the model catalog."
    : !omni.view?.hasKey
      ? "The endpoint is saved. Add an API key to continue."
      : omni.view.keyPermissionsOk === false
        ? "Restrict the API key file permissions before using discovery or opening a session."
        : !catalogReady
          ? "Connection is ready. Refresh models to populate the Profile dropdowns."
          : "Custom provider is ready. Its cached models are available in Profiles and Peer pool.";

  return <Card colors={colors} title="Connection & model catalog"
    subtitle="The API key is write-only and is injected only when a Custom provider session opens.">
    {omni.view === null ? <Text style={[styles.mutedSmall, { color: omni.loadError ? colors.statusDanger : colors.foregroundMuted }]}>
      {omni.loadError ?? "Loading Custom provider settings…"}
    </Text> : <>
      <View style={[styles.noticeBox, { borderColor: endpointReady && credentialReady && catalogReady ? colors.statusSuccess : colors.statusWarning, backgroundColor: colors.surface2 }]}> 
        <Text style={[styles.eyebrow, { color: endpointReady && credentialReady && catalogReady ? colors.statusSuccess : colors.statusWarning }]}> 
          {endpointReady && credentialReady && catalogReady ? "Ready" : "Next step"}
        </Text>
        <Text style={[styles.mutedSmall, { color: colors.foreground }]}>{nextStep}</Text>
      </View>
      <View style={styles.summaryGrid}>
        <SummaryTile colors={colors} label="1 · Endpoint" value={endpointReady ? "Saved" : "Save endpoint"}
          tone={endpointReady ? "good" : "warning"} />
        <SummaryTile colors={colors} label="2 · API key"
          value={!omni.view.hasKey ? "Not stored" : omni.view.keyPermissionsOk === false ? "Fix permissions" : endpointReady ? "Stored securely" : "Stored · not active"}
          tone={credentialReady && endpointReady ? "good" : "warning"} />
        <SummaryTile colors={colors} label="3 · Models"
          value={catalogReady ? `${omni.view.models.length} available` : endpointReady && credentialReady ? "Ready to refresh" : "Waiting for setup"}
          tone={catalogReady ? "good" : "neutral"} />
      </View>
      {omni.view.error ? <View style={[styles.noticeBox, { borderColor: colors.statusDanger, backgroundColor: colors.surface2 }]}>
        <Text style={[styles.mutedSmall, { color: colors.statusDanger }]}>{omni.view.error}</Text>
      </View> : null}
      <Text style={[styles.eyebrow, { color: colors.foregroundMuted }]}>Endpoint</Text>
      <Field colors={colors} label="Base URL" hint="OpenAI-compatible /v1 root; HTTP is accepted only for localhost"
        value={omni.baseUrl} onChangeText={omni.setBaseUrl} placeholder={DEFAULT_OMNIROUTE_BASE_URL}
        disabled={!omni.fresh || !target || omni.busy} />
      <Button colors={colors} kind="primary"
        label={omni.busy ? "Saving…" : endpointReady ? "Save endpoint changes" : "Save endpoint"}
        disabled={!omni.fresh || !target || omni.busy || (endpointReady && !omni.dirty)} onPress={() => void omni.save()} />
      <View style={[styles.divider, { borderTopColor: colors.border }]} />
      <Text style={[styles.eyebrow, { color: colors.foregroundMuted }]}>Credential</Text>
      <Field colors={colors} label="Custom provider API key"
        hint="Stored at slp-runtime/state/omniroute.key (0600); the value is never shown back"
        value={omni.keyInput} onChangeText={omni.setKeyInput} placeholder="Enter a new key"
        disabled={!omni.fresh || !target || omni.keyBusy || omni.dirty} secure />
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <Button colors={colors} label={omni.keyBusy ? "Working…" : "Save API key"}
          disabled={!omni.fresh || !target || omni.keyBusy || omni.dirty || omni.keyInput.trim() === ""}
          onPress={() => void omni.saveKey(omni.keyInput.trim())} />
        <Button colors={colors} label="Remove API key"
          disabled={!omni.fresh || !target || omni.keyBusy || omni.dirty || omni.view.hasKey !== true}
          onPress={() => void omni.saveKey(null)} />
      </View>
      <View style={[styles.divider, { borderTopColor: colors.border }]} />
      <Text style={[styles.eyebrow, { color: colors.foregroundMuted }]}>Model discovery</Text>
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Refresh after the endpoint and credential are ready. The catalog feeds the model dropdowns in Profiles and Peer pool.</Text>
      <Button colors={colors} label={omni.refreshBusy ? "Loading models…" : "Refresh models"}
        disabled={!omni.fresh || !target || omni.refreshBusy || omni.dirty || !omni.view.configured || !omni.view.hasKey || !omni.view.sha256}
        onPress={() => void omni.refresh()} />
      {omni.result ? <Text style={[styles.mutedSmall, { color: colors.statusSuccess }]}>{omni.result}</Text> : null}
      {omni.view.models.length > 0 ? <Badge colors={colors} label={`${omni.view.models.length} models cached`} tone="good" /> : null}
    </>}
  </Card>;
}
