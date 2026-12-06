/**
 * The Owner's memory kept in Postgres (the real shop's persistence adapter): `loadOwnerMemory(db)` gives
 * the stored memory and a `save()` that writes what changed, compare-and-set. `openShopStore` (shop.ts)
 * uses it around every Owner screen call; exposed so its round trip is tested on its own.
 */
export { loadOwnerMemory, OwnerMemoryConflict, type StoredOwnerMemory } from "./lib/owner-memory-store.js";
export { newOwnerMemory, type OwnerMemory } from "./lib/owner.js";
