import { supabase } from "@/integrations/supabase/client";
// Nomenclatura oficial dos acessos de Terceirização (usar em todas as telas).
// "documentos" = Nibo (nuvem onde o cliente salva documentos). O Hub não integra o Nibo:
// apenas registra liberação/revogação (data e quem marcou, gravados pelo banco).
export const OUTSOURCING_ACCESS_LABELS = {
  acesso_contabil: "Contábil",
  acesso_documentos: "Nibo",
  acesso_ecac: "e-CAC",
  acesso_sci: "SCI",
} as const;

export const REVOKE_REMINDER = "Retirar acesso no Nibo, no e-CAC e no SCI";

export function needsRevokeReminder(o: { situacao: string; acessos_revogados: boolean }) {
  return o.situacao === "concluida" && !o.acessos_revogados;
}


export const OUTSOURCING_SERVICES = [
  { value: "lancamentos", label: "Lançamentos" },
  { value: "conciliacoes", label: "Conciliações" },
  { value: "conf_provisoes_fiscal", label: "Conferência de provisões Fiscal" },
  { value: "conf_provisoes_dp", label: "Conferência de provisões DP" },
] as const;

export const SITUACAO_LABELS: Record<string, string> = {
  aguardando_acesso: "Aguardando acesso",
  liberada: "Liberada",
  em_andamento: "Em andamento",
  pendencia_2m: "Pendência com a 2M",
  em_revisao: "Em revisão",
  concluida: "Concluída",
  encerrada: "Encerrada",
};

/** Situações que o parceiro pode escolher (o banco também impõe). */
export const PARTNER_SITUACOES = ["em_andamento", "pendencia_2m", "em_revisao"] as const;
/** Situações de partida de onde o parceiro pode sair (sem poder voltar). Deve bater com guard_client_outsourcing_partner_update. */
export const PARTNER_START_SITUACOES = ["aguardando_acesso", "liberada"] as const;
/** Opções de situação que o parceiro vê a partir da situação atual; só a atual = travado. */
export function partnerSituacaoOptions(current: string): string[] {
  const allowed = PARTNER_SITUACOES as readonly string[];
  if (allowed.includes(current)) return [...allowed];
  if ((PARTNER_START_SITUACOES as readonly string[]).includes(current)) return [current, ...allowed];
  return [current];
}
/** "Em execução pelo parceiro" no indicador da 2M. */
export const EXECUCAO_SITUACOES = ["liberada", "em_andamento", "pendencia_2m"];

export const ATTACHMENT_ACCEPT = ".pdf,.png,.jpg,.jpeg,.gif,.webp,.xls,.xlsx,.csv,.doc,.docx";
export const OUTSOURCING_BUCKET = "terceirizacao-anexos";

export type OutsourcingAttachment = { path: string; name: string; size?: number };

/** Months (as Date at day 1) covered by a vínculo, capped to 12 starting at inicio. */
export function linkMonths(inicio: string, fim: string | null, max = 12): Date[] {
  const [y, m] = inicio.split("-").map(Number);
  const out: Date[] = [];
  const end = fim ? new Date(Number(fim.slice(0, 4)), Number(fim.slice(5, 7)) - 1, 1) : null;
  for (let i = 0; i < max; i++) {
    const d = new Date(y, m - 1 + i, 1);
    if (end && d > end) break;
    out.push(d);
  }
  return out;
}

export function fmtComp(d: string | null | undefined) {
  if (!d) return "—";
  return `${d.slice(5, 7)}/${d.slice(0, 4)}`;
}

export function isOverdue(date: string | null | undefined) {
  if (!date) return false;
  return new Date(date + "T23:59:59") < new Date();
}

// ---- Partner session flag (set by AuthContext) ----
let IS_PARTNER = false;
export function setIsPartnerFlag(v: boolean) { IS_PARTNER = v; }
export function getIsPartner() { return IS_PARTNER; }

/**
 * Companies visible to a partner, shaped like `clients` rows. Partners never read
 * `clients` directly; the period of the vínculo becomes competencia_inicio/fim so
 * existing screens only enable the linked months.
 */
export async function fetchPartnerClientRows(): Promise<any[]> {
  const [{ data: cl, error }, { data: links }] = await Promise.all([
    supabase.rpc("partner_clients"),
    supabase.from("client_outsourcing").select("client_id, competencia_inicio, competencia_fim"),
  ]);
  if (error) throw error;
  return (cl || []).map((c: any) => {
    const ls = (links || []).filter((l: any) => l.client_id === c.id);
    const ini = ls.map((l: any) => l.competencia_inicio).sort()[0];
    const fims = ls.map((l: any) => l.competencia_fim);
    const fim = fims.some((f: any) => !f) ? null : fims.sort().reverse()[0];
    let dataFim: string | null = null;
    if (fim) {
      const d = new Date(Number(fim.slice(0, 4)), Number(fim.slice(5, 7)), 0);
      dataFim = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
    return {
      ...c,
      competencia_inicio: ini ? `${ini.slice(5, 7)}/${ini.slice(0, 4)}` : "01/2000",
      data_fim_contrato: dataFim,
      cadencia_fechamento: "mensal",
      carteira_responsavel_id: null,
    };
  });
}
