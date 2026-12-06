// `npm run push:keys`: prints a new VAPID key pair for phone alerts (ticket real-shop/13). Set them once in
// the shop's environment: VAPID_PUBLIC_KEY (sent to browsers), VAPID_PRIVATE_KEY (a secret: Production only,
// never in the repository), and VAPID_SUBJECT (mailto: or https: contact for the push services). Changing the
// pair later turns every phone's alerts off (each must tap "Turn on" again).
import { generateVapidKeys } from "../src/packages/push/protocol.js";

const keys = generateVapidKeys();
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log("VAPID_SUBJECT=mailto:<the team's address>");
