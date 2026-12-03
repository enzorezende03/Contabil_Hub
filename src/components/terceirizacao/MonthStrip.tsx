import { CellTriBar } from "@/components/competencias/CellTriBar";
import { linkMonths } from "@/lib/outsourcing";

export type StatusRow = { client_id: string; month: string; year: string; demand_type: string; status: string };
const TYPES = ["lancamentos", "conciliacao_bancaria", "conciliacao_contabil"] as const;

/** Up to 12 months of the vínculo, coloured by the most advanced closing step, plus % of steps done. */
export function computeStrip(clientId: string, inicio: string, fim: string | null, rows: StatusRow[]) {
  const months = linkMonths(inicio, fim, 12);
  let done = 0;
  const cells = months.map((d) => {
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yy = String(d.getFullYear());
    const st: Record<string, any> = {};
    rows.forEach((r) => { if (r.client_id === clientId && r.month === mm && r.year === yy) st[r.demand_type] = r.status; });
    TYPES.forEach((t) => { if (st[t] === "completed") done++; });
    return { label: `${mm}/${yy.slice(2)}`, statuses: st };
  });
  const pct = months.length ? Math.round((done / (months.length * 3)) * 100) : 0;
  return { cells, pct };
}

export function MonthStrip({ clientId, inicio, fim, rows }: { clientId: string; inicio: string; fim: string | null; rows: StatusRow[] }) {
  const { cells, pct } = computeStrip(clientId, inicio, fim, rows);
  return (
    <div className="flex items-center gap-2">
      <div className="flex gap-0.5">
        {cells.map((c) => (
          <div key={c.label} title={c.label} className="flex flex-col items-center">
            <CellTriBar statuses={c.statuses} />
            <span className="text-[9px] text-muted-foreground">{c.label.slice(0, 2)}</span>
          </div>
        ))}
      </div>
      <span className="text-xs font-semibold tabular-nums">{pct}%</span>
    </div>
  );
}
