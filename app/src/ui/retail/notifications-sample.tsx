"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { NoticePreferences } from "../../retail/notification-contracts";
import type { DemoState, Role } from "../../retail/development/model";
import { reconcileSampleNotices, sampleNotices } from "../../retail/development/notices";
import { useLanguage } from "./i18n";
import { sectionFrom } from "./navigation";
import { NoticeProvider, type NoticeContext } from "./notifications";

const sampleDefault: NoticePreferences = { popups: "important" };

function useSampleFeed(state: DemoState, role: Role) {
  const { t } = useLanguage();
  const current = useMemo(() => sampleNotices(state, role, t), [state, role, t]);
  const [histories, setHistories] = useState<Partial<Record<Role, typeof current>>>({});
  const [preferences, setPreferences] = useState<Partial<Record<Role, NoticePreferences>>>({});
  const items = histories[role] ?? current;
  useEffect(() => setHistories((old) => ({ ...old, [role]: reconcileSampleNotices(old[role] ?? [], current) })), [current, role]);
  return {
    feed: { items, nextCursor: null, unreadCount: items.filter((item) => !item.read && !item.dismissed).length },
    preferences: preferences[role] ?? sampleDefault, currency: "MYR", timeZone: "Asia/Kuala_Lumpur", sample: true, settings: role === "Owner",
    canOpen: (path) => role === "Owner" || ["orders", "inventory"].includes(sectionFrom(path).section ?? ""),
    update: async (id, action) => {
      setHistories((old) => ({ ...old, [role]: (old[role] ?? current).map((item) => item.id === id ? { ...item, read: true, dismissed: item.dismissed || action === "dismiss" } : item) }));
      return true;
    },
    savePreferences: role === "Owner" ? async (values) => { setPreferences((old) => ({ ...old, [role]: values })); return true; } : undefined,
  } satisfies NoticeContext;
}

export function SampleNotifications({ state, role, children }: { state: DemoState; role: Role; children: ReactNode }) {
  const value = useSampleFeed(state, role);
  return <NoticeProvider key={role} value={value}>{children}</NoticeProvider>;
}

