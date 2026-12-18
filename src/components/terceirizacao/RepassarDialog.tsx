import { useState } from "react";
import { MonthPicker } from "@/components/MonthPicker";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useTeamMembers } from "@/hooks/use-team-members";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { OUTSOURCING_ACCESS_LABELS } from "@/lib/outsourcing";
import { ClientSearchSelect, type ClientOption } from "./ClientSearchSelect";
import { ServiceChecks } from "./ServiceChecks";

export function RepassarDialog({ open, onOpenChange, clients, partners }: {
  open: boolean; onOpenChange: (o: boolean) => void; clients: ClientOption[]; partners: { id: string; nome: string; ativo: boolean }[];
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { members } = useTeamMembers();
  const empty = { client_id: null as string | null, partner_id: "", ini: "", fim: "", servicos: [] as string[], resp: "", prazo: "", nibo: false, ecac: false, sci: false };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof empty, v: any) => setF((s) => ({ ...s, [k]: v }));

  const submit = async () => {
    if (!f.client_id || !f.partner_id || !f.ini || f.servicos.length === 0) {
      toast.error("Informe empresa, parceiro, competência início e ao menos um serviço");
      return;
    }
    if (f.fim && f.fim < f.ini) { toast.error("Competência fim antes do início"); return; }
    setBusy(true);
    const { error } = await supabase.from("client_outsourcing").insert({
      client_id: f.client_id, partner_id: f.partner_id,
      competencia_inicio: `${f.ini}-01`, competencia_fim: f.fim ? `${f.fim}-01` : null,
      servicos: f.servicos, responsavel_2m: f.resp || null, prazo_sugerido_2m: f.prazo || null,
      acesso_documentos: f.nibo, acesso_ecac: f.ecac, acesso_sci: f.sci,
      situacao: f.nibo || f.ecac || f.sci ? "liberada" : "aguardando_acesso",
      enviada_em: new Date().toISOString().slice(0, 10), created_by: user?.id,
    } as any);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Empresa repassada");
    qc.invalidateQueries({ queryKey: ["outsourcing-links"] });
    setF(empty);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>Repassar empresa</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>Empresa</Label><ClientSearchSelect clients={clients} value={f.client_id} onChange={(v) => set("client_id", v)} /></div>
          <div>
            <Label>Parceiro</Label>
            <Select value={f.partner_id} onValueChange={(v) => set("partner_id", v)}>
              <SelectTrigger aria-label="Parceiro"><SelectValue placeholder="Selecione o parceiro" /></SelectTrigger>
              <SelectContent>{partners.filter((p) => p.ativo).map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="rp-ini">Competência início</Label><MonthPicker id="rp-ini" label="Competência início" allowEmpty={false} value={f.ini} onChange={(v) => set("ini", v)} /></div>
            <div><Label htmlFor="rp-fim">Competência fim</Label><MonthPicker id="rp-fim" label="Competência fim" value={f.fim} onChange={(v) => set("fim", v)} /></div>
          </div>
          <div><Label>Serviços</Label><ServiceChecks value={f.servicos} onChange={(v) => set("servicos", v)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Responsável 2M</Label>
              <Select value={f.resp} onValueChange={(v) => set("resp", v)}>
                <SelectTrigger aria-label="Responsável 2M"><SelectValue placeholder="Selecione" /></SelectTrigger>
                <SelectContent>{members.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label htmlFor="rp-prazo">Prazo sugerido pela 2M</Label><Input id="rp-prazo" type="date" value={f.prazo} onChange={(e) => set("prazo", e.target.value)} /></div>
          </div>
          <div className="flex gap-6">
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.nibo} onCheckedChange={(v) => set("nibo", !!v)} />{OUTSOURCING_ACCESS_LABELS.acesso_documentos}</label>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.ecac} onCheckedChange={(v) => set("ecac", !!v)} />{OUTSOURCING_ACCESS_LABELS.acesso_ecac}</label>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.sci} onCheckedChange={(v) => set("sci", !!v)} />{OUTSOURCING_ACCESS_LABELS.acesso_sci}</label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={submit} disabled={busy}>{busy ? "Salvando..." : "Repassar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
