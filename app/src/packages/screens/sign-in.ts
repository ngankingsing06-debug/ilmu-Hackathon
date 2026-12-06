/** What the sign-in screens need from the auth package (routes reach packages only through screens/). */
export {
  ENROL_MINUTES,
  isOwnerPhone,
  isStaffPin,
  MIN_OWNER_PASSWORD,
  OWNER_SESSION_HOURS,
  signSession,
  STAFF_SESSION_HOURS,
  type Auth,
  type SessionActor,
  type SignedIn,
} from "../auth/index.js";
