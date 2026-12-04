/**
 * What every demo sandbox is opened with: the retail shop, and the server's environment so the reply
 * reader uses ILMU when ILMU_API_KEY is set (review 2026-12-04 r1, B4). Server-only: the key is read
 * here and never sent to a page.
 */
export const demoStoreOptions = (env: Record<string, string | undefined>) => ({ retail: true, env });
