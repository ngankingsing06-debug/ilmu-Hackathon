import { PageSkeleton } from "../../ui/page-skeleton";
import { OWNER_READY } from "./tabs";

export default function OwnerLoading() {
  return <PageSkeleton role="owner" ready={OWNER_READY} />;
}
