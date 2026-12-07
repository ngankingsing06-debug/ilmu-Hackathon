import { describe, expect, it } from "vitest";
import type { Vision } from "../../vision/index.js";
import { CAMERA_READS_PER_HOUR, routedVision } from "../index.js";
import { openDemoStore } from "../demo-store.js";

const SEED_TIMEOUT = 60_000;
const JPEG = "data:image/jpeg;base64,/9j/4AAQ";

function recording(name: string) {
  const calls: string[] = [];
  const vision: Vision = {
    async read(_task, photo) {
      calls.push(`${name}:${photo.ref}:${photo.dataUri ? "pic" : "none"}`);
      return { ok: false, reason: name };
    },
  };
  return { vision, calls };
}

describe("which Vision reads which photo (review r2 I-C)", () => {
  it("sample photos always go to the mock; own camera photos with a picture go to the model", async () => {
    const mock = recording("mock");
    const model = recording("model");
    const v = routedVision(mock.vision, model.vision);
    await v.read("condition", { ref: "eggs-goods.jpg", dataUri: JPEG });
    await v.read("condition", { ref: "camera-1.jpg", dataUri: JPEG });
    await v.read("condition", { ref: "camera-2.jpg" });
    expect(mock.calls).toEqual(["mock:eggs-goods.jpg:none", "mock:camera-2.jpg:none"]);
    expect(model.calls).toEqual(["model:camera-1.jpg:pic"]);
  });

  it("without a model (no ILMU_API_KEY) nothing is sent anywhere", async () => {
    const mock = recording("mock");
    await routedVision(mock.vision, null).read("invoice", { ref: "camera-1.jpg", dataUri: JPEG });
    expect(mock.calls).toEqual(["mock:camera-1.jpg:none"]);
  });

  it("stops calling the model after the hourly limit, and starts again an hour later", async () => {
    const model = recording("model");
    let now = 0;
    const v = routedVision(recording("mock").vision, model.vision, () => now);
    for (let i = 0; i < CAMERA_READS_PER_HOUR + 3; i++) await v.read("condition", { ref: `camera-${i}.jpg`, dataUri: JPEG });
    expect(model.calls).toHaveLength(CAMERA_READS_PER_HOUR);
    const over = await v.read("condition", { ref: "camera-99.jpg", dataUri: JPEG });
    expect(over).toMatchObject({ ok: false, reason: expect.stringMatching(/limit/) });
    now = 61 * 60_000;
    await v.read("condition", { ref: "camera-100.jpg", dataUri: JPEG });
    expect(model.calls).toHaveLength(CAMERA_READS_PER_HOUR + 1);
  });
});

describe("the demo store and camera pictures", () => {
  it("says whether own photos reach the AI, and refuses a picture that is not a shrunk JPEG", async () => {
    const off = await openDemoStore();
    expect((await off.staff("Aina").receiving.open("ladang-telur")).cameraAi).toBe(false);

    const on = await openDemoStore({ env: { ILMU_API_KEY: "test-key-never-sent" } });
    const r = on.staff("Aina").receiving;
    expect((await r.open("ladang-telur")).cameraAi).toBe(true);
    await expect(r.readInvoice("ladang-telur", "camera-1.jpg", "data:text/html,<script>")).rejects.toThrow(/could not be sent/);
    await expect(r.readInvoice("ladang-telur", "camera-1.jpg", `${JPEG}${"A".repeat(1_000_000)}`)).rejects.toThrow(/could not be sent/);
    // A sample photo never goes to the model, key or not: the mock reads it.
    expect((await r.readInvoice("ladang-telur", "eggs-invoice.jpg", JPEG)).invoice.unreadable).toBeNull();
  }, SEED_TIMEOUT);
});
