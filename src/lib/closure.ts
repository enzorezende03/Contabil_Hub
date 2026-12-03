/** Encerramento de clientes (distrato/baixa): constantes e regras compartilhadas. */
export const CLOSURE_BUCKET = "encerramentos-anexos";
export const CLOSING_FLOOR = { year: 2022, month: 1 };

export const SITUACAO_CONTRATUAL_LABELS: Record<string, string> = {
  ativo: "Ativo",
  em_encerramento: "Em encerramento",
  encerrado: "Encerrado",
};

export const CLOSURE_MOTIVOS = [
  "Distrato",
  "Baixa da empresa",
  "Transferência para outro escritório",
  "Outro",
] as const;

/** Unidades do grupo: usadas nos filtros e etiquetas de Encerramentos. */
export const UNIDADE_LABELS: Record<string, string> = {
  "2m_contabilidade": "2M Contabilidade",
  "2m_saude": "2M Saúde",
};

export const UNIDADE_OPTIONS = Object.entries(UNIDADE_LABELS).map(([value, label]) => ({ value, label }));

export const DEFAULT_UNIDADE = "2m_contabilidade";

export function closureUnitLabel(unidade?: string | null) {
  return UNIDADE_LABELS[unidade || DEFAULT_UNIDADE] || (unidade || "—");
}

/** Filtro de unidade: vazio = todas; cliente sem unidade cadastrada conta como padrão. */
export function matchesUnidade(unidade: string | null | undefined, selected: string[]) {
  return selected.length === 0 || selected.includes(unidade || DEFAULT_UNIDADE);
}

export const CLOSURE_ITEMS: { key: string; label: string; simplesOnly?: boolean }[] = [
  { key: "fechamento_mensal", label: "Fechamento mensal até o último mês" },
  { key: "balanco_encerramento", label: "Balanço/demonstrações de encerramento" },
  { key: "ecd", label: "ECD" },
  { key: "ecf", label: "ECF" },
  { key: "defis", label: "DEFIS (Simples Nacional)", simplesOnly: true },
  { key: "entrega_arquivos", label: "Entrega de arquivos e livros ao cliente ou ao novo contador" },
  { key: "termo_transferencia", label: "Termo de transferência de responsabilidade técnica assinado" },
  { key: "comunicacao_cliente", label: "Comunicação ao cliente" },
];

export const isSimples = (trib?: string | null) => !!trib && trib.toLowerCase().includes("simples");

export function requiredItems(tributacao?: string | null) {
  return CLOSURE_ITEMS.filter((i) => !i.simplesOnly || isSimples(tributacao));
}

export function checklistComplete(tributacao: string | null | undefined, items: { item_key: string; status: string | null }[]) {
  return requiredItems(tributacao).every((r) => items.some((i) => i.item_key === r.key && !!i.status));
}

/** "MM/YYYY" | "YYYY-MM[-DD]" → {y,m} */
export function parseComp(raw?: string | null): { y: number; m: number } | null {
  const s = (raw || "").trim();
  let r = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (r) return { y: +r[2], m: +r[1] };
  r = s.match(/^(\d{4})[-/](\d{1,2})/);
  if (r) return { y: +r[1], m: +r[2] };
  return null;
}

/** Months of responsibility from competência início (floored) to the último mês (data_fim_contrato). */
export function responsibilityMonths(inicio: string | null | undefined, fim: string | null | undefined): { month: string; year: string }[] {
  const end = parseComp(fim);
  if (!end) return [];
  const floor = { y: CLOSING_FLOOR.year, m: CLOSING_FLOOR.month };
  let start = parseComp(inicio) || floor;
  if (start.y < floor.y || (start.y === floor.y && start.m < floor.m)) start = floor;
  const out: { month: string; year: string }[] = [];
  let y = start.y, m = start.m;
  while (y < end.y || (y === end.y && m <= end.m)) {
    out.push({ month: String(m).padStart(2, "0"), year: String(y) });
    m++; if (m > 12) { m = 1; y++; }
  }
  return out;
}

/** A month is closed when the conciliação contábil is completed (cascade rule). */
/** Months before "Pendente a partir de" were delivered outside the system. */
export function deliveredOutside(mo: { month: string; year: string }, pendenteDesde?: string | null) {
  const p = parseComp(pendenteDesde);
  if (!p) return false;
  const y = +mo.year, m = +mo.month;
  return y < p.y || (y === p.y && m < p.m);
}

export function monthsPending(months: { month: string; year: string }[], rows: { month: string; year: string; demand_type: string; status: string }[], pendenteDesde?: string | null) {
  return months.filter((mo) => !deliveredOutside(mo, pendenteDesde) && !rows.some((r) => r.month === mo.month && r.year === mo.year && r.demand_type === "conciliacao_contabil" && r.status === "completed"));
}

/** Último mês "YYYY-MM" → last day of that month as ISO date (stored in data_fim_contrato). */
export function lastDayOfMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return d.toISOString().slice(0, 10);
}
