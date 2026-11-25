// @getpaseo/plugin/client boundary stub for node:test renders — the host
// supplies the real context; tests inject a minimal paseo surface instead.
export const paseoState = { current: null };

export function usePaseo() {
  if (paseoState.current === null) throw new Error("paseo stub: install a mock via paseoState.current");
  return paseoState.current;
}

export function useRpc(contract) {
  return input => usePaseo().rpc(contract, input);
}

export function useWorkspace(workspaceId, selector) {
  const id = typeof workspaceId === 'string' ? workspaceId : workspaceId?.id;
  const value = paseoState.current?.workspaces?.current?.(id);
  return value ? (selector ? selector(value) : value) : null;
}

export function useWorkspaces(query = {}) {
  let values = paseoState.current?.workspaces?.snapshots ?? [];
  if (query.hosts) values = values.filter(value => query.hosts.includes(value.hostId));
  if (query.where) values = values.filter(query.where);
  if (typeof query.orderBy === 'function') values = [...values].sort(query.orderBy);
  return values.map(value => value.ref);
}

export function useAgent(agentId, selector) {
  const value = paseoState.current?.agents?.current?.(agentId);
  return value ? selector(value) : null;
}
