# Packages are deep modules

Every folder here is one module of the system, named after what it does in the bakery's day. A lot of behaviour sits behind a small interface.

```
src/packages/
  <name>/
    index.ts      ← entry point (public). Import this from outside.
    mock.ts       ← packages may expose SEVERAL small entry points.
    lib/          ← implementation: private, free to import each other.
    tests/        ← tests + fixtures: private, import entry points only.
```

**Entry-point boundary.** Code outside a package (another package, `scripts/`) imports only that package's root files, never anything in a subfolder.

**Intra-package freedom.** A package's own files import each other freely.

**Tests through the entry points.** Files under `<pkg>/tests/` import entry points (their own package's or others'), never `lib/` internals, not even their own.

**No cycles.**

Prefer several small entry points over one barrel `index.ts` that re-exports a whole subtree. Packages are flat: a package never contains another package.

Run `npm run lint:boundaries` (part of `npm run check`). `inspection/` (tiny) and `receiving/` (entry point + `lib/` + cross-package calls) are good ones to copy.
