/**
 * connections: every outside service the shop talks to, each behind a port (ADR-0012).
 *
 * `connectionsFromEnv(env)` gives one adapter per port: the real one when all of that service's keys
 * are set, otherwise its stand-in, which does the manual version of the step and says so. `status` is
 * what Manage → Connections shows. Tests use `memoryConnections()` (memory.ts), which records calls.
 *
 * Why one package and not a port in each domain package: the choice by environment and the
 * Connections list need all six services in one place, and the adapters share the signing and HTTP
 * code. The domain packages (purchasing, receiving, the customer shop) take these ports as arguments.
 */
export type {
  CarrierQuotes, CarrierRate, ConnectionStatus, Connections, Contact, CustomerPayment, Downloaded, Env, Failed, Geocoder, InboundFile, InboundMessage,
  ManualStep, Parcel, PosFeed, PosLine, PosReceipt, PosReceipts, PosRefused, PaymentEvent, PaymentRequest, PaymentStatus, Payout, PayoutEvent, Place, SendResult, Service, SupplierContact,
  SupplierMessaging, SupplierPayout, Transport, TransportEvent, TransportQuoted, Trip, Verified, VerifiedMessages, WebhookRequest,
} from "./lib/ports.js";
export type { Deps } from "./lib/choose.js";
export { connectionsFromEnv, SERVICES, whatsappChallenge } from "./lib/choose.js";
/** The POS feed for one shop's own key (not from the environment: each shop pastes its own). */
export { loyverseFeed } from "./lib/loyverse.js";
