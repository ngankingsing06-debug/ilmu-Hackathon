/**
 * What a person reads when a screen operation fails. Screen rules throw plain sentences meant for
 * people; anything that reads like the database talking (a constraint, a relation, a type) is a
 * case no rule caught, and its words would only leak table names: show a plain sentence instead.
 */
const DATABASE_TALK = /relation "|violates|constraint|column "|syntax error|duplicate key|null value|invalid input syntax|numeric field overflow|out of range|permission denied|row-level security/i;

export const FALLBACK_ERROR = "Could not save that. Check the numbers and try again.";

export function wordsFor(e: unknown): string {
  if (!(e instanceof Error) || !e.message) return FALLBACK_ERROR;
  return DATABASE_TALK.test(e.message) ? FALLBACK_ERROR : e.message;
}
