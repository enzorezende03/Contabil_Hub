import { useEffect, useMemo, useRef, useState } from "react";
import { MonthPicker } from "@/components/MonthPicker";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useTeamMembers } from "@/hooks/use-team-members";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { AlertTriangle, Paperclip, X } from "lucide-react";
import {
  ATTACHMENT_ACCEPT, OUTSOURCING_ACCESS_LABELS, OUTSOURCING_BUCKET, OUTSOURCING_SERVICES, partnerSituacaoOptions,
  REVOKE_REMINDER, SITUACAO_LABELS, fmtComp, needsRevokeReminder, type OutsourcingAttachment,
} from "@/lib/outsourcing";
import { ServiceChecks } from "./ServiceChecks";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export type OutsourcingLink = Record<string, any> & { id: string; client_id: string; partner_id: string };

interface Props {
  link: OutsourcingLink | null;
  clientName: string;
  partnerName: string;
  mode: "2m" | "parceiro";
  canEdit: boolean;
  onClose: () => void;
}

const fmtDT = (v?: string | null) => (v ? new Date(v).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
const fmtD = (v?: string | null) => (v ? new Date(v + "T12:00:00").toLocaleDateString("pt-BR") : "—");
const toMonth = (d?: string | null) => (d ? d.slice(0, 7) : "");
const fromMonth = (m: string) => (m ? `${m}-01` : null);

export function OutsourcingDrawer({ link, clientName, partnerName, mode, canEdit, onClose }: Props) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { members } = useTeamMembers();
  const [form, setForm] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [delOpen, setDelOpen] = useState(false);
  const [justif, setJustif] = useState("");
  const [deleting, setDeleting] = useState(false);

  const { data: partnerList = [] } = useQuery({
    queryKey: ["outsourcing-partners"],
    enabled: mode === "2m",
    queryFn: async () => {
      const { data, error } = await supabase.from("outsourcing_partners").select("*").order("nome");
      if (error) throw error;
      return data || [];
    },
  });

  useEffect(() => {
    if (link) setForm({ ...link });
    setNote("");
    setFiles([]);
  }, [link?.id, link?.updated_at]);

  const { data: people = [] } = useQuery({
    queryKey: ["outsourcing-people", link?.id, link?.updated_at],
    enabled: !!link,
    queryFn: async () => {
      const { data } = await supabase.rpc("outsourcing_people", { _outsourcing_id: link!.id });
      return (data || []) as { user_id: string; display_name: string }[];
    },
  });
  const nameOf = (id?: string | null) => (id ? people.find((p) => p.user_id === id)?.display_name || members.find((m) => m.id === id)?.name || "—" : "—");

  const { data: events = [] } = useQuery({
    queryKey: ["outsourcing-events", link?.id],
    enabled: !!link,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("client_outsourcing_events").select("*").eq("outsourcing_id", link!.id).order("created_at", { ascending: true });
      if (error) throw error;
      return data || [];
    },
  });

  const { data: lastReview } = useQuery({
    queryKey: ["outsourcing-last-review", link?.id, link?.competencia_inicio, link?.competencia_fim],
    enabled: !!link,
    queryFn: async () => {
      let q = supabase.from("review_submissions").select("id, competencia, cycle_number, status, submitted_at, reviewed_at")
        .eq("client_id", link!.client_id).gte("competencia", link!.competencia_inicio);
      if (link!.competencia_fim) q = q.lte("competencia", link!.competencia_fim);
      const { data } = await q.order("submitted_at", { ascending: false }).limit(1);
      return data?.[0] || null;
    },
  });

  if (!link) return null;
  const is2M = mode === "2m";
  const editable = canEdit;
  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }));
  const partnerOptions = partnerSituacaoOptions(link.situacao);
  const partnerCanSetSituacao = partnerOptions.length > 1;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["outsourcing-links"] });
    qc.invalidateQueries({ queryKey: ["outsourcing-events", link.id] });
  };

  const save = async () => {
    setSaving(true);
    const partnerFields = ["responsavel_parceiro", "prazo_parceiro", "concluida_em", "situacao"];
    const fields = is2M
      ? [...partnerFields, "partner_id", "competencia_inicio", "competencia_fim", "servicos", "responsavel_2m", "prazo_sugerido_2m", "acesso_documentos", "acesso_ecac", "acesso_sci", "acessos_revogados", "enviada_em"]
      : partnerFields;
    const patch: Record<string, any> = {};
    fields.forEach((k) => {
      const v = form[k] === "" ? null : form[k];
      if (JSON.stringify(v ?? null) !== JSON.stringify(link[k] ?? null)) patch[k] = v;
    });
    if (Object.keys(patch).length === 0) { setSaving(false); toast.info("Nada para salvar"); return; }
    const { error } = await supabase.from("client_outsourcing").update(patch as any).eq("id", link.id);
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Vínculo atualizado");
    refresh();
  };

  const removeLink = async () => {
    if (justif.trim().length < 5) { toast.error("Informe a justificativa (mínimo 5 caracteres)"); return; }
    setDeleting(true);
    const { error: logErr } = await supabase.from("demand_deletions").insert({
      demand_id: link.id, client: clientName, justificativa: justif.trim(), deleted_by: user!.id,
      snapshot: { origem: "terceirizacao", parceiro: partnerName, vinculo: link, historico: events } as any,
    });
    if (logErr) { setDeleting(false); toast.error(logErr.message); return; }
    const { error } = await supabase.from("client_outsourcing").delete().eq("id", link.id);
    setDeleting(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Repasse excluído");
    setDelOpen(false); setJustif("");
    qc.invalidateQueries({ queryKey: ["outsourcing-links"] });
    onClose();
  };

  const sendNote = async () => {
    if (!note.trim() && files.length === 0) return;
    setSending(true);
    const anexos: OutsourcingAttachment[] = [];
    for (const f of files) {
      const safe = f.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${link.id}/${Date.now()}-${safe}`;
      const { error } = await supabase.storage.from(OUTSOURCING_BUCKET).upload(path, f);
      if (error) { setSending(false); toast.error(`Erro ao enviar ${f.name}: ${error.message}`); return; }
      anexos.push({ path, name: f.name, size: f.size });
    }
    const { error } = await supabase.from("client_outsourcing_events").insert({
      outsourcing_id: link.id, autor: user!.id, lado: is2M ? "2M" : "Parceiro", tipo: "nota",
      texto: note.trim() || "(anexo)", anexos: anexos as any,
    });
    setSending(false);
    if (error) { toast.error(error.message); return; }
    setNote(""); setFiles([]);
    toast.success("Nota registrada");
    refresh();
    qc.invalidateQueries({ queryKey: ["outsourcing-people", link.id] });
  };

  const openFile = async (a: OutsourcingAttachment) => {
    const { data, error } = await supabase.storage.from(OUTSOURCING_BUCKET).createSignedUrl(a.path, 600);
    if (error || !data) { toast.error("Não foi possível abrir o arquivo"); return; }
    window.open(data.signedUrl, "_blank", "noopener");
  };

  const accessRow = (key: "acesso_documentos" | "acesso_ecac" | "acesso_sci", label: string, at?: string, by?: string) => (
    <div className="flex items-center justify-between gap-2 rounded-md border p-2">
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={!!form[key]} disabled={!is2M || !editable} onCheckedChange={(v) => set(key, !!v)} />
        {label}
      </label>
      <span className="text-xs text-muted-foreground text-right">
        {link[at!] ? `${link[key] ? "Liberado" : "Retirado"} em ${fmtDT(link[at!])} por ${nameOf(link[by!])}` : "Sem marcação"}
      </span>
    </div>
  );

  return (
    <Sheet open={!!link} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="pr-6">{clientName}</SheetTitle>
          <p className="text-sm text-muted-foreground">
            {partnerName} · {fmtComp(link.competencia_inicio)} a {link.competencia_fim ? fmtComp(link.competencia_fim) : "em aberto"}
          </p>
        </SheetHeader>

        {is2M && needsRevokeReminder(link as any) && (
          <div className="mt-4 flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm font-medium text-destructive">
            <AlertTriangle className="h-4 w-4" /> {REVOKE_REMINDER}
          </div>
        )}

        <section className="mt-5 space-y-3">
          <h3 className="text-sm font-semibold">Dados do vínculo</h3>
          {is2M && (
            <>
              <div>
                <Label>Parceiro</Label>
                <Select disabled={!editable} value={form.partner_id || ""} onValueChange={(v) => set("partner_id", v)}>
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>{(partnerList as any[]).filter((p) => p.ativo || p.id === link.partner_id).map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label htmlFor="od-1">Competência início</Label><MonthPicker id="od-1" label="Competência início" allowEmpty={false} disabled={!editable} value={toMonth(form.competencia_inicio)} onChange={(v) => set("competencia_inicio", fromMonth(v))} /></div>
                <div><Label htmlFor="od-2">Competência fim</Label><MonthPicker id="od-2" label="Competência fim" disabled={!editable} value={toMonth(form.competencia_fim)} onChange={(v) => set("competencia_fim", fromMonth(v))} /></div>
              </div>
              <div>
                <Label>Serviços</Label>
                <ServiceChecks value={form.servicos || []} onChange={(v) => set("servicos", v)} disabled={!editable} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Responsável 2M</Label>
                  <Select disabled={!editable} value={form.responsavel_2m || ""} onValueChange={(v) => set("responsavel_2m", v)}>
                    <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                    <SelectContent>{members.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div><Label htmlFor="od-3">Prazo sugerido 2M</Label><Input id="od-3" type="date" disabled={!editable} value={form.prazo_sugerido_2m || ""} onChange={(e) => set("prazo_sugerido_2m", e.target.value)} /></div>
              </div>
            </>
          )}
          {!is2M && (
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><span className="text-muted-foreground">Serviços: </span>{(link.servicos || []).map((s: string) => OUTSOURCING_SERVICES.find((x) => x.value === s)?.label || s).join(", ")}</div>
              <div><span className="text-muted-foreground">Responsável 2M: </span>{nameOf(link.responsavel_2m)}</div>
              <div><span className="text-muted-foreground">Prazo sugerido 2M: </span>{fmtD(link.prazo_sugerido_2m)}</div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div><Label htmlFor="od-4">Responsável do parceiro</Label><Input id="od-4" disabled={!editable} value={form.responsavel_parceiro || ""} onChange={(e) => set("responsavel_parceiro", e.target.value)} /></div>
            <div><Label htmlFor="od-5">Prazo do parceiro</Label><Input id="od-5" type="date" disabled={!editable} value={form.prazo_parceiro || ""} onChange={(e) => set("prazo_parceiro", e.target.value)} /></div>
            <div><Label htmlFor="od-6">Data de conclusão</Label><Input id="od-6" type="date" disabled={!editable} value={form.concluida_em || ""} onChange={(e) => set("concluida_em", e.target.value)} /></div>
            <div>
              <Label>Situação</Label>
              <Select disabled={!editable || (!is2M && !partnerCanSetSituacao)} value={form.situacao} onValueChange={(v) => set("situacao", v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(is2M ? Object.keys(SITUACAO_LABELS) : partnerOptions).map((s) => (
                    <SelectItem key={s} value={s}>{SITUACAO_LABELS[s] || s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </section>

        {is2M && (
          <section className="mt-5 space-y-2">
            <h3 className="text-sm font-semibold">Acessos</h3>
            {accessRow("acesso_documentos", OUTSOURCING_ACCESS_LABELS.acesso_documentos, "acesso_documentos_marcado_em", "acesso_documentos_por")}
            {accessRow("acesso_ecac", OUTSOURCING_ACCESS_LABELS.acesso_ecac, "acesso_ecac_marcado_em", "acesso_ecac_por")}
            {accessRow("acesso_sci", OUTSOURCING_ACCESS_LABELS.acesso_sci, "acesso_sci_marcado_em", "acesso_sci_por")}
            <div className="flex items-center justify-between gap-2 rounded-md border p-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={!!form.acessos_revogados} disabled={!editable} onCheckedChange={(v) => set("acessos_revogados", !!v)} />
                Acessos revogados
              </label>
              <span className="text-xs text-muted-foreground text-right">
                {link.acessos_revogados_em ? `${link.acessos_revogados ? "Revogado" : "Desfeito"} em ${fmtDT(link.acessos_revogados_em)} por ${nameOf(link.acessos_revogados_por)}` : "Sem marcação"}
              </span>
            </div>
          </section>
        )}

        {editable && (
          <div className="mt-4 flex justify-between gap-2">
            {is2M ? <Button variant="outline" className="text-destructive" onClick={() => setDelOpen(true)}>Excluir repasse</Button> : <span />}
            <Button onClick={save} disabled={saving}>{saving ? "Salvando..." : "Salvar alterações"}</Button>
          </div>
        )}

        <section className="mt-6 space-y-2">
          <h3 className="text-sm font-semibold">Última submissão de Revisão no período</h3>
          {lastReview ? (
            <div className="rounded-md border p-2 text-sm">
              Competência {fmtComp(lastReview.competencia)} · ciclo {lastReview.cycle_number} · <Badge variant="secondary">{lastReview.status}</Badge>
              <div className="text-xs text-muted-foreground">Enviada em {fmtDT(lastReview.submitted_at)}{lastReview.reviewed_at ? ` · revisada em ${fmtDT(lastReview.reviewed_at)}` : ""}</div>
            </div>
          ) : <p className="text-sm text-muted-foreground">Nenhuma submissão no período.</p>}
        </section>

        <section className="mt-6 space-y-3">
          <h3 className="text-sm font-semibold">Histórico</h3>
          {events.length === 0 && <p className="text-sm text-muted-foreground">Sem registros.</p>}
          <ol className="space-y-2">
            {events.map((e: any) => (
              <li key={e.id} className="rounded-md border p-2 text-sm">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant={e.lado === "2M" ? "default" : "secondary"}>{e.lado}</Badge>
                  <span>{nameOf(e.autor)}</span>
                  <span>· {fmtDT(e.created_at)}</span>
                  {e.tipo === "evento" && <span>· evento</span>}
                </div>
                <p className="mt-1 whitespace-pre-wrap">{e.texto}</p>
                {(e.anexos || []).length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-2">
                    {(e.anexos as OutsourcingAttachment[]).map((a) => (
                      <button key={a.path} type="button" onClick={() => openFile(a)} className="inline-flex items-center gap-1 text-xs text-primary underline">
                        <Paperclip className="h-3 w-3" />{a.name}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
          {editable && (
            <div className="space-y-2 rounded-md border p-2">
              <Textarea aria-label="Nota" placeholder="Registrar nota..." value={note} onChange={(e) => setNote(e.target.value)} />
              <input ref={fileRef} type="file" multiple accept={ATTACHMENT_ACCEPT} className="hidden"
                onChange={(e) => { setFiles((f) => [...f, ...Array.from(e.target.files || [])]); e.target.value = ""; }} />
              {files.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {files.map((f, i) => (
                    <span key={i} className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-xs">
                      {f.name}<button type="button" aria-label="Remover anexo" onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button>
                    </span>
                  ))}
                </div>
              )}
              <div className="flex justify-between">
                <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Paperclip className="h-4 w-4" />Anexar</Button>
                <Button size="sm" onClick={sendNote} disabled={sending || (!note.trim() && files.length === 0)}>{sending ? "Enviando..." : "Registrar nota"}</Button>
              </div>
            </div>
          )}
        </section>
      </SheetContent>
      <AlertDialog open={delOpen} onOpenChange={(o) => { setDelOpen(o); if (!o) setJustif(""); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir repasse</AlertDialogTitle>
            <AlertDialogDescription>
              {clientName} · {partnerName}. O parceiro perde o acesso a esta empresa. Uma cópia do repasse e do histórico fica guardada com a justificativa.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea aria-label="Justificativa" placeholder="Justificativa da exclusão..." value={justif} onChange={(e) => setJustif(e.target.value)} />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <Button variant="destructive" onClick={removeLink} disabled={deleting || justif.trim().length < 5}>{deleting ? "Excluindo..." : "Excluir"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sheet>
  );
}
