import type { StaffTask } from "../../packages/screens/waste";
import { localeTags, translate, type Locale } from "../locale";

/**
 * Today's tasks from the Owner (design 52; ticket real-shop/20): move every pack of a date to the clearance basket,
 * hand a donation to the food bank, pull what is past its date. Dates and names only: never how many or a price.
 */
export function WasteTasks({ locale, tasks, done }: { locale: Locale; tasks: StaffTask[]; done: (form: FormData) => Promise<void> }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const day = (date: string) => new Intl.DateTimeFormat(localeTags[locale], { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  const when = (at: string) => new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" }).format(new Date(at));
  if (!tasks.length) return null;
  return (
    <section className="manage-stack waste-tasks" aria-label={t("Tasks from the Owner")}>
      {tasks.map((task) => (
        <section key={`${task.kind}-${task.id ?? task.product}-${task.expiryDate}`} className={task.kind === "pull" ? "card amber waste-card" : "card white waste-card waste-gold"}>
          {task.kind === "move" && (
            <>
              <h2 className="strong">{t("{product} dated {date} → clearance basket", { product: task.product, date: day(task.expiryDate) })}</h2>
              <p className="caption waste-ink">{t("Move every pack with this date, and stick the labels the Owner printed. They ring up on the key {key}.", { key: task.posKey ?? "—" })}</p>
              <form action={done}><input type="hidden" name="id" value={task.id ?? ""} /><button type="submit" className="btn primary sm">{t("Done")}</button></form>
            </>
          )}
          {task.kind === "pickup" && (
            <>
              <h2 className="strong">{t("Food bank pickup, {time}", { time: task.pickupBy ? when(task.pickupBy) : "—" })}</h2>
              <p className="caption waste-ink">{t(task.chilled ? "{bank} collects {product} dated {date}, set aside by the Owner. Keep it chilled." : "{bank} collects {product} dated {date}, set aside by the Owner.", { bank: task.foodBank ?? "", product: task.product, date: day(task.expiryDate) })}</p>
              <form action={done}><input type="hidden" name="id" value={task.id ?? ""} /><button type="submit" className="btn sm">{t("Handed over")}</button></form>
              <p className="caption">{t("The Owner records how many on their screen; this marks it collected.")}</p>
            </>
          )}
          {task.kind === "pull" && (
            <>
              <h2 className="strong">{t("Pull {product} dated {date}", { product: task.product, date: day(task.expiryDate) })}</h2>
              <p className="caption waste-ink">{task.posKey
                ? t("Take every pack with this date off the shelf and record it as thrown away (Expired) in Stock rotation below. The Owner removes the {key} key.", { key: task.posKey })
                : t("Take every pack with this date off the shelf and record it as thrown away (Expired) in Stock rotation below.")}</p>
              <a className="btn primary sm" href="#stock-rotation">{t("Record thrown away")}</a>
            </>
          )}
        </section>
      ))}
    </section>
  );
}
