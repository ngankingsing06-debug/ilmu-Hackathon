"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Command, CommandResult, Commands, ReadQuery, ReadResult, Resource, RetailSession } from "./contracts";
import { RetailApiError, type RetailService } from "./service";

export const pageSize = 25;
const localizedResources = new Set<Resource>(["dashboard", "forecast", "basket", "risks", "replenishment", "comparison", "promotionCandidates", "stockRecovery", "stockRecoveryCases", "purchasePlans", "purchasePlanPreview", "reports", "supplierConversations", "tradingSignals"]);
export type Remote<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "error"; error: Error };

export type LiveContextValue = {
  service: RetailService;
  session: RetailSession;
  locale: string;
  revision: number;
  saving: boolean;
  go: (path: string) => void;
  onUnauthorized: () => void;
  submit: <C extends Command>(action: C, input: Commands[C], message?: string) => Promise<CommandResult<C> | undefined>;
};

const LiveContext = createContext<LiveContextValue | null>(null);

export function LiveProvider({ value, children }: { value: LiveContextValue; children: ReactNode }) {
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useRetail() {
  const value = useContext(LiveContext);
  if (!value) throw new Error("LiveProvider is missing.");
  return value;
}

export function useRead<R extends Resource>(resource: R, query: ReadQuery = {}, enabled = true, pollMs?: number) {
  const { service, revision, onUnauthorized, locale } = useRetail();
  const queryKey = JSON.stringify(query);
  const [attempt, setAttempt] = useState(0);
  const [poll, setPoll] = useState(0);
  useEffect(() => {
    if (!enabled || !pollMs) return;
    const refresh = () => { if (!document.hidden) setPoll((value) => value + 1); };
    const interval = window.setInterval(refresh, pollMs);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", refresh); };
  }, [enabled, pollMs]);
  const key = `${resource}:${queryKey}:${revision}:${attempt}:${localizedResources.has(resource) ? locale : ""}`;
  const [remote, setRemote] = useState<{ key: string; result: Remote<ReadResult<R>> }>();

  useEffect(() => {
    if (!enabled) return;
    const control = new AbortController();
    void service.read(resource, JSON.parse(queryKey) as ReadQuery, control.signal).then(
      (data) => { if (!control.signal.aborted) setRemote({ key, result: { status: "ready", data } }); },
      (failure: unknown) => {
        if (control.signal.aborted) return;
        const error = failure instanceof Error ? failure : new Error("Could not load this data.");
        if (error instanceof RetailApiError && error.status === 401) onUnauthorized();
        setRemote({ key, result: { status: "error", error } });
      },
    );
    return () => control.abort();
  }, [service, resource, queryKey, key, enabled, onUnauthorized, poll]);

  const result: Remote<ReadResult<R>> = enabled && remote?.key === key ? remote.result : { status: "loading" };
  return { result, retry: () => setAttempt((value) => value + 1) };
}
