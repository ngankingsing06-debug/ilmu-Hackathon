import { describe, expect, it } from "vitest";
import type { RetailNotice } from "../notification-contracts";
import { createDemoState } from "./model";
import { reconcileSampleNotices, sampleNotices } from "./notices";

const signal: RetailNotice = {
  id: "supply:1", version: "1", alertVersion: 1, severity: "warning", category: "inventory",
  title: "Low stock", reason: "Below minimum", status: "action-required",
  createdAt: "2026-11-30T09:00:00+08:00", read: false, dismissed: false,
};

describe("sample notification lifecycle", () => {
  it("keeps the business issue open after reading, escalates once and retains resolved history", () => {
    const read = { ...signal, read: true };
    expect(reconcileSampleNotices([read], [signal])[0]).toMatchObject({ read: true, status: "action-required", alertVersion: 1 });
    const critical = { ...signal, severity: "critical" as const };
    const escalated = reconcileSampleNotices([read], [critical]);
    expect(escalated[0]).toMatchObject({ read: false, alertVersion: 2 });
    expect(reconcileSampleNotices(escalated, [critical])[0]?.alertVersion).toBe(2);
    expect(reconcileSampleNotices(escalated, [])[0]?.status).toBe("resolved");
  });

  it("omits procurement and financial exposure for staff", () => {
    const state = createDemoState();
    const translate = (message: string) => message;
    const staff = sampleNotices(state, "Staff", translate);
    expect(staff.every((item) => item.category === "inventory" && item.lossExposure === undefined)).toBe(true);
    expect(staff.some((item) => !!item.product?.batch)).toBe(true);
  });
});
