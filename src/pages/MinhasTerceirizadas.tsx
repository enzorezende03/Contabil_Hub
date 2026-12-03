import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import AppLayout from "@/components/AppLayout";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { OUTSOURCING_SERVICES, SITUACAO_LABELS, fetchPartnerClientRows, fmtComp } from "@/lib/outsourcing";
import { OutsourcingDrawer } from "@/components/terceirizacao/OutsourcingDrawer";
import { DeadlineCells } from "@/components/terceirizacao/DeadlineCells";

export default function MinhasTerceirizadas() {
  const [openId, setOpenId] = useState<string | null>(null);
  const { data: links = [] } = useQuery({
    queryKey: ["outsourcing-links"],
    queryFn: async () => {
      const { data, error } = await supabase.from("client_outsourcing").select("*").order("competencia_inicio");
      if (error) throw error;
      return data || [];
    },
  });
  const { data: clients = [] } = useQuery({ queryKey: ["partner-clients"], queryFn: fetchPartnerClientRows });
  const { data: partners = [] } = useQuery({
    queryKey: ["outsourcing-partners"],
    queryFn: async () => (await supabase.from("outsourcing_partners").select("id, nome")).data || [],
  });
  const clientName = (id: string) => clients.find((c: any) => c.id === id)?.razao_social || "—";
  const partnerName = (id: string) => partners.find((p: any) => p.id === id)?.nome || "";
  const openLink = links.find((l: any) => l.id === openId) || null;

  return (
    <AppLayout>
      <div className="p-4 sm:p-6 space-y-4">
        <p className="text-sm text-muted-foreground">Empresas repassadas ao seu escritório pela 2M. Clique em uma linha para ver detalhes, atualizar prazos e registrar notas.</p>
        <div className="rounded-lg border bg-card overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Empresa</TableHead><TableHead>Serviços</TableHead><TableHead>Prazo sugerido</TableHead><TableHead>Prazo do parceiro</TableHead><TableHead>Situação</TableHead></TableRow></TableHeader>
            <TableBody>
              {links.length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Nenhuma empresa repassada no momento.</TableCell></TableRow>}
              {links.map((l: any) => (
                <TableRow key={l.id} className="cursor-pointer" onClick={() => setOpenId(l.id)}>
                  <TableCell>
                    <div className="font-medium text-sm">{clientName(l.client_id)}</div>
                    <div className="text-xs text-muted-foreground">Competências {fmtComp(l.competencia_inicio)} a {l.competencia_fim ? fmtComp(l.competencia_fim) : "em aberto"}</div>
                  </TableCell>
                  <TableCell><div className="flex flex-wrap gap-1">{(l.servicos || []).map((s: string) => <Badge key={s} variant="secondary" className="text-[10px]">{OUTSOURCING_SERVICES.find((x) => x.value === s)?.label || s}</Badge>)}</div></TableCell>
                  <DeadlineCells link={l} />
                  <TableCell><Badge variant="secondary">{SITUACAO_LABELS[l.situacao] || l.situacao}</Badge></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
      <OutsourcingDrawer link={openLink} clientName={openLink ? clientName(openLink.client_id) : ""} partnerName={openLink ? partnerName(openLink.partner_id) : ""}
        mode="parceiro" canEdit onClose={() => setOpenId(null)} />
    </AppLayout>
  );
}
