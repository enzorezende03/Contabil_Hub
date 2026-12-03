import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import type { ClientOption } from "./ClientSearchSelect";

const TABELA: Record<string, string> = { demand_status_entries: "Status do Fechamento", closing_attachments: "Anexo do Fechamento" };
const NONE = "__none__";

export function LinkWarningsTab({ clients, canEdit }: { clients: ClientOption[]; canEdit: boolean }) {
  const qc = useQueryClient();
  const [showDone, setShowDone] = useState(false);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const { data: rows = [] } = useQuery({
    queryKey: ["client-link-warnings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("client_link_warnings").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });
  const list = rows.filter((r: any) => showDone || !r.revisado);
  const byId = (id?: string | null) => clients.find((c) => c.id === id);

  const resolve = async (w: any) => {
    const sel = choice[w.id] ?? w.client_id_escolhido ?? NONE;
    const { error } = await supabase.rpc("resolve_client_link_warning", { _warning_id: w.id, _client_id: sel === NONE ? null : sel });
    if (error) { toast.error(error.message); return; }
    toast.success("Vínculo revisado");
    qc.invalidateQueries({ queryKey: ["client-link-warnings"] });
  };

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-sm"><Switch checked={showDone} onCheckedChange={setShowDone} />Mostrar já revisados</label>
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader><TableRow><TableHead>Registro</TableHead><TableHead>Nome gravado</TableHead><TableHead>Cadastro escolhido</TableHead><TableHead>Motivo</TableHead><TableHead>Cadastro correto</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {list.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Nenhum vínculo para revisar.</TableCell></TableRow>}
            {list.map((w: any) => {
              const candidates = clients.filter((c) => c.razao_social === w.client_name);
              const chosen = byId(w.client_id_escolhido);
              return (
                <TableRow key={w.id}>
                  <TableCell className="text-sm">{TABELA[w.tabela] || w.tabela}<div className="text-xs text-muted-foreground">{new Date(w.created_at).toLocaleString("pt-BR")}</div></TableCell>
                  <TableCell className="text-sm">{w.client_name}</TableCell>
                  <TableCell className="text-sm">{chosen ? `${chosen.razao_social} · ${chosen.cnpj}` : <Badge variant="secondary">Sem vínculo</Badge>}</TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-[220px]">{w.motivo}</TableCell>
                  <TableCell className="min-w-[220px]">
                    {canEdit && !w.revisado ? (
                      <Select value={choice[w.id] ?? w.client_id_escolhido ?? NONE} onValueChange={(v) => setChoice((c) => ({ ...c, [w.id]: v }))}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>Sem vínculo</SelectItem>
                          {candidates.map((c) => <SelectItem key={c.id} value={c.id}>{c.cnpj}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : w.revisado ? <Badge>Revisado</Badge> : "—"}
                  </TableCell>
                  <TableCell className="text-right">{canEdit && !w.revisado && <Button size="sm" onClick={() => resolve(w)}>Marcar como revisado</Button>}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
