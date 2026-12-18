import { useRef, useState } from "react";
import { MonthPicker } from "@/components/MonthPicker";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useTeamMembers } from "@/hooks/use-team-members";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Paperclip, X, ExternalLink, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { CellTriBar } from "@/components/competencias/CellTriBar";
import { CLOSURE_BUCKET, checklistComplete, deliveredOutside, monthsPending, requiredItems, responsibilityMonths } from "@/lib/closure";

export type ClosureClient = {
  id: string; razao_social: string; cnpj: string; tributacao: string; competencia_inicio: string;
  data_fim_contrato: string | null; motivo_distrato: string | null; data_distrato: string | null;
  encerramento_prazo_entrega: string | null; encerramento_responsavel_id: string | null; encerramento_observacoes: string | null; encerramento_pendente_desde?: string | null;
  situacao_contratual: string; encerrado_em: string | null; encerrado_por: string | null;
  unidade?: string | null;
};
export type ClosureStatusRow = { client_id: string; month: string; year: string; demand_type: string; status: string };
type Attachment = { path: string; name: string; size?: number };

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.xls,.xlsx,.csv,.doc,.docx";
const fmtDT = (v?: string | null) => (v ? new Date(v).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
const fmtD = (v?: string | null) => (v ? new Date(v + "T12:00:00").toLocaleDateString("pt-BR") : "—");

export function closureProgress(c: ClosureClient, rows: ClosureStatusRow[]) {
  const months = responsibilityMonths(c.competencia_inicio, c.data_fim_contrato);
  const mine = rows.filter((r) => r.client_id === c.id);
  const pending = monthsPending(months, mine, c.encerramento_pendente_desde);
  let done = 0;
  months.forEach((mo) => ["lancamentos", "conciliacao_bancaria", "conciliacao_contabil"].forEach((t) => {
    if (deliveredOutside(mo, c.encerramento_pendente_desde) || mine.some((r) => r.month === mo.month && r.year === mo.year && r.demand_type === t && r.status === "completed")) done++;
  }));
  const pct = months.length ? Math.round((done / (months.length * 3)) * 100) : 0;
  const all = months.map((mo) => {
    const st: Record<string, any> = {};
    mine.forEach((r) => { if (r.month === mo.month && r.year === mo.year) st[r.demand_type] = r.status; });
    return { year: mo.year, label: `${mo.month}/${mo.year.slice(2)}`, statuses: st, outside: deliveredOutside(mo, c.encerramento_pendente_desde) };
  });
  const strip = all.slice(-12);
  const years = Array.from(new Set(all.map((s) => s.year))).reverse().map((y) => ({
    year: y, cells: all.filter((s) => s.year === y), pending: pending.filter((p) => p.year === y).length,
  }));
  return { months, pending, pct, strip, years };
}

export function ClosureDrawer({ client, rows, canManage, onClose }: { client: ClosureClient | null; rows: ClosureStatusRow[]; canManage: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { members } = useTeamMembers();
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendDesde, setPendDesde] = useState<string | null>(null);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [justif, setJustif] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const { data: items = [] } = useQuery({
    queryKey: ["closure-items", client?.id],
    enabled: !!client,
    queryFn: async () => {
      const { data, error } = await supabase.from("client_closure_items").select("*").eq("client_id", client!.id);
      if (error) throw error;
      return data || [];
    },
  });
  const { data: events = [] } = useQuery({
    queryKey: ["closure-events", client?.id],
    enabled: !!client,
    queryFn: async () => {
      const { data, error } = await supabase.from("client_closure_events").select("*").eq("client_id", client!.id).order("created_at", { ascending: true });
      if (error) throw error;
      return data || [];
    },
  });

  if (!client) return null;
  const nameOf = (id?: string | null) => members.find((m) => m.id === id)?.name || "—";
  const pr = closureProgress(client, rows);
  const isOpen = client.situacao_contratual === "em_encerramento";
  const checklistOk = checklistComplete(client.tributacao, items as any);
  const canConclude = isOpen && canManage && pr.pending.length === 0 && pr.months.length > 0 && checklistOk;
  const lastYear = client.data_fim_contrato?.slice(0, 4);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["closure-items", client.id] });
    qc.invalidateQueries({ queryKey: ["closure-events", client.id] });
  };

  const setItem = async (key: string, status: "feito" | "nao_aplica" | null) => {
    const { error } = await supabase.from("client_closure_items").upsert({ client_id: client.id, item_key: key, status } as any, { onConflict: "client_id,item_key" });
    if (error) { toast.error(error.message); return; }
    refresh();
  };

  const sendNote = async () => {
    if (!note.trim() && files.length === 0) return;
    setSending(true);
    const anexos: Attachment[] = [];
    for (const f of files) {
      const safe = f.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${client.id}/${Date.now()}-${safe}`;
      const { error } = await supabase.storage.from(CLOSURE_BUCKET).upload(path, f);
      if (error) { setSending(false); toast.error(`Erro ao enviar ${f.name}: ${error.message}`); return; }
      anexos.push({ path, name: f.name, size: f.size });
    }
    const { error } = await supabase.from("client_closure_events").insert({ client_id: client.id, autor: user!.id, tipo: "nota", texto: note.trim() || "(anexo)", anexos: anexos as any });
    setSending(false);
    if (error) { toast.error(error.message); return; }
    setNote(""); setFiles([]);
    toast.success("Nota registrada");
    refresh();
  };

  const openFile = async (a: Attachment) => {
    const { data, error } = await supabase.storage.from(CLOSURE_BUCKET).createSignedUrl(a.path, 600);
    if (error || !data) { toast.error("Não foi possível abrir o arquivo"); return; }
    window.open(data.signedUrl, "_blank", "noopener");
  };

  const conclude = async () => {
    if (!confirm(`Concluir o encerramento de ${client.razao_social}? Ela sai das telas operacionais e fica só no Cadastro (filtro Encerrado).`)) return;
    setBusy(true);
    const { error } = await supabase.from("clients").update({ situacao_contratual: "encerrado" } as any).eq("id", client.id);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Encerramento concluído");
    qc.invalidateQueries({ queryKey: ["closure-clients"] });
    qc.invalidateQueries({ queryKey: ["clients"] });
    refresh();
  };

  const savePendDesde = async () => {
    const v = pendDesde ?? "";
    setBusy(true);
    const { error } = await supabase.from("clients").update({ encerramento_pendente_desde: v ? `${v}-01` : null } as any).eq("id", client.id);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Pendente a partir de atualizado");
    setPendDesde(null);
    qc.invalidateQueries({ queryKey: ["closure-clients"] });
    refresh();
  };

  const reopen = async () => {
    setBusy(true);
    const { error } = await supabase.rpc("reopen_client_closure" as any, { _client_id: client.id, _justificativa: justif.trim() });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Encerramento reaberto");
    setReopenOpen(false); setJustif("");
    qc.invalidateQueries({ queryKey: ["closure-clients"] });
    qc.invalidateQueries({ queryKey: ["clients"] });
    refresh();
  };

  return (
    <Sheet open={!!client} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="pr-6">{client.razao_social}</SheetTitle>
          <p className="text-sm text-muted-foreground">
            {client.motivo_distrato || "—"} · distrato/baixa {fmtD(client.data_distrato)} · último mês {client.data_fim_contrato ? `${client.data_fim_contrato.slice(5, 7)}/${lastYear}` : "—"}
          </p>
        </SheetHeader>

        <section className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <div><span className="text-muted-foreground">Responsável: </span>{nameOf(client.encerramento_responsavel_id)}</div>
          <div><span className="text-muted-foreground">Prazo final: </span>{fmtD(client.encerramento_prazo_entrega)}</div>
          {client.encerramento_observacoes && <div className="col-span-2 whitespace-pre-wrap"><span className="text-muted-foreground">Observações: </span>{client.encerramento_observacoes}</div>}
          {client.situacao_contratual === "encerrado" && <div className="col-span-2"><Badge variant="secondary">Encerrado em {fmtDT(client.encerrado_em)} por {nameOf(client.encerrado_por)}</Badge></div>}
        </section>

        <section className="mt-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Fechamento até o último mês · {pr.pct}%</h3>
            <Button size="sm" variant="outline" onClick={() => navigate(`/competencias?encerramento=${encodeURIComponent(client.razao_social)}&ano=${lastYear}`)}>
              <ExternalLink className="h-4 w-4" />Lançar {lastYear}
            </Button>
          </div>
          {pr.pending.length === 0
            ? <p className="text-sm text-emerald-700 flex items-center gap-1"><CheckCircle2 className="h-4 w-4" />Todos os meses até o último estão concluídos.</p>
            : <p className="text-sm text-muted-foreground">Faltam {pr.pending.length} {pr.pending.length === 1 ? "mês" : "meses"}: {pr.pending.slice(0, 12).map((m) => `${m.month}/${m.year}`).join(", ")}{pr.pending.length > 12 ? "…" : ""}</p>}
        </section>

        <section className="mt-3 space-y-1">
          <label htmlFor="cd-pend" className="text-sm font-medium">Pendente a partir de</label>
          <div className="flex items-center gap-2">
            <div className="w-64"><MonthPicker id="cd-pend" label="Pendente a partir de" disabled={!canManage || !isOpen}
              value={pendDesde ?? (client.encerramento_pendente_desde?.slice(0, 7) || "")} onChange={(v) => setPendDesde(v)} /></div>
            {canManage && isOpen && pendDesde !== null && <Button size="sm" onClick={savePendDesde} disabled={busy}>Salvar</Button>}
          </div>
          <p className="text-xs text-muted-foreground">Meses anteriores aparecem como "Entregue fora do sistema" e não contam como pendentes.</p>
          <div className="space-y-2 pt-1">
            {pr.years.map((g) => (
              <div key={g.year} className="rounded-md border p-2">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-semibold">{g.year} · {g.pending ? `${g.pending} ${g.pending === 1 ? "mês pendente" : "meses pendentes"}` : "concluído"}</span>
                  <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => navigate(`/competencias?encerramento=${encodeURIComponent(client.razao_social)}&ano=${g.year}`)}>
                    <ExternalLink className="h-3 w-3" />Lançar {g.year}
                  </Button>
                </div>
                <div className="flex flex-wrap gap-0.5">
                  {g.cells.map((s) => (
                    <div key={s.label} title={s.outside ? `${s.label} · Entregue fora do sistema` : s.label} className="flex flex-col items-center">
                      {s.outside ? <div className="w-9 h-[22px] rounded-sm bg-muted-foreground/30 flex items-center justify-center text-[11px] text-muted-foreground">✓</div> : <CellTriBar statuses={s.statuses} />}
                      <span className="text-[9px] text-muted-foreground">{s.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          {pr.years.some((g) => g.cells.some((s) => s.outside)) && <p className="text-xs text-muted-foreground">✓ cinza = Entregue fora do sistema</p>}
        </section>

        <section className="mt-5 space-y-2">
          <h3 className="text-sm font-semibold">Checklist de entregas</h3>
          {requiredItems(client.tributacao).map((it) => {
            const row: any = (items as any[]).find((i) => i.item_key === it.key);
            const st = row?.status as string | null | undefined;
            return (
              <div key={it.key} className="rounded-md border p-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className={cn(st && "text-muted-foreground")}>{it.label}</span>
                  <div className="flex gap-1 shrink-0">
                    <Button size="sm" variant={st === "feito" ? "default" : "outline"} className="h-7 text-xs" disabled={!isOpen} onClick={() => setItem(it.key, st === "feito" ? null : "feito")}>Feito</Button>
                    <Button size="sm" variant={st === "nao_aplica" ? "secondary" : "outline"} className="h-7 text-xs" disabled={!isOpen} onClick={() => setItem(it.key, st === "nao_aplica" ? null : "nao_aplica")}>Não se aplica</Button>
                  </div>
                </div>
                {st && <p className="text-xs text-muted-foreground mt-1">{st === "feito" ? "Marcado" : "Não se aplica"} em {fmtDT(row.marcado_em)} por {nameOf(row.marcado_por)}</p>}
              </div>
            );
          })}
        </section>

        <div className="mt-4 flex justify-end gap-2">
          {isOpen && canManage && (
            <Button onClick={conclude} disabled={!canConclude || busy} title={canConclude ? "" : "Conclua todos os meses e o checklist"}>Concluir encerramento</Button>
          )}
          {client.situacao_contratual === "encerrado" && canManage && (
            <Button variant="outline" onClick={() => setReopenOpen(true)}>Reabrir encerramento</Button>
          )}
        </div>
        {isOpen && canManage && !canConclude && (
          <p className="mt-1 text-right text-xs text-muted-foreground">Disponível quando todos os meses e o checklist estiverem completos.</p>
        )}

        <section className="mt-6 space-y-3">
          <h3 className="text-sm font-semibold">Histórico</h3>
          {events.length === 0 && <p className="text-sm text-muted-foreground">Sem registros.</p>}
          <ol className="space-y-2">
            {(events as any[]).map((e) => (
              <li key={e.id} className="rounded-md border p-2 text-sm">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>{nameOf(e.autor)}</span><span>· {fmtDT(e.created_at)}</span>{e.tipo === "evento" && <span>· evento</span>}
                </div>
                <p className="mt-1 whitespace-pre-wrap">{e.texto}</p>
                {(e.anexos || []).length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-2">
                    {(e.anexos as Attachment[]).map((a) => (
                      <button key={a.path} type="button" onClick={() => openFile(a)} className="inline-flex items-center gap-1 text-xs text-primary underline"><Paperclip className="h-3 w-3" />{a.name}</button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
          <div className="space-y-2 rounded-md border p-2">
            <Textarea aria-label="Nota do encerramento" placeholder="Registrar nota..." value={note} onChange={(e) => setNote(e.target.value)} />
            <input ref={fileRef} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { setFiles((f) => [...f, ...Array.from(e.target.files || [])]); e.target.value = ""; }} />
            {files.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {files.map((f, i) => (
                  <span key={i} className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-xs">{f.name}<button type="button" aria-label="Remover anexo" onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}><X className="h-3 w-3" /></button></span>
                ))}
              </div>
            )}
            <div className="flex justify-between">
              <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}><Paperclip className="h-4 w-4" />Anexar</Button>
              <Button size="sm" onClick={sendNote} disabled={sending || (!note.trim() && files.length === 0)}>{sending ? "Enviando..." : "Registrar nota"}</Button>
            </div>
          </div>
        </section>
      </SheetContent>
      <AlertDialog open={reopenOpen} onOpenChange={(o) => { setReopenOpen(o); if (!o) setJustif(""); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reabrir encerramento</AlertDialogTitle>
            <AlertDialogDescription>{client.razao_social} volta para "Em encerramento". A justificativa fica no histórico.</AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea aria-label="Justificativa" placeholder="Justificativa..." value={justif} onChange={(e) => setJustif(e.target.value)} />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
            <Button onClick={reopen} disabled={busy || justif.trim().length < 5}>Reabrir</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Sheet>
  );
}
