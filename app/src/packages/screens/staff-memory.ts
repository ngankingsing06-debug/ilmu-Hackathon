/**
 * Staff memory and receiving progress kept in Postgres (the real shop's persistence adapter):
 * `loadStaffMemory(db, name, { today, deliveryKeys })` gives one Staff member's stored memory and a
 * `save()` that writes what changed, compare-and-set; `readStaffMemory(db, today)` is the Owner's read.
 * `openShopStore` (shop.ts) uses them around every Staff and Owner screen call; exposed so the round
 * trip and the grants are tested on their own.
 */
export { loadStaffMemory, readStaffMemory, type StoredStaffMemory } from "./lib/staff-memory-store.js";
export { MemoryConflict } from "./lib/memory-json.js";
export type { DeliveryMemory } from "./lib/receiving.js";
export type { StaffMemory } from "./lib/staff.js";
