// ILMU sees short ids, never the list's long ones (a model miscopies those), and its answer comes back with the
// list's ids for code to check; a failure never carries the key.
import { describe, expect, it } from "vitest";
import { ilmuFestivalPicker, type HolidayEvent } from "../index.js";

const EVENTS: HolidayEvent[] = [
  { uid: "20270206_l3n8rqq0vq5c0a1b2c3d@google.com", name: "Chinese New Year", day: "2027-02-06", tentative: false, kind: "public" },
  { uid: "20271225_60o30d1g60o30e1i60o4ac1g60rj8gpl88rj2c1h84s34h9g60s30c1g60o30c1g@google.com", name: "Christmas Day", day: "2027-12-25", tentative: false, kind: "public" },
];
const reply = (content: string, status = 200) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });

describe("the ILMU festival picker", () => {
  it("sends short ids and maps the answer back to the list's own ids", async () => {
    let sent = "";
    const fetch = (async (_url: string, init: RequestInit) => {
      sent = String(init.body);
      return reply(JSON.stringify({ festivals: [{ event_uid: "e2", name: "Christmas" }, { event_uid: " e1 ", name: "CNY" }, { event_uid: "e9", name: "Made up" }] }));
    }) as unknown as typeof globalThis.fetch;
    const result = await ilmuFestivalPicker({ apiKey: "k-secret", fetch }).pick(EVENTS, "2026-12-08");
    const asked = JSON.parse((JSON.parse(sent) as { messages: { content: string }[] }).messages[1]!.content) as { events: { id: string }[] };
    expect(asked.events.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(sent).not.toContain("@google.com");
    expect(result).toEqual({ answer: { festivals: [
      { event_uid: EVENTS[1]!.uid, name: "Christmas" }, { event_uid: EVENTS[0]!.uid, name: "CNY" }, { event_uid: "e9", name: "Made up" },
    ] } });
  });

  it("says why it failed, without the key", async () => {
    const answered = (r: Response) => (async () => r) as unknown as typeof globalThis.fetch;
    expect(await ilmuFestivalPicker({ apiKey: "k-secret", fetch: answered(reply("", 401)) }).pick(EVENTS, "2026-12-08")).toEqual({ failure: "ILMU API answered 401" });
    expect(await ilmuFestivalPicker({ apiKey: "k-secret", fetch: answered(reply("not json")) }).pick(EVENTS, "2026-12-08")).toEqual({ failure: "ILMU's answer is not JSON" });
    const down = (async () => { throw new Error("connect ECONNREFUSED k-secret"); }) as unknown as typeof globalThis.fetch;
    expect(JSON.stringify(await ilmuFestivalPicker({ apiKey: "k-secret", fetch: down }).pick(EVENTS, "2026-12-08"))).not.toContain("k-secret");
  });
});
