import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import AppLayout from "@/components/AppLayout";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { isManagementRole } from "@/lib/roles";
import { useTeamMembers } from "@/hooks/use-team-members";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { CellTriBar } from "@/components/competencias/CellTriBar";
import { MultiSelectFilter } from "@/components/MultiSelectFilter";
import { UNIDADE_OPTIONS, closureUnitLabel, matchesUnidade } from "@/lib/closure";
import { ClosureDrawer, closureProgress, type ClosureClient, type ClosureStatusRow } from "@/components/encerramentos/ClosureDrawer";

const fmtD = (v?: string | null) => (v ? new Date(v + "T12:00:00").toLocaleDateString("pt-BR") : "—");
const fmtCnpj = (v: string) => v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
const todayIso = () => new Date().toISOString().slice(0, 10);

export default function Encerramentos() {
  const { isAdmin, profile } = useAuth();
  const canManage = isAdmin || isManagementRole(profile?.role);
  const { members } = useTeamMembers();
  const [params, setParams] = useSearchParams();
  const tab = params.get("aba") || "abertos";
  const search = params.get("busca") || "";
  const openId = params.get("empresa");
  const selectedUnidade = (params.get("unidades") || "").split(",").filter(Boolean);
  const setParam = (k: string, v: string | null) => setParams((prev) => { const p = new URLSearchParams(prev); if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });

  const { data: clients = [], isLoading } = useQuery({
    queryKey: ["closure-clients"],
    queryFn: async () => {
      const { data, error } = await supabase.from("clients")
        .select("id, razao_social, cnpj, tributacao, unidade, competencia_inicio, data_fim_contrato, motivo_distrato, data_distrato, encerramento_prazo_entrega, encerramento_responsavel_id, encerramento_observacoes, encerramento_pendente_desde, situacao_contratual, encerrado_em, encerrado_por")
        .in("situacao_contratual", ["em_encerramento", "encerrado"]).order("razao_social");
      if (error) throw error;
      return (data || []) as ClosureClient[];
    },
  });
  const ids = clients.map((c) => c.id);
  const { data: rows = [] } = useQuery({
    queryKey: ["closure-status", ids.join(",")],
    enabled: ids.length > 0,
    queryFn: async () => {
      const out: ClosureStatusRow[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from("demand_status_entries").select("client_id, month, year, demand_type, status")
          .in("client_id", ids).in("demand_type", ["lancamentos", "conciliacao_bancaria", "conciliacao_contabil"])
          .order("id").range(from, from + 999);
        if (error) throw error;
        out.push(...((data || []) as ClosureStatusRow[]));
        if (!data || data.length < 1000) break;
      }
      return out;
    },
  });

  const today = todayIso();
  const scoped = clients.filter((c) => matchesUnidade(c.unidade, selectedUnidade));
  const open = scoped.filter((c) => c.situacao_contratual === "em_encerramento");
  const closed = scoped.filter((c) => c.situacao_contratual === "encerrado");
  const since30 = new Date(Date.now() - 30 * 864e5).toISOString();
  const kpis = {
    abertos: open.length,
    vencidos: open.filter((c) => c.encerramento_prazo_entrega && c.encerramento_prazo_entrega < today).length,
    recentes: closed.filter((c) => c.encerrado_em && c.encerrado_em >= since30).length,
  };
  const list = (tab === "encerrados" ? closed : open).filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const digits = q.replace(/\D/g, "");
    return c.razao_social.toLowerCase().includes(q) || (!!digits && c.cnpj.includes(digits));
  });
  const progress = useMemo(() => Object.fromEntries(clients.map((c) => [c.id, closureProgress(c, rows)])), [clients, rows]);
  const nameOf = (id?: string | null) => members.find((m) => m.id === id)?.name || "—";
  const openClient = clients.find((c) => c.id === openId) || null;

  return (
    <AppLayout>
      <div className="p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Encerramentos</h1>
          <p className="text-sm text-muted-foreground mt-1">Clientes em distrato ou baixa com entregas contábeis pendentes</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Card className="p-4"><p className="text-xs text-muted-foreground">Em encerramento</p><p className="text-2xl font-bold">{kpis.abertos}</p></Card>
          <Card className={cn("p-4", kpis.vencidos > 0 && "border-destructive/50 bg-destructive/5")}><p className="text-xs text-muted-foreground">Com prazo vencido</p><p className={cn("text-2xl font-bold", kpis.vencidos > 0 && "text-destructive")}>{kpis.vencidos}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Encerradas nos últimos 30 dias</p><p className="text-2xl font-bold">{kpis.recentes}</p></Card>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Tabs value={tab} onValueChange={(v) => setParam("aba", v)}>
            <TabsList>
              <TabsTrigger value="abertos">Em encerramento</TabsTrigger>
              <TabsTrigger value="encerrados">Encerradas</TabsTrigger>
            </TabsList>
          </Tabs>
          <Input className="w-64 h-9" placeholder="Buscar empresa ou CNPJ" aria-label="Buscar empresa" value={search} onChange={(e) => setParam("busca", e.target.value || null)} />
          <MultiSelectFilter
            allLabel="Todas as unidades"
            options={UNIDADE_OPTIONS}
            value={selectedUnidade}
            onChange={(next) => setParam("unidades", next.length ? next.join(",") : null)}
            width="160px"
          />
        </div>

        <div className="rounded-lg border bg-card overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Empresa</TableHead><TableHead>Motivo</TableHead><TableHead>Distrato/baixa</TableHead><TableHead>Último mês</TableHead>
                <TableHead>Fechamento</TableHead><TableHead>Responsável</TableHead><TableHead>Prazo final</TableHead><TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Carregando...</TableCell></TableRow>}
              {!isLoading && list.length === 0 && <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Nenhuma empresa {tab === "encerrados" ? "encerrada" : "em encerramento"}.</TableCell></TableRow>}
              {list.map((c) => {
                const pr = progress[c.id];
                const late = c.situacao_contratual === "em_encerramento" && !!c.encerramento_prazo_entrega && c.encerramento_prazo_entrega < today;
                return (
                  <TableRow key={c.id} className="cursor-pointer" onClick={() => setParam("empresa", c.id)}>
                    <TableCell><div className="flex flex-wrap items-center gap-2"><span className="font-medium text-sm">{c.razao_social}</span><span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap", (c.unidade || "2m_contabilidade") === "2m_saude" ? "bg-emerald-500/15 text-emerald-600" : "bg-blue-500/15 text-blue-600")}>{closureUnitLabel(c.unidade)}</span></div><div className="text-xs text-muted-foreground font-mono">{fmtCnpj(c.cnpj)}</div></TableCell>
                    <TableCell className="text-sm">{c.motivo_distrato || "—"}</TableCell>
                    <TableCell className="text-sm">{fmtD(c.data_distrato)}</TableCell>
                    <TableCell className="text-sm">{c.data_fim_contrato ? `${c.data_fim_contrato.slice(5, 7)}/${c.data_fim_contrato.slice(0, 4)}` : "—"}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="flex gap-0.5">
                          {pr?.strip.map((s) => (
                            <div key={s.label} title={s.outside ? `${s.label} · Entregue fora do sistema` : s.label} className="flex flex-col items-center">{s.outside ? <div className="w-9 h-[22px] rounded-sm bg-muted-foreground/30 flex items-center justify-center text-[11px] text-muted-foreground">✓</div> : <CellTriBar statuses={s.statuses} />}<span className="text-[9px] text-muted-foreground">{s.label.slice(0, 2)}</span></div>
                          ))}
                        </div>
                        <span className="text-xs font-semibold tabular-nums">{pr?.pct ?? 0}%</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">{nameOf(c.encerramento_responsavel_id)}</TableCell>
                    <TableCell className={cn("text-sm", late && "text-destructive font-semibold")}>{fmtD(c.encerramento_prazo_entrega)}</TableCell>
                    <TableCell>
                      {c.situacao_contratual === "encerrado" ? <Badge variant="secondary">Encerrado</Badge>
                        : late ? <Badge variant="destructive">Prazo vencido</Badge>
                        : pr && pr.pending.length === 0 ? <Badge>Meses concluídos</Badge>
                        : <Badge variant="outline">Em encerramento</Badge>}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </div>
      <ClosureDrawer client={openClient} rows={rows} canManage={canManage} onClose={() => setParam("empresa", null)} />
    </AppLayout>
  );
}
