import { useMemo, useState } from "react";
import { isManagementRole } from "@/lib/roles";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import AppLayout from "@/components/AppLayout";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useTeamMembers } from "@/hooks/use-team-members";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  EXECUCAO_SITUACOES, OUTSOURCING_ACCESS_LABELS, OUTSOURCING_SERVICES, SITUACAO_LABELS, fmtComp, isOverdue, needsRevokeReminder,
} from "@/lib/outsourcing";
import { RepassarDialog } from "@/components/terceirizacao/RepassarDialog";
import { OutsourcingDrawer } from "@/components/terceirizacao/OutsourcingDrawer";
import { PartnersTab } from "@/components/terceirizacao/PartnersTab";
import { LinkWarningsTab } from "@/components/terceirizacao/LinkWarningsTab";
import { MonthStrip, type StatusRow } from "@/components/terceirizacao/MonthStrip";
import { DeadlineCells } from "@/components/terceirizacao/DeadlineCells";
import type { ClientOption } from "@/components/terceirizacao/ClientSearchSelect";

const fmtD = (v?: string | null) => (v ? new Date(v + "T12:00:00").toLocaleDateString("pt-BR") : "—");

export default function Terceirizacao() {
  const { isAdmin, profile } = useAuth();
  const canEdit = isAdmin || isManagementRole(profile?.role);
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = params.get("aba") || "empresas";
  const partnerFilter = params.get("parceiro") || "all";
  const setParam = (k: string, v: string) => { const p = new URLSearchParams(params); p.set(k, v); setParams(p, { replace: true }); };
  const [repassar, setRepassar] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  useTeamMembers();

  const { data: partners = [] } = useQuery({
    queryKey: ["outsourcing-partners"],
    queryFn: async () => {
      const { data, error } = await supabase.from("outsourcing_partners").select("*").order("nome");
      if (error) throw error;
      return data || [];
    },
  });
  const { data: links = [] } = useQuery({
    queryKey: ["outsourcing-links"],
    queryFn: async () => {
      const { data, error } = await supabase.from("client_outsourcing").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });
  const { data: clients = [] } = useQuery({
    queryKey: ["outsourcing-clients"],
    queryFn: async () => {
      const { data, error } = await supabase.from("clients").select("id, razao_social, cnpj, apelido").order("razao_social");
      if (error) throw error;
      return (data || []) as ClientOption[];
    },
  });
  const clientIds = useMemo(() => [...new Set(links.map((l: any) => l.client_id))], [links]);
  const { data: statusRows = [] } = useQuery({
    queryKey: ["outsourcing-status", clientIds.join(",")],
    enabled: clientIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("demand_status_entries").select("client_id, month, year, demand_type, status").in("client_id", clientIds);
      if (error) throw error;
      return (data || []) as StatusRow[];
    },
  });

  const clientName = (id: string) => clients.find((c) => c.id === id)?.razao_social || "—";
  const partnerName = (id: string) => partners.find((p: any) => p.id === id)?.nome || "—";
  const filtered = links.filter((l: any) => partnerFilter === "all" || l.partner_id === partnerFilter);
  const active = filtered.filter((l: any) => l.situacao !== "encerrada");
  const kpis = {
    repassadas: active.length,
    execucao: active.filter((l: any) => EXECUCAO_SITUACOES.includes(l.situacao)).length,
    revisao: active.filter((l: any) => l.situacao === "em_revisao").length,
    acessoAtivo: filtered.filter((l: any) => needsRevokeReminder(l)).length,
  };
  const openLink = links.find((l: any) => l.id === openId) || null;

  const revoke = async (id: string) => {
    const { error } = await supabase.from("client_outsourcing").update({ acessos_revogados: true }).eq("id", id);
    if (error) { toast.error(error.message); return; }
    toast.success("Acessos marcados como revogados");
    qc.invalidateQueries({ queryKey: ["outsourcing-links"] });
  };

  const Kpi = ({ label, value, danger }: { label: string; value: number; danger?: boolean }) => (
    <Card className={cn("p-4", danger && value > 0 && "border-destructive bg-destructive/10")}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("text-2xl font-semibold", danger && value > 0 && "text-destructive")}>{value}</p>
    </Card>
  );

  return (
    <AppLayout>
      <div className="p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Select value={partnerFilter} onValueChange={(v) => setParam("parceiro", v)}>
            <SelectTrigger className="w-64" aria-label="Filtrar por parceiro"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os parceiros</SelectItem>
              {partners.map((p: any) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}
            </SelectContent>
          </Select>
          {canEdit && <Button onClick={() => setRepassar(true)}><Plus className="h-4 w-4" />Repassar empresa</Button>}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi label="Empresas repassadas" value={kpis.repassadas} />
          <Kpi label="Em execução pelo parceiro" value={kpis.execucao} />
          <Kpi label="Aguardando revisão da 2M" value={kpis.revisao} />
          <Kpi label="Concluídas com acesso ativo" value={kpis.acessoAtivo} danger />
        </div>

        <Tabs value={tab} onValueChange={(v) => setParam("aba", v)}>
          <TabsList>
            <TabsTrigger value="empresas">Empresas</TabsTrigger>
            <TabsTrigger value="parceiros">Parceiros</TabsTrigger>
            <TabsTrigger value="acessos">Acessos</TabsTrigger>
            <TabsTrigger value="vinculos">Vínculos para revisar</TabsTrigger>
          </TabsList>

          <TabsContent value="empresas">
            <div className="rounded-lg border bg-card overflow-x-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Empresa</TableHead><TableHead>Serviços</TableHead><TableHead>Acessos</TableHead>
                  <TableHead>Fechamento Contábil</TableHead><TableHead>Prazo sugerido</TableHead><TableHead>Prazo do parceiro</TableHead><TableHead>Situação</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {filtered.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Nenhuma empresa repassada.</TableCell></TableRow>}
                  {filtered.map((l: any) => (
                    <TableRow key={l.id} className="cursor-pointer" onClick={() => setOpenId(l.id)}>
                      <TableCell>
                        <div className="font-medium text-sm">{clientName(l.client_id)}</div>
                        <div className="text-xs text-muted-foreground">{partnerName(l.partner_id)} · {fmtComp(l.competencia_inicio)} a {l.competencia_fim ? fmtComp(l.competencia_fim) : "em aberto"}</div>
                      </TableCell>
                      <TableCell><div className="flex flex-wrap gap-1 max-w-[200px]">{(l.servicos || []).map((s: string) => <Badge key={s} variant="secondary" className="text-[10px]">{OUTSOURCING_SERVICES.find((x) => x.value === s)?.label || s}</Badge>)}</div></TableCell>
                      <TableCell>
                        <div className="flex gap-1">
                          <Badge variant="outline" className={cn(l.acesso_documentos && "border-success bg-success/15 text-success")}>{OUTSOURCING_ACCESS_LABELS.acesso_documentos}</Badge>
                          <Badge variant="outline" className={cn(l.acesso_ecac && "border-success bg-success/15 text-success")}>{OUTSOURCING_ACCESS_LABELS.acesso_ecac}</Badge>
                          <Badge variant="outline" className={cn(l.acesso_sci && "border-success bg-success/15 text-success")}>{OUTSOURCING_ACCESS_LABELS.acesso_sci}</Badge>
                        </div>
                      </TableCell>
                      <TableCell><MonthStrip clientId={l.client_id} inicio={l.competencia_inicio} fim={l.competencia_fim} rows={statusRows} /></TableCell>
                      <DeadlineCells link={l} />
                      <TableCell><Badge variant={l.situacao === "concluida" ? "default" : "secondary"}>{SITUACAO_LABELS[l.situacao] || l.situacao}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </TabsContent>

          <TabsContent value="parceiros"><PartnersTab partners={partners as any} canEdit={canEdit} /></TabsContent>

          <TabsContent value="acessos">
            <div className="rounded-lg border bg-card">
              <Table>
                <TableHeader><TableRow><TableHead>Empresa</TableHead><TableHead>Parceiro</TableHead><TableHead>Concluída em</TableHead><TableHead>Nibo</TableHead><TableHead>e-CAC</TableHead><TableHead>SCI</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {filtered.filter((l: any) => needsRevokeReminder(l)).length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Nenhum acesso pendente de revogação.</TableCell></TableRow>}
                  {filtered.filter((l: any) => needsRevokeReminder(l)).map((l: any) => (
                    <TableRow key={l.id}>
                      <TableCell className="font-medium text-sm">{clientName(l.client_id)}</TableCell>
                      <TableCell className="text-sm">{partnerName(l.partner_id)}</TableCell>
                      <TableCell className="text-sm">{fmtD(l.concluida_em)}</TableCell>
                      <TableCell className="text-sm">{l.acesso_documentos ? "Liberado" : "—"}</TableCell>
                      <TableCell className="text-sm">{l.acesso_ecac ? "Liberado" : "—"}</TableCell>
                      <TableCell className="text-sm">{l.acesso_sci ? "Liberado" : "—"}</TableCell>
                      <TableCell className="text-right">{canEdit && <Button size="sm" variant="destructive" onClick={() => revoke(l.id)}>Marcar como revogado</Button>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </TabsContent>

          <TabsContent value="vinculos"><LinkWarningsTab clients={clients} canEdit={canEdit} /></TabsContent>
        </Tabs>
      </div>

      <RepassarDialog open={repassar} onOpenChange={setRepassar} clients={clients} partners={partners as any} />
      <OutsourcingDrawer link={openLink} clientName={openLink ? clientName(openLink.client_id) : ""} partnerName={openLink ? partnerName(openLink.partner_id) : ""}
        mode="2m" canEdit={canEdit} onClose={() => setOpenId(null)} />
    </AppLayout>
  );
}
