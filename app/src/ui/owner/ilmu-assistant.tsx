"use client";

import { createContext, Suspense, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { IlmuAnswer, IlmuMessage, IlmuPlanAnswer, IlmuProposal, IlmuRan, IlmuReport, IlmuStep } from "../../packages/screens/assistant";
import { Icon } from "../icons";
import { useLanguage } from "../language";
import { translate } from "../locale";
import { findMark, pause, useIlmuCursor, visibleMark } from "./ilmu-cursor";
import { RECIPES, type RecipeAct, type RecipeStep } from "./ilmu-recipes";
import { pendingOwnerSave } from "./use-saves";

const IlmuContext = createContext<{
  open: boolean;
  interactive: boolean;
  toggle: (trigger: HTMLButtonElement) => void;
} | null>(null);

const PROMPTS = ["Connect my POS and the shop's data", "Arrange tomorrow's order with Suppliers", "Find butter, then open Purchases"] as const;
type Translate = (key: string, values?: Record<string, number | string>) => string;
type Phase = "planning" | "running" | "confirm" | "saving" | "reporting";
type QuotePreview = { ok: true; requests: { supplier: string; items: string[] }[]; skipped: number; only: number[] | null; unknown: string[] } | { ok: false; message: string };

/** One line of the run card: a recipe step, or one of ILMU's single steps. */
type Unit = { label: string } & ({ kind: "step"; step: IlmuStep } | { kind: "recipe"; step: RecipeStep; /** Ask only these Suppliers (Q63). */ suppliers?: string[] });
type UnitState = "pending" | "now" | "you" | "done" | "skipped" | "failed" | "stopped";
/** What the run card shows (design pic/ilmu-agent/01–04): the title, each step's state, and what ILMU waits for. */
type Run = {
  title: string;
  units: Unit[];
  states: UnitState[];
  /** The Owner's turn: a field or button to use, a question, or a change to confirm. */
  waiting: null | { kind: "you"; say: string } | { kind: "ask"; requests: { supplier: string; items: string[] }[]; skipped: number } | { kind: "change" };
  /** ILMU's own check after the steps ran: is what the Owner asked for really done (Q63)? Unset until it has answered. */
  met?: boolean;
};

function stepLabel(step: IlmuStep, t: Translate, pageTitles: Record<string, string>): string {
  switch (step.action) {
    case "navigate": return t("Open {page}", { page: t(pageTitles[step.page] ?? step.page) });
    case "catalog": return t("Find {product} in Catalog", { product: step.query });
    case "orders": return t("Filter {page}", { page: t(step.view === "customers" ? "Customer orders" : "Purchases") });
    case "order": return t("Open order {order}", { order: step.number });
    case "pickup_ready": return t("Mark {order} ready for pickup", { order: step.number });
    case "set_restock": return t("Set {product} to {count} packs", { product: step.query, count: step.planned });
    case "adjust_restock": return t("Adjust tomorrow’s plan for {product}", { product: step.query });
    case "draft_purchase": return step.supplier ? t("Prepare a purchase draft for {supplier}", { supplier: step.supplier }) : t("Prepare a purchase draft");
    case "recipe": return t(RECIPES[step.name].title);
  }
}

const DONE = "✓ ";

function RouteObserver({ onCommit }: { onCommit: (href: string) => void }) {
  const path = usePathname();
  const params = useSearchParams();
  const query = params.toString();
  useEffect(() => onCommit(query ? `${path}?${query}` : path), [path, query, onCommit]);
  return null;
}

export function IlmuTrigger({ className }: { className: string }) {
  const assistant = useContext(IlmuContext);
  if (!assistant) return null;
  return (
    <button type="button" className={`${className} ilmu-trigger`} disabled={!assistant.interactive} aria-expanded={assistant.open} aria-controls={assistant.open ? "ilmu-assistant" : undefined}
      onClick={(event) => assistant.toggle(event.currentTarget)}>
      <Icon name="sparkle" /><span>ILMU</span>
    </button>
  );
}

/** The run card (the user's sidebar design, 2026-12-07): task progress with a % badge, a purple bar and each step's
 * state in words; in the pill (`compact`) only the head, the bar and what ILMU waits for. */
function RunCard({ run, t, compact, checking, onContinue, onStop, onOpen }: {
  run: Run; t: Translate; compact?: boolean; /** The steps ran; ILMU is checking them against the request. */ checking?: boolean;
  onContinue: () => void; onStop: () => void; onOpen?: () => void;
}) {
  const total = run.units.length;
  const at = run.states.findIndex((s) => s === "now" || s === "you" || s === "failed" || s === "stopped");
  const finished = run.states.filter((s) => s === "done" || s === "skipped").length;
  const ended = run.states.every((s) => s === "done" || s === "skipped");
  const halted = run.states.some((s) => s === "failed" || s === "stopped");
  const waiting = run.waiting;
  const percent = Math.round((finished / total) * 100);
  // Every step ran, but that is not yet "done": ILMU says whether what the Owner asked for is done (Q63).
  const open = ended && (checking || run.met === false);
  const status = open ? (checking ? "Checking…" : "Not finished yet") : ended ? "Done" : halted ? "Stopped" : waiting ? "Waiting for you" : "In progress";
  const tone = open ? "run" : ended ? "done" : halted ? "halted" : waiting ? "wait" : "run";
  const now = waiting?.kind === "ask" ? t("Waiting for you: send the quote requests?")
    : waiting?.kind === "change" ? t("Waiting for you: confirm the change")
    : waiting ? waiting.say : null;
  const words: Record<UnitState, string> = { pending: "Pending", now: "In progress…", you: "Waiting for you", done: "Done", skipped: "Skipped", failed: "Failed", stopped: "Stopped" };
  return (
    <section className={`ilmu-run${compact ? " compact" : ""}`} aria-label={t("Task progress")}>
      <div className="ilmu-run-head">
        <span className="ilmu-run-icon" aria-hidden="true"><Icon name={ended && !open ? "check" : "progress"} size={16} /></span>
        <b>{t("Task progress")}</b>
        <span className="ilmu-badge" data-tone={tone}>{open ? t(status) : t("{status} · {percent}%", { status: t(status), percent })}</span>
      </div>
      <p className="ilmu-run-title">{run.title}</p>
      <div className="ilmu-bar" data-tone={tone} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={run.title}>
        <i style={{ width: `${Math.max(3, percent)}%` }} />
      </div>
      {now && <p className="ilmu-now" role="status"><Icon name="info" size={15} />{now}</p>}
      {!compact && (
        <ol className="ilmu-steps">
          {run.units.map((unit, i) => {
            const s = run.states[i]!;
            return (
              <li key={i} data-state={s} aria-current={i === at ? "step" : undefined}>
                <span className="m" aria-hidden="true">{s === "done" ? <Icon name="check" size={12} stroke={3} /> : s === "failed" || s === "stopped" ? "!" : null}</span>
                <span className="l">{unit.label}</span>
                <small>{s === "now" && <i className="ilmu-spin" aria-hidden="true" />}{s === "done" && "✓ "}{t(halted && s === "pending" ? "Not run" : words[s])}</small>
              </li>
            );
          })}
        </ol>
      )}
      {!ended && !halted && (
        <div className="ilmu-run-actions">
          {waiting?.kind === "you" && <button type="button" className="ilmu-btn primary" onClick={onContinue}>{t("Continue")}</button>}
          {compact && onOpen && <button type="button" className={`ilmu-btn${waiting?.kind === "ask" ? " primary" : ""}`} onClick={onOpen}>{t(waiting?.kind === "ask" ? "See the order plan" : "Open ILMU")}</button>}
          <button type="button" className="ilmu-btn quiet" onClick={onStop}>{t("Stop task")}</button>
        </div>
      )}
    </section>
  );
}

/** Who gets a quote request, asked once before anything is sent (grilling-log Q61; the user's design: "Order plan (tomorrow)"). */
function OrderPlanCard({ ask, t, onAnswer }: {
  ask: { requests: { supplier: string; items: string[] }[]; skipped: number }; t: Translate; onAnswer: (yes: boolean) => void;
}) {
  const count = ask.requests.length;
  return (
    <section className="ilmu-plan" aria-label={t("Order plan (tomorrow)")}>
      <header>
        <span className="ilmu-plan-icon" aria-hidden="true"><Icon name="cart" size={17} /></span>
        <b>{t("Order plan (tomorrow)")}</b>
        <span className="ilmu-plan-count">{t(count === 1 ? "1 Supplier" : "{count} Suppliers", { count })}</span>
      </header>
      <p>{t("Send quote requests to these Suppliers?")}</p>
      <ul>
        {ask.requests.map((r) => (
          <li key={r.supplier}>
            <details>
              <summary>
                <span className="ilmu-plan-box" aria-hidden="true"><Icon name="box" size={16} /></span>
                <b>{r.supplier}</b>
                <span>{t(r.items.length === 1 ? "1 item" : "{count} items", { count: r.items.length })}</span>
                <Icon name="right" size={16} />
              </summary>
              <p>{r.items.join(", ")}</p>
            </details>
          </li>
        ))}
      </ul>
      {ask.skipped > 0 && <small>{t(ask.skipped === 1 ? "1 item is not asked: no price limit, or nobody to ask." : "{count} items are not asked: no price limit, or nobody to ask.", { count: ask.skipped })}</small>}
      <small>{t("They go out on Telegram. A Supplier who has not tapped their link gets it when they do.")}</small>
      <div className="ilmu-run-actions">
        <button type="button" className="ilmu-btn primary" onClick={() => onAnswer(true)}>{t("Send quote requests")}</button>
        <button type="button" className="ilmu-btn" onClick={() => onAnswer(false)}>{t("Not now")}</button>
      </div>
    </section>
  );
}

export function IlmuAssistant({ children, enabled, pageTitles, plan, runStep, apply, quotePreview, askQuotes, report }: {
  children: ReactNode;
  enabled: boolean;
  pageTitles: Record<string, string>;
  plan: (messages: IlmuMessage[], currentPath: string) => Promise<IlmuPlanAnswer>;
  runStep: (step: IlmuStep) => Promise<IlmuAnswer>;
  apply: (proposal: IlmuProposal) => Promise<IlmuAnswer>;
  quotePreview: (suppliers?: string[]) => Promise<QuotePreview>;
  /** Sends quote requests to the named Suppliers only (their ids from the preview), after the Owner's tap. */
  askQuotes: (only: number[]) => Promise<IlmuAnswer>;
  /** ILMU's closing message: what really happened against what was asked. */
  report: (ran: IlmuRan) => Promise<IlmuReport | null>;
}) {
  const [open, setOpen] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const [history, setHistory] = useState<IlmuMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [phase, setPhase] = useState<Phase>();
  const [run, setRun] = useState<Run>();
  const [proposal, setProposal] = useState<IlmuProposal>();
  const active = useRef<AbortController | null>(null);
  const confirm = useRef<((value: boolean) => void) | null>(null);
  const route = useRef({ href: "", receive: null as ((href: string) => void) | null });
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLDetailsElement>(null);
  /** What the app said while a run was going, for ILMU's closing message. */
  const notes = useRef<string[] | null>(null);
  const router = useRouter();
  const locale = useLanguage();
  const cursor = useIlmuCursor();
  const t = (key: string, values?: Record<string, number | string>) => translate(locale, key, values);

  function close() {
    setOpen(false);
    if (trigger.current?.isConnected) trigger.current.focus();
  }

  function toggle(button: HTMLButtonElement) {
    trigger.current = button;
    if (open) close();
    else setOpen(true);
  }

  useEffect(() => setInteractive(true), []);
  useEffect(() => () => {
    active.current?.abort();
    confirm.current?.(false);
  }, []);

  useEffect(() => {
    if (open) (enabled ? input.current : closeButton.current)?.focus();
  }, [open, enabled]);

  useEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history, phase, proposal, run, open]);

  const reply = (message: string) => {
    notes.current?.push(message.slice(0, 1800));
    setHistory((entries) => [...entries.slice(-29), { role: "assistant", content: message }]);
  };

  function stop() {
    active.current?.abort();
    confirm.current?.(false);
  }

  function onRouteCommit(href: string) {
    route.current.href = href;
    route.current.receive?.(href);
  }

  /** Resolves when the page at `matches` has committed (after a click on a link, or a push). */
  function arrival(matches: (href: string) => boolean, signal: AbortSignal) {
    return new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => finish(false), 20_000);
      function finish(arrived: boolean) {
        window.clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        route.current.receive = null;
        resolve(arrived);
      }
      const abort = () => finish(false);
      signal.addEventListener("abort", abort, { once: true });
      route.current.receive = (current) => { if (matches(current)) finish(true); };
      if (signal.aborted) abort();
    });
  }

  /** A single step's page: the cursor goes to that page in the rail first (when the rail shows it), then it opens. */
  async function openPage(href: string, signal: AbortSignal) {
    const url = new URL(href, window.location.origin);
    const search = url.searchParams.toString();
    const expected = url.pathname + (search ? `?${search}` : "");
    if (expected === route.current.href) return true;
    const view = url.searchParams.get("view");
    const rail = (view && visibleMark(`nav:${url.pathname}?view=${view}`)) || visibleMark(`nav:${url.pathname}`);
    if (rail) {
      await cursor.moveTo(rail, null, signal);
      await cursor.click(signal);
    }
    if (signal.aborted) return false;
    const arrived = arrival((current) => current === expected, signal);
    router.push(href);
    const result = await arrived;
    if (!result && !signal.aborted) reply(t("The page did not finish opening. The task stopped here."));
    return result;
  }

  async function readyToAct(signal: AbortSignal) {
    const pending = pendingOwnerSave();
    if (pending && !(await pending)) {
      reply(t("Your page changes could not be saved. Check them before using ILMU."));
      return false;
    }
    return !signal.aborted;
  }

  async function handleAnswer(answer: IlmuAnswer, signal: AbortSignal, saved = false) {
    if (signal.aborted) return false;
    if (!answer.ok || saved) reply(answer.message);
    if (!answer.ok) return false;
    if (answer.href && (!(await readyToAct(signal)) || !(await openPage(answer.href, signal)))) return false;
    if (!saved) reply(answer.message);
    return true;
  }

  /** Waits for the Owner: Continue (or Yes) resolves true; Stop, Not now or a met condition end it too. */
  function ownerTurn(signal: AbortSignal, met?: () => boolean) {
    return new Promise<boolean>((resolve) => {
      let timer = 0;
      const finish = (value: boolean) => {
        window.clearInterval(timer);
        confirm.current = null;
        resolve(value);
      };
      confirm.current = finish;
      if (met) timer = window.setInterval(() => { if (met()) finish(true); }, 400);
      signal.addEventListener("abort", () => finish(false), { once: true });
    });
  }

  /** One act of a recipe on the real page. Returns false when the run must stop (the reason is already said), and
   * "nothing" when there was nothing to do (nobody to ask): the step is skipped, not failed; "declined" when the Owner
   * said Not now: the run stops there, by their choice. */
  async function act(a: RecipeAct, label: string, signal: AbortSignal, setWaiting: (w: Run["waiting"]) => void, suppliers?: string[]): Promise<boolean | "nothing" | "declined"> {
    const el = await findMark(a.mark, a.do === "wait" ? a.seconds : 8, signal);
    if (signal.aborted) return false;
    if (!el) {
      reply(a.do === "wait" ? t(a.missing) : a.do === "you" && a.missing ? t(a.missing) : t("I could not find this on the page: {step}. Finish it yourself, or ask me again.", { step: label }));
      return false;
    }
    if (a.do === "wait") return true;
    if (a.do === "click") {
      await cursor.moveTo(el, null, signal);
      await cursor.click(signal);
      if (signal.aborted) return false;
      const arrived = a.to ? arrival((current) => current.split("?")[0] === a.to, signal) : null;
      el.click();
      if (arrived && !(await arrived)) {
        if (!signal.aborted) reply(t("The page did not finish opening. The task stopped here."));
        return false;
      }
      if (a.settle) await settled(el, signal);
      return !signal.aborted;
    }
    if (a.do === "you") {
      await cursor.moveTo(el, t(a.say), signal);
      setWaiting({ kind: "you", say: t(a.say) });
      const met = a.until?.filled ? () => ((visibleMark(a.until!.filled!) as HTMLInputElement | null)?.value.trim().length ?? 0) >= 8
        : a.until?.appears ? () => visibleMark(a.until!.appears!) !== null
        : a.until?.gone ? () => visibleMark(a.until!.gone!) === null : undefined;
      const ok = await ownerTurn(signal, met);
      setWaiting(null);
      return ok && !signal.aborted;
    }
    // ask: who gets what, then the cursor sends only after the Owner says yes (Q61).
    await cursor.moveTo(el, null, signal);
    const preview = await quotePreview(suppliers);
    if (signal.aborted) return false;
    if (!preview.ok) { reply(preview.message); return false; }
    if (preview.unknown.length) reply(t("Nothing to ask {suppliers} for now: nothing of theirs is on the buy list, or they wait on an earlier request.", { suppliers: preview.unknown.join(", ") }));
    if (!preview.requests.length) {
      if (!preview.unknown.length) reply(t("Nobody to ask now: every item has a quote, a contract, or no price limit."));
      return "nothing";
    }
    setWaiting({ kind: "ask", requests: preview.requests, skipped: preview.skipped });
    const yes = await ownerTurn(signal);
    setWaiting(null);
    if (!yes) {
      if (signal.aborted) return false;
      reply(t("Nothing was sent."));
      return "declined";
    }
    if (preview.only) {
      // Only the Suppliers the Owner named: the page's button asks everyone, so their tap in the panel sends this one.
      const sent = await askQuotes(preview.only);
      if (signal.aborted) return false;
      reply(sent.message);
      if (sent.ok) router.refresh();
      return sent.ok;
    }
    await cursor.click(signal);
    el.click();
    await settled(el, signal);
    const done = el.closest("form")?.querySelector(".act-done")?.textContent?.trim();
    if (done) reply(done);
    return !signal.aborted;
  }

  /** A form button is busy while its action runs. */
  async function settled(el: HTMLElement, signal: AbortSignal) {
    await pause(300, signal);
    const until = Date.now() + 45_000;
    while (!signal.aborted && el.isConnected && el.getAttribute("aria-busy") === "true" && Date.now() < until) await pause(250, signal);
  }

  async function execute(messages: IlmuMessage[]) {
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setPhase("planning");
    setRun(undefined);
    let current: Run | undefined;
    const show = (next: Run) => { current = next; setRun(next); };
    const state = (i: number, s: UnitState) => current && show({ ...current, states: current.states.map((x, j) => (j === i ? s : x)) });
    const setWaiting = (waiting: Run["waiting"]) => current && show({ ...current, waiting });
    let finishedRecipe: string | null = null;
    let nothingDone = false;
    let goal: string | undefined;
    let finished = false;
    notes.current = [];
    try {
      if (!(await readyToAct(signal))) return;
      const response = await plan(messages, route.current.href || window.location.pathname);
      if (signal.aborted) return;
      if (!response.ok) { reply(response.message); return; }
      if (response.plan.say) reply(response.plan.say);
      const steps = response.plan.steps;
      if (!steps.length) return;
      const units: Unit[] = steps.flatMap((step): Unit[] => step.action === "recipe"
        ? RECIPES[step.name].steps.map((s) => ({ kind: "recipe", step: s, label: t(s.label), suppliers: step.suppliers }))
        : [{ kind: "step", step, label: stepLabel(step, t, pageTitles) }]);
      const recipe = steps.find((s) => s.action === "recipe");
      goal = response.plan.goal;
      const named = recipe?.action === "recipe" && recipe.suppliers ? `${t(RECIPES[recipe.name].title)} · ${recipe.suppliers.join(", ")}` : null;
      show({ title: goal ?? named ?? (recipe?.action === "recipe" ? t(RECIPES[recipe.name].title) : t("Your request")), units, states: units.map(() => "pending"), waiting: null });
      // On a phone the panel covers the page: close it, the pill keeps the run in sight.
      if (recipe && window.matchMedia("(max-width: 1023px)").matches) setOpen(false);
      setPhase("running");
      for (const [i, unit] of units.entries()) {
        if (!(await readyToAct(signal))) return;
        state(i, "now");
        if (unit.kind === "recipe") {
          if (unit.step.skipIf?.some((mark) => visibleMark(mark))) { state(i, "skipped"); continue; }
          if (unit.step.onlyIf) {
            const found = await Promise.all(unit.step.onlyIf.map((mark) => findMark(mark, 2, signal)));
            if (signal.aborted) return;
            if (!found.some(Boolean)) { state(i, "skipped"); continue; }
          }
          let nothing = false;
          for (const a of unit.step.acts) {
            if (a.do === "you" || a.do === "ask") state(i, "you");
            const result = await act(a, unit.label, signal, setWaiting, unit.suppliers);
            if (result === "nothing") { nothing = true; break; }
            if (result === "declined") { state(i, "stopped"); return; }
            if (!result) { state(i, signal.aborted ? "stopped" : "failed"); return; }
            state(i, "now");
          }
          if (nothing) { nothingDone = true; state(i, "skipped"); continue; }
        } else {
          const answer = await runStep(unit.step);
          if (!(await handleAnswer(answer, signal)) || !answer.ok) { state(i, signal.aborted ? "stopped" : "failed"); return; }
          if (answer.proposal) {
            const change = answer.proposal;
            setProposal(change);
            setPhase("confirm");
            state(i, "you");
            setWaiting({ kind: "change" });
            const approved = await ownerTurn(signal);
            setProposal(undefined);
            setWaiting(null);
            if (!approved || !(await readyToAct(signal))) { state(i, "stopped"); return; }
            setPhase("saving");
            if (!(await handleAnswer(await apply(change), signal, true))) { state(i, "failed"); return; }
            setPhase("running");
          }
        }
        state(i, "done");
        // What really ran goes into the conversation, so ILMU never claims more (diagnosis 2026-12-07).
        reply(DONE + unit.label);
      }
      finishedRecipe = recipe?.action === "recipe" && !nothingDone ? t(RECIPES[recipe.name].done) : null;
      finished = true;
      // Every step ran. Whether that did what the Owner asked is ILMU's to say, from what really happened (Q63).
      cursor.hide();
      setPhase("reporting");
      const request = messages.at(-1)!.content;
      const ran = current as Run | undefined;
      const closing = ran ? await report({
        request, ...(goal ? { goal } : {}),
        steps: ran.units.map((unit, i) => ({ label: unit.label, state: ran.states[i] === "done" ? "done" as const : "skipped" as const })),
        notes: [...notes.current, ...(finishedRecipe ? [finishedRecipe] : [])].slice(-30),
      }).catch(() => null) : null;
      if (signal.aborted) return;
      if (closing) {
        finishedRecipe = null;
        reply(closing.say);
        if (current) show({ ...(current as Run), met: closing.met });
      }
    } catch {
      if (!signal.aborted) reply(t("ILMU could not finish this step. Check the page before trying again."));
      current?.states.forEach((s, i) => { if (s === "now" || s === "you") state(i, "failed"); });
    } finally {
      if (finishedRecipe) reply(finishedRecipe);
      if (signal.aborted) {
        reply(t("Task stopped."));
        // Only the step that was running stops; the ones after it never ran and stay as they were.
        current?.states.forEach((s, i) => { if (s === "now" || s === "you") state(i, "stopped"); });
      }
      cursor.hide();
      notes.current = null;
      active.current = null;
      setPhase(undefined);
      setProposal(undefined);
      if (current) setRun({ ...current, waiting: null });
    }
  }

  function submit(message: string) {
    const content = message.trim();
    if (!content || !enabled || active.current) return;
    const next: IlmuMessage[] = [...history.slice(-29), { role: "user", content }];
    setHistory(next);
    setDraft("");
    void execute(next.slice(-9));
  }

  function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit(draft);
  }

  const card = (compact: boolean) => run && (
    <RunCard run={run} t={t} compact={compact} checking={phase === "reporting"} onContinue={() => confirm.current?.(true)} onStop={stop}
      onOpen={compact ? () => setOpen(true) : undefined} />
  );

  function newConversation() {
    if (active.current) return;
    setHistory([]);
    setRun(undefined);
    input.current?.focus();
  }

  return (
    <IlmuContext.Provider value={{ open, interactive, toggle }}>
      <Suspense fallback={null}><RouteObserver onCommit={onRouteCommit} /></Suspense>
      {children}
      {cursor.layer}
      {!open && phase && run && <div className="ilmu-pill">{card(true)}</div>}
      {open && (
        <aside className="ilmu-panel" id="ilmu-assistant" aria-labelledby="ilmu-title" onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}>
          <header className="ilmu-panel-head">
            <h2 id="ilmu-title"><Icon name="sparkle" size={22} />ILMU</h2>
            {enabled && <button type="button" className="round-btn" aria-label={t("New conversation")} title={t("New conversation")} disabled={Boolean(phase)} onClick={newConversation}><Icon name="compose" size={19} /></button>}
            <button ref={closeButton} type="button" className="round-btn" aria-label={t("Close ILMU")} title={t("Close ILMU")} onClick={close}><Icon name="x" size={20} /></button>
          </header>
          {enabled && <details className="ilmu-chip" ref={chip}>
            <summary><Icon name="cart" size={15} />{t("Restock Assistant")}<Icon name="down" size={15} /></summary>
            <div className="ilmu-chip-menu" role="group" aria-label={t("Quick tasks")}>
              {PROMPTS.map((prompt) => <button key={prompt} type="button" disabled={Boolean(phase)} onClick={() => { chip.current?.removeAttribute("open"); submit(t(prompt)); }}>{t(prompt)}</button>)}
            </div>
          </details>}
          <div className="ilmu-log" ref={log} role="log" aria-label={t("Conversation")}>
            {!enabled ? <p className="ilmu-note">{t("ILMU is not connected for this shop.")}</p> : (
              <>
                {!history.length && <div className="ilmu-start">
                  <div className="ilmu-row"><span className="ilmu-avatar" aria-hidden="true"><Icon name="sparkle" size={16} /></span>
                    <div className="ilmu-message ilmu-assistant"><p>{t("What would you like to do in Stockvia?")}</p></div></div>
                  <div className="ilmu-prompts">
                    {PROMPTS.map((prompt) => <button key={prompt} type="button" onClick={() => submit(t(prompt))}>{t(prompt)}</button>)}
                  </div>
                </div>}
                {history.map((message, index) => message.role === "assistant" && message.content.startsWith(DONE)
                  ? <p className="ilmu-done-line" key={index}>{message.content.slice(DONE.length)}</p>
                  : message.role === "assistant" ? (
                    <div className="ilmu-row" key={index}>
                      <span className="ilmu-avatar" aria-hidden="true"><Icon name="sparkle" size={16} /></span>
                      <div className="ilmu-message ilmu-assistant"><span className="visually-hidden">ILMU</span><p>{message.content}</p></div>
                    </div>
                  ) : (
                    <div className="ilmu-message ilmu-user" key={index}><span className="visually-hidden">{t("You")}</span><p>{message.content}</p></div>
                  ))}
                {card(false)}
                {run?.waiting?.kind === "ask" && <OrderPlanCard ask={run.waiting} t={t} onAnswer={(yes) => confirm.current?.(yes)} />}
                {proposal && <section className="ilmu-proposal" aria-label={t("Confirm this change")}>
                  {proposal.action === "restock" ? <>
                    <b>{proposal.product}</b>
                    <p className="num">{t("{from} → {to} packs", { from: proposal.previous, to: proposal.planned })}</p>
                  </> : <b>{t("Mark {order} ready for pickup", { order: proposal.number })}</b>}
                  <div className="ilmu-run-actions">
                    <button type="button" className="ilmu-btn primary" onClick={() => confirm.current?.(true)}>{t("Confirm and continue")}</button>
                    <button type="button" className="ilmu-btn quiet" onClick={stop}>{t("Stop task")}</button>
                  </div>
                </section>}
                {(phase === "planning" || phase === "saving" || phase === "reporting") && <div className="ilmu-progress">
                  <p className="ilmu-note" role="status"><i className="ilmu-spin" aria-hidden="true" />{t(phase === "saving" ? "Saving change…" : phase === "reporting" ? "Checking what was done…" : "ILMU is working…")}</p>
                  {phase === "planning" && <button type="button" className="ilmu-btn quiet" onClick={stop}>{t("Stop task")}</button>}
                </div>}
              </>
            )}
          </div>
          {enabled && <form className="ilmu-compose" onSubmit={ask}>
            <div className="ilmu-composer-card">
              <label className="visually-hidden" htmlFor="ilmu-message">{t("Ask ILMU")}</label>
              <textarea ref={input} id="ilmu-message" value={draft} onChange={(event) => setDraft(event.target.value)}
                maxLength={1200} rows={2} placeholder={t("Ask ILMU…")} onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                    event.preventDefault();
                    submit(draft);
                  }
                }} />
              <button type="submit" className="ilmu-send" aria-label={t("Send")} title={t("Send")} disabled={Boolean(phase) || !draft.trim()}><Icon name="send" size={19} stroke={2.4} /></button>
            </div>
          </form>}
        </aside>
      )}
    </IlmuContext.Provider>
  );
}
