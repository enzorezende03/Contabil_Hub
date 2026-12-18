import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const NONE = "none";

/**
 * Month + year picker that always yields "YYYY-MM" (or "" when cleared).
 * Replaces <input type="month">, which falls back to free text in browsers
 * without support (Firefox, Safari desktop) and let invalid dates reach the database.
 */
export function MonthPicker({ id, value, onChange, disabled, allowEmpty = true, label }: {
  id?: string; value: string; onChange: (v: string) => void; disabled?: boolean; allowEmpty?: boolean; label: string;
}) {
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  const year = valid ? value.slice(0, 4) : "";
  const month = valid ? value.slice(5, 7) : "";
  const now = new Date().getFullYear();
  const years: string[] = [];
  for (let y = now + 3; y >= 2018; y--) years.push(String(y));
  if (year && !years.includes(year)) years.push(year);
  years.sort((a, b) => Number(b) - Number(a));

  const setMonth = (m: string) => onChange(m === NONE ? "" : `${year || now}-${m}`);
  const setYear = (y: string) => onChange(`${y}-${month || "01"}`);

  return (
    <div className="flex gap-2">
      <Select value={month || (allowEmpty ? NONE : undefined)} onValueChange={setMonth} disabled={disabled}>
        <SelectTrigger id={id} aria-label={`${label} — mês`} className="flex-1 min-w-0"><SelectValue placeholder="Mês" /></SelectTrigger>
        <SelectContent>
          {allowEmpty && <SelectItem value={NONE}>—</SelectItem>}
          {MONTHS.map((n, i) => { const v = String(i + 1).padStart(2, "0"); return <SelectItem key={v} value={v}>{v} · {n}</SelectItem>; })}
        </SelectContent>
      </Select>
      <Select value={year || undefined} onValueChange={setYear} disabled={disabled}>
        <SelectTrigger aria-label={`${label} — ano`} className="w-24 shrink-0"><SelectValue placeholder="Ano" /></SelectTrigger>
        <SelectContent>{years.map((y) => <SelectItem key={y} value={y}>{y}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}
