import { negotiationMessage, orderMessage, returnMessage, type MessageLanguage, type NegotiationMessage, type PreparedMessage } from "../../agent/index.js";
import { BAKERY_TIME_ZONE, type Session } from "../../db/index.js";
import { ordersFor } from "../../purchasing/orders.js";
import { returnsFor } from "../../returns/index.js";

export interface AgentDesk {
  /**
   * One order message per draft or confirmed purchase order not yet sent. With `today`, orders whose
   * delivery day has passed are left out (they are overdue, see Orders.suggest).
   */
  /** `language`: the shop's language for the words (English by default). */
  /** `withPrices`: each line shows its unit price (a shop that orders from quotes, review r4). */
  /** `addOnTo`: Suppliers whose order went out earlier today; a new order to them says it is an add-on. */
  orderMessages(input?: { today?: string; language?: MessageLanguage; withPrices?: boolean; addOnTo?: string[] }): Promise<(PreparedMessage & { orderId: number; supplier: string })[]>;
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
    async orderMessages({ today, language, withPrices, addOnTo = [] }: { today?: string; language?: MessageLanguage; withPrices?: boolean; addOnTo?: string[] } = {}) {
      ownerOnly();
      // Prices agreed in a negotiation for the order's Supplier and delivery day are confirmed in it.
      // A price agreed with a later arrival is confirmed on that day's order, with its day (review r5, R5-1).
      const agreed = await session.query<{ supplier: string; deliverOn: string; arrivesOn: string | null; ingredient: string; unitPrice: number; unit: string }>(
        `select s.name as supplier, n.deliver_on as "deliverOn", q.arrives_on as "arrivesOn", i.name as ingredient, n.agreed_price as "unitPrice", i.unit
         from negotiations n join suppliers s on s.id = n.supplier_id join ingredients i on i.id = n.ingredient_id
         left join supplier_quotes q on q.id = n.reply_quote_id
         where n.status = 'accepted' order by i.name`,
      );
      const day = (a: { deliverOn: string; arrivesOn: string | null }) => (a.arrivesOn !== null && a.arrivesOn > a.deliverOn ? a.arrivesOn : a.deliverOn);
      return (await openOrders(today))
        .filter((o) => o.lines.some((l) => l.quantity > 0))
        .map((o) => ({
          orderId: o.id,
          supplier: o.supplier,
          ...orderMessage({
            language,
            // A contract Supplier's prices are fixed: never talked about in a message.
            withPrices: withPrices === true && !o.supplierIsContract,
            addOn: addOnTo.includes(o.supplier),
            bakery: bakeryName,
            supplier: { name: o.supplier, whatsapp: o.supplierWhatsapp },
            deliverOn: o.deliverOn,
            lines: o.lines.filter((l) => l.quantity > 0).map((l) => ({ ingredient: l.ingredient, quantity: l.quantity, unit: l.unit, unitPrice: l.unitPrice })),
            agreed: agreed
              // Only a line that carries the agreed price confirms it (review 2026-12-04 r2, N3a).
              .filter((a) => a.supplier === o.supplier && day(a) === o.deliverOn && o.lines.some((l) => l.ingredient === a.ingredient && l.quantity > 0 && l.unitPrice === a.unitPrice))
              .map((a) => ({ ingredient: a.ingredient, unitPrice: a.unitPrice, unit: a.unit, ...(day(a) !== a.deliverOn ? { deliverOn: day(a) } : {}) })),
          }),
        }));
    },

    async negotiationMessages({ today }) {
      ownerOnly();
      const quotes = await session.query<{ ingredient: string; supplier: string; unitPrice: number; quotedOn: string }>(
        `select i.name as ingredient, s.name as supplier, p.unit_price as "unitPrice", p.quoted_on as "quotedOn"
         from supplier_prices p join suppliers s on s.id = p.supplier_id join ingredients i on i.id = p.ingredient_id`,
      );
      // An item already negotiated with this Supplier (open or decided) gets no second kind of price request.
      const negotiated = new Set(
        (await session.query<{ key: string }>(
          `select s.name || '|' || i.name as key from negotiations n join suppliers s on s.id = n.supplier_id join ingredients i on i.id = n.ingredient_id`,
        )).map((r) => r.key),
      );
      const messages = [];
      for (const order of await openOrders(today)) {
        for (const line of order.lines) {
          if (line.unitPrice === null || negotiated.has(`${order.supplier}|${line.ingredient}`)) continue;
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
