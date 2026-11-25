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
import { Badge, Button, Field, styles } from "../ui-kit.tsx";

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

export function OmniRouteCard({ colors, compact, target, omni }: { colors: Colors; compact: boolean; target: TargetValue | null; omni: OmniRouteCardState }) {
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

  if (omni.view === null) return <View style={[styles.customStatusBar, { backgroundColor: colors.surface1 }]}>
    <View style={styles.customStatusCopy}>
      <Text style={[styles.profileSectionTitle, { color: omni.loadError ? colors.statusDanger : colors.foreground }]}>
        {omni.loadError ? "Custom settings unavailable" : "Loading Custom settings…"}
      </Text>
      <Text style={[styles.mutedSmall, { color: omni.loadError ? colors.statusDanger : colors.foregroundMuted }]}>
        {omni.loadError ?? "Reading the saved endpoint, credential state and model catalog."}
      </Text>
    </View>
    {omni.loadError ? <Button colors={colors} label="Retry Custom settings" onPress={omni.retry} /> : null}
  </View>;

  const ready = endpointReady && credentialReady && catalogReady;
  const credentialState = !omni.view.hasKey
    ? "Not stored"
    : omni.view.keyPermissionsOk === false
      ? "Fix file permissions"
      : endpointReady
        ? "Stored securely"
        : "Stored · not active";
  const catalogState = catalogReady
    ? `${omni.view.models.length} available`
    : endpointReady && credentialReady
      ? "Ready to refresh"
      : "Waiting for setup";

  return <View style={styles.customSurface}>
    <View style={[styles.customStatusBar, { backgroundColor: colors.surface1 }]} accessibilityLiveRegion="polite">
      <View style={styles.customStatusCopy}>
        <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>{ready ? "Custom provider is ready" : "Complete the connection"}</Text>
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>{nextStep}</Text>
      </View>
      <Badge colors={colors} label={ready ? "Ready" : "Setup required"} tone={ready ? "good" : "draft"} />
    </View>

    <View style={[styles.customWorkbenchGrid, compact && styles.customWorkbenchGridCompact]}>
      <View style={[styles.customConnectionRail, compact && styles.customConnectionRailCompact, { backgroundColor: colors.surface1 }]}>
        <View style={styles.customSectionHeading}>
          <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>Connection</Text>
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Save the endpoint before changing the credential.</Text>
        </View>
        <View style={[styles.customSetupGroup, { borderTopWidth: 0, paddingTop: 0 }]}>
          <View style={styles.customGroupHead}>
            <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Endpoint</Text>
            <Text style={[styles.mutedSmall, { color: endpointReady ? colors.statusSuccess : colors.statusWarning }]}>{endpointReady ? "Saved" : "Not saved"}</Text>
          </View>
          <Field colors={colors} label="Base URL" hint="OpenAI-compatible /v1 root; HTTP is accepted only for localhost"
            value={omni.baseUrl} onChangeText={omni.setBaseUrl} placeholder={DEFAULT_OMNIROUTE_BASE_URL}
            disabled={!omni.fresh || !target || omni.busy} />
          <Button colors={colors} kind="primary"
            label={omni.busy ? "Saving…" : endpointReady ? "Save endpoint changes" : "Save endpoint"}
            disabled={!omni.fresh || !target || omni.busy || (endpointReady && !omni.dirty)} onPress={() => void omni.save()} />
        </View>
        <View style={[styles.customSetupGroup, { borderTopColor: colors.border }]}>
          <View style={styles.customGroupHead}>
            <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Credential</Text>
            <Text style={[styles.mutedSmall, { color: credentialReady && endpointReady ? colors.statusSuccess : colors.foregroundMuted }]}>{credentialState}</Text>
          </View>
          <Field colors={colors} label="Custom provider API key"
            hint="Write-only; stored at slp-runtime/state/omniroute.key with private permissions"
            value={omni.keyInput} onChangeText={omni.setKeyInput} placeholder="Enter a new key"
            disabled={!omni.fresh || !target || omni.keyBusy || omni.dirty} secure />
          <View style={styles.chipRow}>
            <Button colors={colors} label={omni.keyBusy ? "Working…" : "Save API key"}
              disabled={!omni.fresh || !target || omni.keyBusy || omni.dirty || omni.keyInput.trim() === ""}
              onPress={() => void omni.saveKey(omni.keyInput.trim())} />
            <Button colors={colors} label="Remove API key"
              disabled={!omni.fresh || !target || omni.keyBusy || omni.dirty || omni.view.hasKey !== true}
              onPress={() => void omni.saveKey(null)} />
          </View>
        </View>
      </View>

      <View style={[styles.customCatalogDock, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
        <View style={styles.customCatalogHead}>
          <View style={styles.customSectionHeading}>
            <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>Model catalog</Text>
            <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Cached models feed the dropdowns in Profiles and Peer Pool.</Text>
          </View>
          {catalogReady ? <Badge colors={colors} label={`${omni.view.models.length} cached`} tone="good" /> : null}
        </View>
        <View style={styles.customCatalogMeasure}>
          <Text style={[styles.customCatalogCount, { color: colors.foreground }]}>{omni.view.models.length}</Text>
          <Text style={[styles.muted, { color: colors.foregroundMuted }]}>models available</Text>
        </View>
        {omni.view.error ? <View style={[styles.customCatalogError, { backgroundColor: colors.surface2 }]} accessibilityLiveRegion="polite">
          <Text style={[styles.fieldLabel, { color: colors.statusDanger }]}>Model discovery failed</Text>
          <Text style={[styles.mutedSmall, { color: colors.statusDanger }]}>{omni.view.error}</Text>
        </View> : null}
        <View style={styles.customFactList}>
          <View style={[styles.customFactRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Endpoint</Text>
            <Text style={[styles.fieldLabel, { color: endpointReady ? colors.statusSuccess : colors.statusWarning }]}>{endpointReady ? "Saved" : "Not saved"}</Text>
          </View>
          <View style={[styles.customFactRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Credential</Text>
            <Text style={[styles.fieldLabel, { color: credentialReady && endpointReady ? colors.statusSuccess : colors.foreground }]}>{credentialState}</Text>
          </View>
          <View style={[styles.customFactRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Catalog</Text>
            <Text style={[styles.fieldLabel, { color: catalogReady ? colors.statusSuccess : colors.foreground }]}>{catalogState}</Text>
          </View>
        </View>
        <View style={styles.customCatalogAction}>
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Refresh after endpoint and credential are ready. Existing cached models remain available until a refresh succeeds.</Text>
          <Button colors={colors} kind={endpointReady && credentialReady ? "primary" : undefined}
            label={omni.refreshBusy ? "Loading models…" : "Refresh models"}
            disabled={!omni.fresh || !target || omni.refreshBusy || omni.dirty || !omni.view.configured || !omni.view.hasKey || !omni.view.sha256}
            onPress={() => void omni.refresh()} />
          {omni.result ? <Text style={[styles.mutedSmall, { color: colors.statusSuccess }]} accessibilityLiveRegion="polite">{omni.result}</Text> : null}
        </View>
      </View>
    </View>
  </View>;
}
