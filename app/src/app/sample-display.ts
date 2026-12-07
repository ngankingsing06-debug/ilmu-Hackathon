/**
 * The sample shop's names on screen (user 2026-12-07). In the database every sample name starts with `SMP-`:
 * that is how the switch to the shop's own data finds and removes them (migrations 0029, 0039), so the data
 * keeps it. The screens show the names without it; the bar on every screen already says "Starter data".
 *
 * `withoutSamplePrefix(store, display)` wraps the store the pages use: what comes out has `SMP-` taken off,
 * and a name that goes back in (a link's product, a form's item) gets it back, so a lookup by name still
 * finds the row. Only screen parts are wrapped: signing in, tokens and webhooks pass straight through.
 */

const PREFIX = "SMP-";
/** SMP- at the start of a word: after the start, a space or an opening mark. */
const AT_WORD = /(^|[\s(["'“‘·•,:;])SMP-/g;
/** A WhatsApp link's prepared message (the text is URL-encoded, so it has no spaces of its own). */
const WHATSAPP = /^https:\/\/(wa\.me|api\.whatsapp\.com)\//;
/** SMP- at the start of a word in an encoded message: after `text=` or an encoded space, line break or mark. */
const AT_ENCODED_WORD = /(text=|%20|%0A|%0D|%28|%22|%2C|%3A|\+)SMP-/gi;

export interface SampleDisplay {
  /** The text as the screens show it. */
  shown(text: string): string;
  /** The database's name for a name the screens showed; any other text as it is. */
  real(text: string): string;
}

/**
 * `names`: the sample names in the database, each with its prefix (`ShopStore.sampleNames`). A text with a
 * space loses SMP- at the start of every word (names in sentences, the sample shop's name and address), and so
 * does a WhatsApp link's prepared message; any other text without a space only when it is a sample name, so
 * tokens, other links and ids keep every byte.
 */
export function sampleDisplay(names: readonly string[]): SampleDisplay {
  const full = new Set(names.filter((n) => n.startsWith(PREFIX)));
  const back = new Map([...full].map((n) => [n.slice(PREFIX.length), n]));
  return {
    shown(text) {
      if (!text.includes(PREFIX)) return text;
      if (/\s/.test(text)) return text.replace(AT_WORD, "$1");
      if (WHATSAPP.test(text)) return text.replace(AT_ENCODED_WORD, "$1");
      return full.has(text) ? text.slice(PREFIX.length) : text;
    },
    real(text) {
      return back.get(text) ?? text;
    },
  };
}

type Fn = (...args: unknown[]) => unknown;

const plain = (value: object) => {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/** Every string in `value` (keys too), deep through arrays, plain objects, Maps and Sets; Dates, bytes, Files and the like as they are. */
function mapStrings(value: unknown, f: (s: string) => string): unknown {
  if (typeof value === "string") return f(value);
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, f));
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [mapStrings(k, f), mapStrings(v, f)]));
  if (value instanceof Set) return new Set([...value].map((v) => mapStrings(v, f)));
  if (!plain(value)) return value;
  // Keys too: some screens give a record keyed by name (on hand by item).
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [f(k), mapStrings(v, f)]));
}

const hasMethods = (value: object) => Object.values(value).some((v) => typeof v === "function");

/**
 * The store as the screens see it. `display` is asked at each call (the names change when the sample shop
 * is loaded or the shop switches to its own data). `skip`: top-level parts passed through untouched.
 */
export function withoutSamplePrefix<T extends object>(store: T, display: () => SampleDisplay, skip: readonly (keyof T)[] = []): T {
  const wrapped = new WeakMap<object, unknown>();

  const out = (value: unknown): unknown => {
    if (typeof value === "string") return display().shown(value);
    if (typeof value === "function") return value;
    if (value === null || typeof value !== "object") return value;
    if (value instanceof Promise) return value.then(out);
    // A screen object (it has methods): wrapped as it is, so its getters and its own calls keep working.
    if (plain(value) && hasMethods(value)) return screen(value);
    const d = display();
    return mapStrings(value, (s) => d.shown(s));
  };

  const screen = (target: object): object => {
    const known = wrapped.get(target);
    if (known) return known as object;
    const proxy = new Proxy(target, {
      get(t, key) {
        const value = Reflect.get(t, key, t);
        if (typeof value !== "function") return out(value);
        return (...args: unknown[]) => {
          const d = display();
          // On its own object, so a method calling another of its own sees the database's names.
          return out((value as Fn).apply(t, args.map((a) => mapStrings(a, (s) => d.real(s)))));
        };
      },
    });
    wrapped.set(target, proxy);
    return proxy;
  };

  const skipped = new Set<PropertyKey>(skip as readonly PropertyKey[]);
  const top = screen(store) as T;
  return new Proxy(store, {
    get(t, key) {
      return skipped.has(key) ? Reflect.get(t, key, t) : Reflect.get(top, key);
    },
  });
}
