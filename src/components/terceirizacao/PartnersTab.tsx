import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Plus, UserPlus, Pencil } from "lucide-react";

type Partner = { id: string; nome: string; cnpj: string | null; contato: string | null; email: string | null; ativo: boolean };

export function PartnersTab({ partners, canEdit }: { partners: Partner[]; canEdit: boolean }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Partial<Partner> | null>(null);
  const [userFor, setUserFor] = useState<Partner | null>(null);
  const [u, setU] = useState({ nome: "", email: "", senha: "" });
  const [busy, setBusy] = useState(false);

  const { data: partnerUsers = [] } = useQuery({
    queryKey: ["partner-users"],
    queryFn: async () => {
      const { data } = await supabase.from("partner_users").select("user_id, partner_id");
      const ids = (data || []).map((d) => d.user_id);
      const { data: profs } = ids.length ? await supabase.from("profiles").select("user_id, display_name").in("user_id", ids) : { data: [] as any[] };
      return (data || []).map((d) => ({ ...d, name: profs?.find((p: any) => p.user_id === d.user_id)?.display_name || "—" }));
    },
  });

  const savePartner = async () => {
    if (!edit?.nome?.trim()) { toast.error("Informe o nome"); return; }
    setBusy(true);
    const row = { nome: edit.nome.trim(), cnpj: edit.cnpj || null, contato: edit.contato || null, email: edit.email || null, ativo: edit.ativo ?? true };
    const { error } = edit.id
      ? await supabase.from("outsourcing_partners").update(row).eq("id", edit.id)
      : await supabase.from("outsourcing_partners").insert(row);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Parceiro salvo");
    qc.invalidateQueries({ queryKey: ["outsourcing-partners"] });
    setEdit(null);
  };

  const createUser = async () => {
    if (!userFor) return;
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("create-user", {
      body: { email: u.email, password: u.senha, display_name: u.nome, role: "parceiro", app_role: "parceiro", partner_id: userFor.id },
    });
    setBusy(false);
    if (error || data?.error) {
      let msg = typeof data?.error === "string" ? data.error : "Erro ao criar usuário";
      try { const body = await (error as any)?.context?.json?.(); if (body?.error) msg = typeof body.error === "string" ? body.error : Object.values(body.error).flat().join(", "); } catch { /* ignore */ }
      toast.error(msg);
      return;
    }
    toast.success("Usuário do parceiro criado");
    qc.invalidateQueries({ queryKey: ["partner-users"] });
    setUserFor(null);
    setU({ nome: "", email: "", senha: "" });
  };

  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="flex justify-end"><Button onClick={() => setEdit({ ativo: true })}><Plus className="h-4 w-4" />Novo parceiro</Button></div>
      )}
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader><TableRow><TableHead>Nome</TableHead><TableHead>CNPJ</TableHead><TableHead>Contato</TableHead><TableHead>E-mail</TableHead><TableHead>Situação</TableHead><TableHead>Usuários</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {partners.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Nenhum parceiro cadastrado.</TableCell></TableRow>}
            {partners.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="font-medium">{p.nome}</TableCell>
                <TableCell>{p.cnpj || "—"}</TableCell>
                <TableCell>{p.contato || "—"}</TableCell>
                <TableCell>{p.email || "—"}</TableCell>
                <TableCell>{p.ativo ? <Badge>Ativo</Badge> : <Badge variant="secondary">Inativo</Badge>}</TableCell>
                <TableCell className="text-sm">{partnerUsers.filter((x) => x.partner_id === p.id).map((x) => x.name).join(", ") || "—"}</TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {canEdit && <>
                    <Button variant="ghost" size="sm" onClick={() => setEdit(p)}><Pencil className="h-4 w-4" />Editar</Button>
                    <Button variant="ghost" size="sm" onClick={() => setUserFor(p)}><UserPlus className="h-4 w-4" />Criar usuário</Button>
                  </>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{edit?.id ? "Editar parceiro" : "Novo parceiro"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label htmlFor="pn">Nome</Label><Input id="pn" value={edit?.nome || ""} onChange={(e) => setEdit({ ...edit, nome: e.target.value })} /></div>
            <div><Label htmlFor="pc">CNPJ</Label><Input id="pc" value={edit?.cnpj || ""} onChange={(e) => setEdit({ ...edit, cnpj: e.target.value })} /></div>
            <div><Label htmlFor="pt">Contato</Label><Input id="pt" value={edit?.contato || ""} onChange={(e) => setEdit({ ...edit, contato: e.target.value })} /></div>
            <div><Label htmlFor="pe">E-mail</Label><Input id="pe" type="email" value={edit?.email || ""} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></div>
            <label className="flex items-center gap-2 text-sm"><Switch checked={edit?.ativo ?? true} onCheckedChange={(v) => setEdit({ ...edit, ativo: v })} />Ativo</label>
          </div>
          <DialogFooter><Button onClick={savePartner} disabled={busy}>Salvar</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!userFor} onOpenChange={(o) => !o && setUserFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Criar usuário Parceiro externo — {userFor?.nome}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div><Label htmlFor="un">Nome</Label><Input id="un" value={u.nome} onChange={(e) => setU({ ...u, nome: e.target.value })} /></div>
            <div><Label htmlFor="ue">E-mail</Label><Input id="ue" type="email" value={u.email} onChange={(e) => setU({ ...u, email: e.target.value })} /></div>
            <div><Label htmlFor="us">Senha inicial</Label><Input id="us" type="password" value={u.senha} onChange={(e) => setU({ ...u, senha: e.target.value })} /></div>
            <p className="text-xs text-muted-foreground">O usuário verá apenas as empresas e competências repassadas a este parceiro.</p>
          </div>
          <DialogFooter><Button onClick={createUser} disabled={busy}>{busy ? "Criando..." : "Criar usuário"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
