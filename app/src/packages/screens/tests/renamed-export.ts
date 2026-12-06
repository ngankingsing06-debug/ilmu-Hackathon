/**
 * A shop's own POS export made from the sample shop's receipts (ticket real-shop/18): the columns renamed the
 * way a Malaysian POS might write them (receipt number "Ref", a day-first date "Tarikh"…), and, with `own`,
 * the SMP- prefix taken off so the rows read as a real shop's. `lines`: cut after that many rows, between
 * receipts.
 */
export function renamedExport(csv: string, options: { lines?: number; from?: number; own?: boolean } = {}): string {
  const rows = csv.trimEnd().split("\n").slice(1);
  const cut = (at: number) => {
    let i = Math.min(at, rows.length);
    while (i > 0 && i < rows.length && rows[i]!.split(",")[0] === rows[i - 1]!.split(",")[0]) i++;
    return i;
  };
  const start = cut(options.from ?? 0);
  const end = cut(start + (options.lines ?? rows.length));
  const strip = (s: string) => (options.own ? s.replace(/^SMP-/, "") : s);
  const out = rows.slice(start, end).map((row) => {
    const [receipt, soldAt, product, quantity, price, type, refundOf] = row.split(",");
    const m = soldAt!.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/)!;
    const quote = (s: string) => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    return [strip(receipt!), `${m[3]}/${m[2]}/${m[1]} ${m[4]}`, quote(strip(product!)), quantity, price, type ?? "", strip(refundOf ?? "")].join(",");
  });
  return ["Ref,Tarikh,Nama Item,Kuantiti,Harga Seunit,Jenis Pelanggan,Resit Asal", ...out].join("\n") + "\n";
}
