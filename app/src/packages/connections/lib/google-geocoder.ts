/**
 * Google Maps Geocoding API adapter of geocoding. The spec asks for the geocoder to be assessed in
 * `result/research/` before the customer shop's delivery options (M8b): this adapter is a placeholder
 * choice behind the port, not yet that assessment (licence, cost, what it keeps). Results limited to
 * Malaysia. The key is in the URL, so no reason ever contains the URL.
 */
import { call, field, text } from "./http.js";
import type { Geocoder } from "./ports.js";

export function googleGeocoder(apiKey: string, send: typeof fetch): Geocoder {
  return {
    async geocode(address) {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?${new URLSearchParams({ address, components: "country:MY", key: apiKey })}`;
      const answer = await call(send, "Google Maps", url, { method: "GET" }, (b) => text(b, "status"));
      if (!answer.ok) return answer.failure;
      const status = text(answer.body, "status");
      if (status === "ZERO_RESULTS") return { kind: "not-found" };
      if (status !== "OK") return { kind: "failed", reason: `Google Maps refused: ${status ?? "no status"}` };
      const results = field(answer.body, "results");
      const first = Array.isArray(results) ? results[0] : null;
      const location = field(field(first, "geometry"), "location");
      const lat = Number(field(location, "lat"));
      const lng = Number(field(location, "lng"));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return { kind: "not-found" };
      return { kind: "found", lat, lng, formatted: text(first, "formatted_address") ?? address };
    },
  };
}
