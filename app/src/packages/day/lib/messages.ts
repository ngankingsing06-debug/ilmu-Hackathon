import { negotiationMessage, orderMessage, returnMessage, type NegotiationMessage, type PreparedMessage } from "../../agent/index.js";
import { BAKERY_TIME_ZONE, type Session } from "../../db/index.js";
import { ordersFor } from "../../purchasing/orders.js";
import { returnsFor } from "../../returns/index.js";

export interface AgentDesk {
  /**
   * One order message per draft or confirmed purchase order not yet sent. With `today`, orders whose
   * delivery day has passed are left out (they are overdue, see Orders.suggest).
   */
  orderMessages(input?: { today?: string }): Promise<(PreparedMessage & { orderId: number; supplier: string })[]>;
  /** Price requests for lines where another Supplier recently quoted less. Never for a Contract Supplier. */
  negotiationMessages(input: { today: string }): Promise<(NegotiationMessage & { orderId: number; supplier: string; ingredient: string })[]>;
  /** The claim for a draft Return still inside its window at `at`; refused otherwise. */
  /** `photoLink`: a signed link to the kept photo (photos module), shown in the claim (Q23). */
  returnMessage(returnId: number, input: { at: string; photoLink?: string }): Promise<PreparedMessage>;
}

const localDate = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: BAKERY_TIME_ZONE }).format(at);

/**
 * The AI agent's desk: it prepares messages and WhatsApp links for the Owner. There is nothing
 * here that sends (ADR-0003), and only the Owner can ask for a message.
 */
export function agentFor(session: Session, { bakeryName }: { bakeryName: string }): AgentDesk {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner can prepare messages to Suppliers");
  };
  const openOrders = async (today?: string) =>
    (await ordersFor(session).list()).filter(
      (o) => (o.status === "draft" || o.status === "confirmed") && (today === undefined || o.deliverOn >= today),
    );

  return {
    async orderMessages({ today }: { today?: string } = {}) {
      ownerOnly();
      return (await openOrders(today))
        .filter((o) => o.lines.some((l) => l.quantity > 0))
        .map((o) => ({
          orderId: o.id,
          supplier: o.supplier,
          ...orderMessage({
            bakery: bakeryName,
            supplier: { name: o.supplier, whatsapp: o.supplierWhatsapp },
            deliverOn: o.deliverOn,
            lines: o.lines.filter((l) => l.quantity > 0).map((l) => ({ ingredient: l.ingredient, quantity: l.quantity, unit: l.unit })),
          }),
        }));
    },

    async negotiationMessages({ today }) {
      ownerOnly();
      const quotes = await session.query<{ ingredient: string; supplier: string; unitPrice: number; quotedOn: string }>(
        `select i.name as ingredient, s.name as supplier, p.unit_price as "unitPrice", p.quoted_on as "quotedOn"
         from supplier_prices p join suppliers s on s.id = p.supplier_id join ingredients i on i.id = p.ingredient_id`,
      );
      const messages = [];
      for (const order of await openOrders(today)) {
        for (const line of order.lines) {
          if (line.unitPrice === null) continue;
          const message = negotiationMessage({
            bakery: bakeryName,
            supplier: { name: order.supplier, whatsapp: order.supplierWhatsapp, isContract: order.supplierIsContract },
            ingredient: line.ingredient,
            unit: line.unit,
            currentPrice: line.unitPrice,
            quotes: quotes.filter((q) => q.ingredient === line.ingredient),
            today,
          });
          if (message) messages.push({ orderId: order.id, supplier: order.supplier, ingredient: line.ingredient, ...message });
        }
      }
      return messages;
    },

    async returnMessage(returnId, { at, photoLink }) {
      ownerOnly();
      // Never prepare a claim the Supplier would refuse: past the window, or already sent.
      const r = await returnsFor(session).assertRequestable(returnId, { at });
      return returnMessage({
        bakery: bakeryName,
        supplier: { name: r.supplier, whatsapp: r.supplierWhatsapp },
        ingredient: r.ingredient,
        quantity: r.quantity,
        unit: r.unit,
        reason: r.reason,
        deliveredOn: localDate(r.receivedAt),
        remedy: r.remedy,
        photoLink,
      });
    },
  };
}
