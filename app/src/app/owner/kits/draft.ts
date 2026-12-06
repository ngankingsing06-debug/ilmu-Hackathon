import type { KitDraft } from "../../../packages/screens/shop";

/**
 * The Owner's kit choices travel in the page's own fields (no draft table): `recipe`, `batch`, `x.<ingredient>`
 * (a swap to a product id), `rm` (ingredients taken out) and `ok` (proposed matches confirmed). The same
 * fields feed the page (GET) and the publish action (POST), so what is published is what was on the screen.
 */
type Source = { get(name: string): unknown; getAll(name: string): unknown[]; keys(): Iterable<string> };

export function draftFrom(source: Source): KitDraft | undefined {
  const recipe = String(source.get("recipe") ?? "").trim();
  if (!/^[a-z0-9-]{1,60}$/.test(recipe)) return undefined;
  const batch = Number(source.get("batch"));
  const swaps: Record<string, number> = {};
  for (const key of new Set(source.keys())) {
    if (!key.startsWith("x.")) continue;
    const id = Number(source.get(key));
    if (Number.isInteger(id) && id > 0) swaps[key.slice(2, 62)] = id;
  }
  const list = (name: string) => source.getAll(name).map((v) => String(v).slice(0, 60)).filter(Boolean).slice(0, 40);
  return { recipe, batch: Number.isInteger(batch) && batch > 0 ? batch : undefined, swaps, removed: list("rm"), confirmed: list("ok") };
}

/** searchParams (Next) as a Source. */
export function paramsSource(params: Record<string, string | string[] | undefined>): Source {
  const all = (name: string) => {
    const v = params[name];
    return v === undefined ? [] : Array.isArray(v) ? v : [v];
  };
  return { get: (name) => all(name)[0], getAll: all, keys: () => Object.keys(params) };
}

/** The draft as hidden fields, for the publish form. */
export function draftFields(draft: KitDraft, batch: number): [string, string][] {
  return [
    ["recipe", draft.recipe],
    ["batch", String(batch)],
    ...Object.entries(draft.swaps ?? {}).map(([k, v]): [string, string] => [`x.${k}`, String(v)]),
    ...(draft.removed ?? []).map((r): [string, string] => ["rm", r]),
    ...(draft.confirmed ?? []).map((c): [string, string] => ["ok", c]),
  ];
}

/** The page address for a draft (the "put back" and batch links). */
export function draftHref(festival: string, draft: KitDraft, batch: number, change: { batch?: number; putBack?: string } = {}): string {
  const q = new URLSearchParams({ f: festival });
  for (const [k, v] of draftFields({ ...draft, removed: (draft.removed ?? []).filter((r) => r !== change.putBack) }, change.batch ?? batch)) q.append(k, v);
  return `/owner/kits?${q.toString()}`;
}
