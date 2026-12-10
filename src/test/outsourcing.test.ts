import { describe, it, expect } from "vitest";
import { partnerSituacaoOptions } from "@/lib/outsourcing";

describe("situação do repasse alterada pelo parceiro", () => {
  it("de 'Liberada' o parceiro pode ir para andamento, pendência 2M ou revisão", () => {
    expect(partnerSituacaoOptions("liberada")).toEqual(["liberada", "em_andamento", "pendencia_2m", "em_revisao"]);
  });
  it("de 'Aguardando acesso' o parceiro também pode avançar", () => {
    expect(partnerSituacaoOptions("aguardando_acesso")).toEqual(["aguardando_acesso", "em_andamento", "pendencia_2m", "em_revisao"]);
  });
  it("em andamento não oferece voltar para 'Liberada'", () => {
    expect(partnerSituacaoOptions("em_andamento")).toEqual(["em_andamento", "pendencia_2m", "em_revisao"]);
  });
  it("concluída e encerrada ficam travadas para o parceiro", () => {
    expect(partnerSituacaoOptions("concluida")).toEqual(["concluida"]);
    expect(partnerSituacaoOptions("encerrada")).toEqual(["encerrada"]);
  });
});
