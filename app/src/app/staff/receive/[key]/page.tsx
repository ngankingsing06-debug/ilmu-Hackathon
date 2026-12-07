import { notFound, redirect } from "next/navigation";
import { ReceiveFlow } from "../../../../ui/receive/flow";
import { appStore } from "../../../store";
import { currentStaffName, requireRole } from "../../../session";
import { receiveAct } from "../actions";

export const dynamic = "force-dynamic";

// One Delivery, invoice → goods → labels → confirm (pic/02–03). The Delivery is a Draft until closed.
export default async function ReceiveDeliveryPage({ params }: { params: Promise<{ key: string }> }) {
  await requireRole("staff");
  const { key } = await params;
  const r = (await appStore()).staff(await currentStaffName()).receiving;
  if (!(await r.today()).some((d) => d.key === key)) notFound();
  // A Delivery booked in on an earlier run of the server has no draft to show: back to the list, not an error page.
  const delivery = await r.open(key).catch(() => null);
  if (!delivery) redirect("/staff/receive");
  return <ReceiveFlow initial={delivery} act={receiveAct} />;
}
