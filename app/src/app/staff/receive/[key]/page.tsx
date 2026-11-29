import { notFound } from "next/navigation";
import { ReceiveFlow } from "../../../../ui/receive/flow";
import { demoStore } from "../../../demo-store";
import { currentStaffName, requireRole } from "../../../session";
import { receiveAct } from "../actions";

export const dynamic = "force-dynamic";

// One Delivery, invoice → goods → labels → confirm (pic/02–03). The Delivery is a Draft until closed.
export default async function ReceiveDeliveryPage({ params }: { params: Promise<{ key: string }> }) {
  await requireRole("staff");
  const { key } = await params;
  const r = (await demoStore()).staff(await currentStaffName()).receiving;
  if (!(await r.today()).some((d) => d.key === key)) notFound();
  const delivery = await r.open(key);
  return <ReceiveFlow initial={delivery} act={receiveAct} />;
}
