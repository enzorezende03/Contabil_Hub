// Nomenclatura oficial dos acessos de Terceirização (usar em todas as telas).
// "documentos" = Nibo (nuvem onde o cliente salva documentos). O Hub não integra o Nibo:
// apenas registra liberação/revogação (data e quem marcou, gravados pelo banco).
export const OUTSOURCING_ACCESS_LABELS = {
  acesso_contabil: "Contábil",
  acesso_documentos: "Nibo",
  acesso_ecac: "e-CAC",
} as const;

export const REVOKE_REMINDER = "Retirar acesso no Nibo e no e-CAC";

export function needsRevokeReminder(o: { situacao: string; acessos_revogados: boolean }) {
  return o.situacao === "concluida" && !o.acessos_revogados;
}
