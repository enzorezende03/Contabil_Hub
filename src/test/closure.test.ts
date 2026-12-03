import { describe, it, expect } from "vitest";
import { checklistComplete, matchesUnidade, monthsPending, responsibilityMonths, lastDayOfMonth, closureUnitLabel } from "@/lib/closure";

describe("encerramento", () => {
  it("meses vão do início até o último mês de responsabilidade", () => {
    const m = responsibilityMonths("11/2025", "2026-02-28");
    expect(m.map((x) => `${x.month}/${x.year}`)).toEqual(["11/2025", "12/2025", "01/2026", "02/2026"]);
  });
  it("mês só conta como concluído com a conciliação contábil concluída", () => {
    const months = [{ month: "01", year: "2026" }, { month: "02", year: "2026" }];
    const rows = [
      { month: "01", year: "2026", demand_type: "conciliacao_contabil", status: "completed" },
      { month: "02", year: "2026", demand_type: "conciliacao_bancaria", status: "completed" },
    ];
    expect(monthsPending(months, rows)).toEqual([{ month: "02", year: "2026" }]);
  });
  it("meses antes de 'Pendente a partir de' não contam como pendentes", () => {
    const months = responsibilityMonths("01/2020", "2022-03-31");
    expect(months[0]).toEqual({ month: "01", year: "2022" });
    expect(monthsPending(months, [], "2022-03-01")).toEqual([{ month: "03", year: "2022" }]);
  });
  it("checklist exige DEFIS só no Simples e aceita 'não se aplica'", () => {
    const keys = ["fechamento_mensal", "balanco_encerramento", "ecd", "ecf", "entrega_arquivos", "termo_transferencia", "comunicacao_cliente"];
    const items = keys.map((k) => ({ item_key: k, status: k === "ecd" ? "nao_aplica" : "feito" }));
    expect(checklistComplete("lucro_presumido", items)).toBe(true);
    expect(checklistComplete("simples_nacional", items)).toBe(false);
  });
  it("último mês grava o último dia do mês", () => {
    expect(lastDayOfMonth("2026-02")).toBe("2026-02-28");
  });
  it("filtro de unidade sem seleção mostra todas e com seleção mostra só a unidade", () => {
    expect(matchesUnidade("2m_saude", [])).toBe(true);
    expect(matchesUnidade("2m_saude", ["2m_saude"])).toBe(true);
    expect(matchesUnidade("2m_saude", ["2m_contabilidade"])).toBe(false);
    expect(matchesUnidade("2m_contabilidade", ["2m_saude", "2m_contabilidade"])).toBe(true);
  });
  it("cliente sem unidade cadastrada entra no filtro padrão e não some do painel", () => {
    expect(matchesUnidade(null, ["2m_contabilidade"])).toBe(true);
    expect(matchesUnidade(undefined, ["2m_saude"])).toBe(false);
    expect(closureUnitLabel(null)).toBe("2M Contabilidade");
    expect(closureUnitLabel("2m_saude")).toBe("2M Saúde");
  });
});
