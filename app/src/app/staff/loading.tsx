import { PageSkeleton } from "../../ui/page-skeleton";
import { STAFF_READY } from "./tabs";

export default function StaffLoading() {
  return <PageSkeleton role="staff" ready={STAFF_READY} />;
}
