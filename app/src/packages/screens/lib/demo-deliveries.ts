import type { SamplePhoto } from "./types.js";

/**
 * The Deliveries the demo store expects today, with what was ordered and the sample photos judges
 * pick instead of the camera (pic/07 screen 2). The refs are the ones the mock Vision answers
 * (demo-bakery DEMO_PHOTOS); a ref it does not know reads as an unreadable photo.
 *
 * Why here and not from purchase orders: the seed has no order arriving today, and Staff may not
 * read purchase_orders (RLS). Backend gap in the handoff: a Staff-safe "expected today" view.
 * The Dairy Segar order (7 l) differs from its invoice (6 l) on purpose, so the demo shows a mismatch.
 */
export interface DemoDelivery {
  key: string;
  supplier: string;
  items: { ingredient: string; ordered: number }[];
  samples: { invoice: SamplePhoto[]; goods: SamplePhoto[]; labels: Record<string, SamplePhoto[]> };
}

export const DEMO_DELIVERIES: DemoDelivery[] = [
  {
    key: "ladang-telur",
    supplier: "Ladang Telur",
    items: [{ ingredient: "Eggs", ordered: 300 }],
    samples: {
      invoice: [{ ref: "eggs-invoice.jpg", label: "Invoice" }],
      goods: [
        { ref: "eggs-goods.jpg", label: "cracked eggs" },
        { ref: "eggs-goods-blurry.jpg", label: "blurry · try Retake" },
      ],
      labels: {},
    },
  },
  {
    key: "dairy-segar",
    supplier: "Dairy Segar",
    items: [{ ingredient: "Cream", ordered: 7 }],
    samples: {
      invoice: [{ ref: "cream-invoice.jpg", label: "Invoice" }],
      goods: [{ ref: "cream-goods.jpg", label: "cartons" }],
      labels: { Cream: [{ ref: "cream-label.jpg", label: "label" }] },
    },
  },
];
