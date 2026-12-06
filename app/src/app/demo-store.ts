import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { openDemoStore, type DemoStore } from "../packages/screens/index";
import { demoStoreOptions } from "./demo-options";
import { appMode } from "./mode";
import { sandboxPool, SandboxesBusy, UnknownVisitor } from "./sandboxes";
import { unsign } from "./signed";

/**
 * One demo store per visitor (review r2 I-D, r3 I-1, r5 I-E): each judge's browser gets its own
 * sample bakery. The visitor's sandbox id is the signed `rp-demo` cookie, made only on the entry
 * screen (`newVisitor`). At most DEMO_SANDBOXES are alive at once (default 3; each is about 270 MB);
 * one left alone for 60 s makes room for a newcomer and is rebuilt from its change log when its
 * visitor comes back. When all are in use, the newcomer is told so on the entry screen.
 */
export const DEMO_COOKIE = "stockvia-demo";
const MAX_SANDBOXES = Math.max(1, Number(process.env.DEMO_SANDBOXES) || 3);
/** How long a sandbox must be left alone before a newcomer may take its place (default 60 s: open pages send heartbeats every 30 s, r7 I-1). */
export const IDLE_MS = Math.max(1, Number(process.env.DEMO_IDLE_SECONDS) || 60) * 1000;

const holder = globalThis as typeof globalThis & { stockviaPool?: ReturnType<typeof sandboxPool> };
/** The demo's sandboxes. The real shop (STOCKVIA_MODE=shop) has no demo code path: none is ever made there. */
function demoPool() {
  if (appMode(process.env) === "shop") throw new Error("Demo sandboxes are only in the demo.");
  return (holder.stockviaPool ??= (() => {
    // Warm up: the first visitor would otherwise wait for the sample bakery's one-time seed (r6 I-2).
    void openDemoStore(demoStoreOptions(process.env))
      .then((s) => s.close())
      .catch(() => {});
    return sandboxPool({ max: MAX_SANDBOXES, idleMs: IDLE_MS, open: () => openDemoStore(demoStoreOptions(process.env)) });
  })());
}
// Made when the server loads this module, as before, so the warm-up starts early (demo only).
if (appMode(process.env) === "demo") demoPool();

/** This visitor's page is open and in use (src/app/api/heartbeat): keep their sandbox. */
export async function heartbeat(): Promise<boolean> {
  if (appMode(process.env) === "shop") return false;
  const id = await visitorId();
  return id ? demoPool().touch(id) : false;
}

/** The visitor's sandbox id from the signed cookie, or null. */
export async function visitorId(): Promise<string | null> {
  return unsign((await cookies()).get(DEMO_COOKIE)?.value);
}

/** A visitor from the entry screen: their sandbox (new or still known). Throws SandboxesBusy. */
export async function newVisitor(id: string): Promise<DemoStore> {
  return demoPool().get(id, { create: true });
}

/** This visitor's store; a visitor with no (or an unknown) sandbox, or a full demo, goes to the entry screen. */
export async function demoStore(): Promise<DemoStore> {
  const pool = demoPool();
  const id = await visitorId();
  if (!id) redirect("/?expired=1");
  try {
    return await pool.get(id);
  } catch (e) {
    if (e instanceof SandboxesBusy) redirect("/?busy=1");
    if (e instanceof UnknownVisitor) redirect("/?expired=1");
    throw e;
  }
}
