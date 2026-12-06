/**
 * For the app's own tests only (src/app/*.test.ts may reach the backend only through `screens`): an in-memory
 * database to open a shop store on, and the sample shop's files. No page or action imports this.
 */
export { openDb, OWNER } from "../db/index.js";
export { DEFAULT_SEED, generateSampleShop } from "../sample-shop/index.js";
