/**
 * The arithmetic behind one purchase line, in words, so the Owner can check it at a glance:
 * "Need 38 kg + buffer 5 kg − 12 kg in stock − 0 kg on the way = 31 kg → 2 × 25 kg".
 */
export function explainLine(line: {
  unit: string;
  need: number;
  buffer: number;
  usable: number;
  incoming: number;
  shortfall: number;
  packs: number;
  packSize: number;
}): string {
  const q = (quantity: number) => `${quantity} ${line.unit}`;
  return (
    `Need ${q(line.need)} + buffer ${q(line.buffer)} − ${q(line.usable)} in stock − ${q(line.incoming)} on the way` +
    ` = ${q(line.shortfall)} → ${line.packs} × ${q(line.packSize)}`
  );
}
