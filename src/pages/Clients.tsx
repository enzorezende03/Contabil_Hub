import { useState, useRef } from "react";
import { MonthPicker } from "@/components/MonthPicker";
import { isManagementRole } from "@/lib/roles";
import { Checkbox } from "@/components/ui/checkbox";
import AppLayout from "@/components/AppLayout";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { canPerformAction, useActionPermissions } from "@/hooks/use-action-permissions";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Plus, Pencil, Trash2, Building2, Search, Upload, Download, AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import { useTeamMembers } from "@/hooks/use-team-members";
import { ClientContactsManager } from "@/components/ClientContactsManager";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { CLOSURE_MOTIVOS, SITUACAO_CONTRATUAL_LABELS, lastDayOfMonth } from "@/lib/closure";

function formatDateBR(iso: string | null | undefined) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export type ContractStatus = "ativo" | "encerrando" | "encerrado_ok" | "encerrado_pendente";

export function getContractStatus(dataFim: string | null | undefined, hasOpenBacklog: boolean): ContractStatus {
  if (!dataFim) return "ativo";
  const today = new Date(); today.setHours(0,0,0,0);
  const fim = new Date(dataFim + "T00:00:00");
  if (fim.getTime() >= today.getTime()) return "encerrando";
  return hasOpenBacklog ? "encerrado_pendente" : "encerrado_ok";
}

const TRIBUTACAO_OPTIONS = [
  { value: "simples_nacional", label: "Simples Nacional" },
  { value: "lucro_presumido", label: "Lucro Presumido" },
  { value: "lucro_real", label: "Lucro Real" },
  { value: "isenta_imune", label: "Isenta/Imune" },
];

const UNIDADE_OPTIONS = [
  { value: "2m_contabilidade", label: "2M Contabilidade" },
  { value: "2m_saude", label: "2M Saúde" },
];

const PERFIL_OPTIONS = [
  { value: "vip", label: "VIP" },
  { value: "premium", label: "Premium" },
  { value: "standard", label: "Standard" },
  { value: "basico", label: "Básico" },
];

const PERFIL_LABELS: Record<string, string> = Object.fromEntries(
  PERFIL_OPTIONS.map((p) => [p.value, p.label])
);

const PERFIL_COLORS: Record<string, string> = {
  vip: "bg-yellow-500/15 text-yellow-600",
  premium: "bg-purple-500/15 text-purple-600",
  standard: "bg-blue-500/15 text-blue-600",
  basico: "bg-gray-500/15 text-gray-600",
};

const TRIBUTACAO_LABELS: Record<string, string> = Object.fromEntries(
  TRIBUTACAO_OPTIONS.map((t) => [t.value, t.label])
);

const UNIDADE_LABELS: Record<string, string> = Object.fromEntries(
  UNIDADE_OPTIONS.map((u) => [u.value, u.label])
);

interface ClientForm {
  cnpj: string;
  razao_social: string;
  tributacao: string;
  unidade: string;
  obrigatoriedade_ecd: boolean;
  competencia_inicio: string;
  perfil: string;
  data_fim_contrato: string;
  motivo_distrato: string;
  carteira_responsavel_id: string;
  situacao_contratual: string;
  data_distrato: string;
  ultimo_mes: string;
  encerramento_prazo_entrega: string;
  encerramento_responsavel_id: string;
  encerramento_observacoes: string;
}

const emptyForm: ClientForm = {
  cnpj: "",
  razao_social: "",
  tributacao: "simples_nacional",
  unidade: "2m_contabilidade",
  obrigatoriedade_ecd: false,
  competencia_inicio: "",
  perfil: "standard",
  data_fim_contrato: "",
  motivo_distrato: "",
  carteira_responsavel_id: "",
  situacao_contratual: "ativo",
  data_distrato: "",
  ultimo_mes: "",
  encerramento_prazo_entrega: "",
  encerramento_responsavel_id: "",
  encerramento_observacoes: "",
};

function formatCnpj(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 14);
  return digits
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

/**
 * Normaliza um valor de "Competência Início" para o formato MM/YYYY.
 * Aceita: MM/YYYY, M/YYYY, YYYY-MM, YYYY-MM-DD, YYYY/MM/DD, datas Date e seriais Excel.
 * Retorna null se não conseguir interpretar.
 */
export function normalizeCompetencia(input: unknown): string | null {
  if (input == null || input === "") return null;

  // Date object (xlsx pode entregar Date)
  if (input instanceof Date && !isNaN(input.getTime())) {
    const mm = String(input.getMonth() + 1).padStart(2, "0");
    return `${mm}/${input.getFullYear()}`;
  }

  // Serial Excel (número)
  if (typeof input === "number" && isFinite(input)) {
    // Excel epoch: 1899-12-30
    const ms = Math.round(input * 86400000) + Date.UTC(1899, 11, 30);
    const d = new Date(ms);
    if (!isNaN(d.getTime())) {
      const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
      return `${mm}/${d.getUTCFullYear()}`;
    }
  }

  const raw = String(input).trim();
  if (!raw) return null;

  // YYYY-MM-DD ou YYYY/MM/DD
  let m = raw.match(/^(\d{4})[-/](\d{1,2})[-/]\d{1,2}/);
  if (m) return `${m[2].padStart(2, "0")}/${m[1]}`;

  // YYYY-MM ou YYYY/MM
  m = raw.match(/^(\d{4})[-/](\d{1,2})$/);
  if (m) return `${m[2].padStart(2, "0")}/${m[1]}`;

  // MM/YYYY ou M/YYYY
  m = raw.match(/^(\d{1,2})\/(\d{4})$/);
  if (m) {
    const mo = parseInt(m[1], 10);
    if (mo >= 1 && mo <= 12) return `${String(mo).padStart(2, "0")}/${m[2]}`;
  }

  // DD/MM/YYYY
  m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const mo = parseInt(m[2], 10);
    if (mo >= 1 && mo <= 12) return `${String(mo).padStart(2, "0")}/${m[3]}`;
  }

  return null;
}

export default function Clients() {
  const { session, profile, isAdmin } = useAuth();
  useActionPermissions();
  const canManageCarteira = isAdmin || isManagementRole(profile?.role);
  const { members: operational } = useTeamMembers({ excludeCoordenacao: true });
  const ownerName = (id?: string | null) => operational.find((m) => m.id === id)?.name || "";
  const [filterCarteira, setFilterCarteira] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkOwner, setBulkOwner] = useState<string>("none");
  const [bulkBusy, setBulkBusy] = useState(false);
  const canEditFimContrato = canPerformAction("editar_fim_contrato", profile?.role);
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ClientForm>(emptyForm);
  const [encerramentoOpen, setEncerramentoOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [filterTributacao, setFilterTributacao] = useState<string>("all");
  const [filterUnidade, setFilterUnidade] = useState<string>("all");
  const [filterPerfil, setFilterPerfil] = useState<string>("all");
  const [filterContrato, setFilterContrato] = useState<string>("ativos");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: clients = [], isLoading } = useQuery({
    queryKey: ["clients"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("clients")
        .select("*")
        .order("razao_social");
      if (error) throw error;
      return data;
    },
  });

  // Compute pending backlog per client (clients with at least 1 expected pending cell)
  const { data: pendingByClient = {} } = useQuery({
    queryKey: ["clients-pending-cells"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("expected_pending_cells" as any, {});
      if (error) {
        console.warn("expected_pending_cells:", error);
        return {} as Record<string, number>;
      }
      const map: Record<string, number> = {};
      (data as any[] || []).forEach((r: any) => {
        map[r.client_name] = (map[r.client_name] || 0) + 1;
      });
      return map;
    },
  });

  const upsertMutation = useMutation({
    mutationFn: async (payload: ClientForm & { id?: string }) => {
      const cnpjDigits = payload.cnpj.replace(/\D/g, "");
      if (cnpjDigits.length !== 14) throw new Error("CNPJ deve ter 14 dígitos");
      if (!payload.razao_social.trim()) throw new Error("Razão Social é obrigatória");
      if (!payload.competencia_inicio.trim()) throw new Error("Competência é obrigatória");
      const compNorm = normalizeCompetencia(payload.competencia_inicio);
      if (!compNorm) throw new Error("Competência inválida. Use o formato MM/AAAA.");

      const record: any = {
        cnpj: cnpjDigits,
        razao_social: payload.razao_social.trim(),
        tributacao: payload.tributacao,
        unidade: payload.unidade,
        obrigatoriedade_ecd: payload.obrigatoriedade_ecd,
        competencia_inicio: compNorm,
        perfil: payload.perfil,
        created_by: session!.user.id,
      };
      if (canManageCarteira) record.carteira_responsavel_id = payload.carteira_responsavel_id || null;
      const closing = payload.situacao_contratual !== "ativo";
      if (closing) {
        if (!payload.motivo_distrato) throw new Error("Informe o motivo do encerramento");
        if (!payload.data_distrato) throw new Error("Informe a data do distrato/baixa");
        if (!payload.ultimo_mes) throw new Error("Informe o último mês de responsabilidade");
      }
      if (canEditFimContrato || canManageCarteira) {
        record.data_fim_contrato = closing ? lastDayOfMonth(payload.ultimo_mes) : (payload.data_fim_contrato || null);
        record.motivo_distrato = payload.motivo_distrato.trim() || null;
        record.data_distrato = payload.data_distrato || null;
        record.encerramento_prazo_entrega = payload.encerramento_prazo_entrega || null;
        record.encerramento_responsavel_id = payload.encerramento_responsavel_id || null;
        record.encerramento_observacoes = payload.encerramento_observacoes.trim() || null;
      }
      if (canManageCarteira && payload.situacao_contratual !== "encerrado") record.situacao_contratual = payload.situacao_contratual;

      if (payload.id) {
        const { error } = await supabase
          .from("clients")
          .update(record)
          .eq("id", payload.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("clients").insert(record);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      setDialogOpen(false);
      setEditingId(null);
      setForm(emptyForm);
      setEncerramentoOpen(false);
      toast.success(editingId ? "Cliente atualizado!" : "Cliente cadastrado!");
    },
    onError: (err: any) => {
      if (err.message?.includes("duplicate")) {
        toast.error("CNPJ já cadastrado.");
      } else {
        toast.error(err.message || "Erro ao salvar cliente.");
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("clients").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["clients"] });
      toast.success("Cliente removido.");
    },
    onError: () => toast.error("Erro ao remover cliente."),
  });

  const openNew = () => {
    setEditingId(null);
    setForm(emptyForm);
    setEncerramentoOpen(false);
    setDialogOpen(true);
  };

  const openEdit = (client: any) => {
    setEditingId(client.id);
    setForm({
      cnpj: formatCnpj(client.cnpj),
      razao_social: client.razao_social,
      tributacao: client.tributacao,
      unidade: client.unidade || "2m_contabilidade",
      obrigatoriedade_ecd: client.obrigatoriedade_ecd || false,
      competencia_inicio: client.competencia_inicio,
      perfil: client.perfil || "standard",
      data_fim_contrato: client.data_fim_contrato || "",
      motivo_distrato: client.motivo_distrato || "",
      carteira_responsavel_id: client.carteira_responsavel_id || "",
      situacao_contratual: client.situacao_contratual || "ativo",
      data_distrato: client.data_distrato || "",
      ultimo_mes: client.data_fim_contrato ? client.data_fim_contrato.slice(0, 7) : "",
      encerramento_prazo_entrega: client.encerramento_prazo_entrega || "",
      encerramento_responsavel_id: client.encerramento_responsavel_id || "",
      encerramento_observacoes: client.encerramento_observacoes || "",
    });
    setEncerramentoOpen(!!client.data_fim_contrato || (client.situacao_contratual || "ativo") !== "ativo");
    setDialogOpen(true);
  };

  const TRIBUTACAO_MAP: Record<string, string> = {
    "simples nacional": "simples_nacional",
    "lucro presumido": "lucro_presumido",
    "lucro real": "lucro_real",
    "isenta": "isenta_imune",
    "imune": "isenta_imune",
    "isenta/imune": "isenta_imune",
    "isenta imune": "isenta_imune",
  };

  const UNIDADE_MAP: Record<string, string> = {
    "2m contabilidade": "2m_contabilidade",
    "2m saude": "2m_saude",
    "2m saúde": "2m_saude",
  };

  const PERFIL_MAP: Record<string, string> = {
    vip: "vip",
    premium: "premium",
    standard: "standard",
    "básico": "basico",
    basico: "basico",
  };

  const downloadTemplate = () => {
    const templateData = [
      {
        "CNPJ": "00.000.000/0000-00",
        "Razão Social": "Empresa Exemplo LTDA",
        "Tributação": "Simples Nacional",
        "Unidade": "2M Contabilidade",
        "Perfil": "Standard",
        "Obrigatoriedade ECD": "Não",
        "Competência Início": "01/2025",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(templateData);
    ws["!cols"] = [
      { wch: 22 }, { wch: 35 }, { wch: 20 }, { wch: 20 }, { wch: 12 }, { wch: 20 }, { wch: 18 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Clientes");
    XLSX.writeFile(wb, "modelo_importacao_clientes.xlsx");
    toast.success("Modelo baixado com sucesso!");
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !session) return;

    try {
      const data = await file.arrayBuffer();
      const wb = XLSX.read(data, { cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows: any[] = XLSX.utils.sheet_to_json(ws, { raw: true });

      if (rows.length === 0) {
        toast.error("A planilha está vazia.");
        return;
      }

      const records = rows.map((row, idx) => {
        const cnpj = String(row["CNPJ"] || "").replace(/\D/g, "");
        if (cnpj.length !== 14) throw new Error(`Linha ${idx + 2}: CNPJ inválido "${row["CNPJ"]}"`);

        const razao = String(row["Razão Social"] || "").trim();
        if (!razao) throw new Error(`Linha ${idx + 2}: Razão Social vazia`);

        const compRaw = row["Competência Início"];
        if (compRaw === undefined || compRaw === null || compRaw === "") {
          throw new Error(`Linha ${idx + 2}: Competência Início vazia`);
        }
        const comp = normalizeCompetencia(compRaw);
        if (!comp) {
          throw new Error(`Linha ${idx + 2}: Competência Início inválida ("${compRaw}"). Use MM/AAAA, AAAA-MM ou AAAA-MM-DD.`);
        }

        const tribRaw = String(row["Tributação"] || "").toLowerCase().trim();
        const tributacao = TRIBUTACAO_MAP[tribRaw] || "simples_nacional";

        const uniRaw = String(row["Unidade"] || "").toLowerCase().trim();
        const unidade = UNIDADE_MAP[uniRaw] || "2m_contabilidade";

        const perfilRaw = String(row["Perfil"] || "").toLowerCase().trim();
        const perfil = PERFIL_MAP[perfilRaw] || "standard";

        const ecdRaw = String(row["Obrigatoriedade ECD"] || "").toLowerCase().trim();
        const ecd = ecdRaw === "sim" || ecdRaw === "s" || ecdRaw === "true" || ecdRaw === "1";

        return {
          cnpj,
          razao_social: razao,
          tributacao,
          unidade,
          perfil,
          obrigatoriedade_ecd: ecd,
          competencia_inicio: comp,
          created_by: session.user.id,
        };
      });

      const { error } = await supabase.from("clients").insert(records);
      if (error) {
        if (error.message?.includes("duplicate")) {
          toast.error("Alguns CNPJs já estão cadastrados.");
        } else {
          toast.error("Erro ao importar: " + error.message);
        }
        return;
      }

      queryClient.invalidateQueries({ queryKey: ["clients"] });
      toast.success(`${records.length} cliente(s) importado(s) com sucesso!`);
    } catch (err: any) {
      toast.error(err.message || "Erro ao processar planilha.");
    }

    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const filtered = clients.filter((c) => {
    const searchTrim = search.trim();
    const searchDigits = searchTrim.replace(/\D/g, "");
    const matchesSearch =
      !searchTrim ||
      (c.razao_social || "").toLowerCase().includes(searchTrim.toLowerCase()) ||
      (searchDigits.length > 0 && (c.cnpj || "").includes(searchDigits));
    const matchesTrib = filterTributacao === "all" || c.tributacao === filterTributacao;
    const matchesUni = filterUnidade === "all" || c.unidade === filterUnidade;
    const matchesPerfil = filterPerfil === "all" || c.perfil === filterPerfil;
    const hasPending = (pendingByClient[c.razao_social] || 0) > 0;
    const cstatus = getContractStatus((c as any).data_fim_contrato, hasPending);
    const sit = (c as any).situacao_contratual || "ativo";
    void cstatus;
    const matchesContrato =
      filterContrato === "all" ||
      (filterContrato === "ativos" && sit === "ativo") ||
      (filterContrato === "em_encerramento" && sit === "em_encerramento") ||
      (filterContrato === "encerrado" && sit === "encerrado");
    const own = (c as any).carteira_responsavel_id;
    const matchesCarteira = filterCarteira === "all" || (filterCarteira === "none" ? !own : own === filterCarteira);
    return matchesCarteira && matchesSearch && matchesTrib && matchesUni && matchesPerfil && matchesContrato;
  });

  const STATUS_LABEL: Record<string, string> = {
    ativo: "Ativo",
    encerrando: "Encerrando",
    encerrado_ok: "Encerrado",
    encerrado_pendente: "Encerrado com pendências",
  };

  const exportXlsx = () => {
    if (filtered.length === 0) {
      toast.error("Nenhum cliente para exportar");
      return;
    }
    const rows = filtered.map((c) => {
      const hasPending = (pendingByClient[c.razao_social] || 0) > 0;
      const cstatus = getContractStatus((c as any).data_fim_contrato, hasPending);
      return {
        "Razão Social": c.razao_social || "",
        "Apelido": (c as any).apelido || "",
        "CNPJ": c.cnpj || "",
        "Perfil": c.perfil || "",
        "Unidade": c.unidade || "",
        "Tributação": c.tributacao || "",
        "Obrigatoriedade ECD": (c as any).obrigatoriedade_ecd ? "Sim" : "Não",
        "Cadência de fechamento": (c as any).cadencia_fechamento || "",
        "Responsabilidade desde": c.competencia_inicio || "",
        "Responsável pela carteira": ownerName((c as any).carteira_responsavel_id),
        "Situação contratual": SITUACAO_CONTRATUAL_LABELS[(c as any).situacao_contratual || "ativo"],
        "Status do contrato": STATUS_LABEL[cstatus] || cstatus,
        "Fim do contrato": (c as any).data_fim_contrato || "",
        "Motivo do distrato": (c as any).motivo_distrato || "",
      };
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
      { wch: 40 }, { wch: 20 }, { wch: 20 }, { wch: 12 }, { wch: 20 }, { wch: 18 },
      { wch: 20 }, { wch: 22 }, { wch: 22 }, { wch: 24 }, { wch: 26 }, { wch: 16 }, { wch: 30 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Clientes");
    const today = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `clientes_${today}.xlsx`);
    toast.success(`${rows.length} cliente(s) exportado(s)`);
  };

  return (
    <AppLayout>
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Cadastro de Clientes</h1>
            <p className="text-sm text-muted-foreground">Gerencie a carteira de clientes do escritório</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={downloadTemplate} className="gap-2" size="sm">
              <Download className="w-4 h-4" /> Modelo
            </Button>
            <Button variant="outline" onClick={exportXlsx} className="gap-2" size="sm">
              <Download className="w-4 h-4" /> Exportar Excel
            </Button>
            <Button variant="outline" onClick={() => fileInputRef.current?.click()} className="gap-2" size="sm">
              <Upload className="w-4 h-4" /> Importar
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={handleImport}
            />
            <Button onClick={openNew} className="gap-2" size="sm">
              <Plus className="w-4 h-4" /> Novo Cliente
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader className="pb-3 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <CardTitle className="text-base flex items-center gap-2">
                <Building2 className="w-4 h-4" />
                Clientes ({filtered.length})
              </CardTitle>
              <div className="flex items-center gap-2 flex-wrap">
                <Select value={filterTributacao} onValueChange={setFilterTributacao}>
                  <SelectTrigger className="w-[170px] h-9"><SelectValue placeholder="Tributação" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas tributações</SelectItem>
                    {TRIBUTACAO_OPTIONS.map((t) => (
                      <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={filterUnidade} onValueChange={setFilterUnidade}>
                  <SelectTrigger className="w-[170px] h-9"><SelectValue placeholder="Unidade" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas unidades</SelectItem>
                    {UNIDADE_OPTIONS.map((u) => (
                      <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={filterPerfil} onValueChange={setFilterPerfil}>
                  <SelectTrigger className="w-[140px] h-9"><SelectValue placeholder="Perfil" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos perfis</SelectItem>
                    {PERFIL_OPTIONS.map((p) => (
                      <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={filterCarteira} onValueChange={setFilterCarteira}>
                  <SelectTrigger className="w-[190px] h-9"><SelectValue placeholder="Carteira" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todas carteiras</SelectItem>
                    <SelectItem value="none">Sem responsável</SelectItem>
                    {operational.map((m) => (<SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>))}
                  </SelectContent>
                </Select>
                <Select value={filterContrato} onValueChange={setFilterContrato}>
                  <SelectTrigger className="w-[200px] h-9"><SelectValue placeholder="Contrato" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os contratos</SelectItem>
                    <SelectItem value="ativos">Ativo</SelectItem>
                    <SelectItem value="em_encerramento">Em encerramento</SelectItem>
                    <SelectItem value="encerrado">Encerrado</SelectItem>
                  </SelectContent>
                </Select>
                <div className="relative w-64">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por nome ou CNPJ..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-9"
                  />
                </div>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {canManageCarteira && filtered.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 mb-3 px-3 py-2 rounded-md border bg-muted/30">
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <Checkbox
                    checked={filtered.every((c) => selectedIds.has(c.id))}
                    onCheckedChange={() => setSelectedIds(filtered.every((c) => selectedIds.has(c.id)) ? new Set() : new Set(filtered.map((c) => c.id)))}
                  />
                  Selecionar todos ({filtered.length})
                </label>
                <span className="text-sm text-muted-foreground">{selectedIds.size} selecionado(s) · Alterar carteira para:</span>
                <Select value={bulkOwner} onValueChange={setBulkOwner}>
                  <SelectTrigger className="w-[200px] h-9"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Sem responsável</SelectItem>
                    {operational.map((m) => (<SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>))}
                  </SelectContent>
                </Select>
                <Button size="sm" disabled={bulkBusy || selectedIds.size === 0} onClick={async () => {
                  setBulkBusy(true);
                  const ids = Array.from(selectedIds);
                  const { error } = await supabase.from("clients").update({ carteira_responsavel_id: bulkOwner === "none" ? null : bulkOwner } as any).in("id", ids);
                  setBulkBusy(false);
                  if (error) { toast.error("Erro ao alterar em lote: " + error.message); return; }
                  toast.success(`${ids.length} cliente(s) atualizado(s).`);
                  setSelectedIds(new Set());
                  queryClient.invalidateQueries({ queryKey: ["clients"] });
                }}>{bulkBusy ? "Aplicando..." : "Aplicar"}</Button>
              </div>
            )}
            {isLoading ? (
              <p className="text-sm text-muted-foreground py-8 text-center">Carregando...</p>
            ) : filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground py-8 text-center">Nenhum cliente encontrado.</p>
            ) : (
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                     <TableRow>
                      {canManageCarteira && <TableHead className="w-10" />}
                      <TableHead>Razão Social</TableHead>
                      <TableHead>CNPJ</TableHead>
                      <TableHead>Perfil</TableHead>
                      <TableHead>Unidade</TableHead>
                      <TableHead>Tributação</TableHead>
                      <TableHead>Responsabilidade desde</TableHead>
                      <TableHead>Carteira</TableHead>
                      <TableHead>Status do contrato</TableHead>
                      <TableHead className="w-24 text-right">Ações</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((c) => {
                      const hasPending = (pendingByClient[c.razao_social] || 0) > 0;
                      const cstatus = getContractStatus((c as any).data_fim_contrato, hasPending);
                      const statusStyles: Record<ContractStatus, string> = {
                        ativo: "bg-emerald-500/15 text-emerald-600",
                        encerrando: "bg-amber-500/15 text-amber-600",
                        encerrado_ok: "bg-gray-500/15 text-gray-600",
                        encerrado_pendente: "bg-red-500/15 text-red-600",
                      };
                      const sitC = (c as any).situacao_contratual || "ativo";
                      const statusLabel =
                        sitC === "em_encerramento" ? `Em encerramento · último mês ${((c as any).data_fim_contrato || "").slice(5, 7)}/${((c as any).data_fim_contrato || "").slice(0, 4)}` :
                        sitC === "encerrado" ? "Encerrado" :
                        cstatus === "ativo" ? "Ativo" :
                        cstatus === "encerrando" ? `Encerrando em ${formatDateBR((c as any).data_fim_contrato)}` :
                        cstatus === "encerrado_ok" ? `Encerrado em ${formatDateBR((c as any).data_fim_contrato)}` :
                        `Encerrado em ${formatDateBR((c as any).data_fim_contrato)} • c/ pendências`;
                      return (
                      <TableRow key={c.id} onClick={() => openEdit(c)} className="cursor-pointer">
                        {canManageCarteira && (
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            <Checkbox checked={selectedIds.has(c.id)} onCheckedChange={() => setSelectedIds((prev) => { const n = new Set(prev); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n; })} />
                          </TableCell>
                        )}
                        <TableCell className="font-medium">{c.razao_social}</TableCell>
                        <TableCell className="font-mono text-sm">{formatCnpj(c.cnpj)}</TableCell>
                        <TableCell>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${PERFIL_COLORS[c.perfil] || PERFIL_COLORS.standard}`}>
                            {PERFIL_LABELS[c.perfil] || c.perfil}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            c.unidade === "2m_saude" ? "bg-emerald-500/15 text-emerald-600" : "bg-blue-500/15 text-blue-600"
                          }`}>
                            {UNIDADE_LABELS[c.unidade] || c.unidade}
                          </span>
                        </TableCell>
                        <TableCell>
                          {TRIBUTACAO_LABELS[c.tributacao] || c.tributacao}
                          {c.obrigatoriedade_ecd && (
                            <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-500/15 text-amber-600">ECD</span>
                          )}
                        </TableCell>
                        <TableCell>{c.competencia_inicio}</TableCell>
                        <TableCell className="text-sm">{ownerName((c as any).carteira_responsavel_id) || <span className="text-muted-foreground">—</span>}</TableCell>
                        <TableCell>
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusStyles[sitC === "em_encerramento" ? "encerrando" : sitC === "encerrado" ? "encerrado_ok" : cstatus]}`}>
                            {statusLabel}
                          </span>
                        </TableCell>
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex justify-end gap-1">
                            <Button variant="ghost" size="icon" onClick={() => openEdit(c)}>
                              <Pencil className="w-4 h-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                if (confirm("Remover este cliente?")) deleteMutation.mutate(c.id);
                              }}
                            >
                              <Trash2 className="w-4 h-4 text-destructive" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Editar Cliente" : "Novo Cliente"}</DialogTitle>
            <DialogDescription>Preencha os dados do cliente</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              upsertMutation.mutate({ ...form, id: editingId ?? undefined });
            }}
          >
            <div className="space-y-2">
              <Label>CNPJ</Label>
              <Input
                placeholder="00.000.000/0000-00"
                value={form.cnpj}
                onChange={(e) => setForm({ ...form, cnpj: formatCnpj(e.target.value) })}
                maxLength={18}
              />
            </div>
            <div className="space-y-2">
              <Label>Razão Social</Label>
              <Input
                placeholder="Nome da empresa"
                value={form.razao_social}
                onChange={(e) => setForm({ ...form, razao_social: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Tributação</Label>
              <Select value={form.tributacao} onValueChange={(v) => setForm({ ...form, tributacao: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRIBUTACAO_OPTIONS.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(form.tributacao === "lucro_presumido" || form.tributacao === "lucro_real") && (
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="ecd"
                  checked={form.obrigatoriedade_ecd}
                  onChange={(e) => setForm({ ...form, obrigatoriedade_ecd: e.target.checked })}
                  className="rounded border-border"
                />
                <Label htmlFor="ecd" className="cursor-pointer">Obrigatoriedade ECD</Label>
              </div>
            )}
            <div className="space-y-2">
              <Label>Unidade</Label>
              <Select value={form.unidade} onValueChange={(v) => setForm({ ...form, unidade: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNIDADE_OPTIONS.map((u) => (
                    <SelectItem key={u.value} value={u.value}>
                      {u.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Perfil do Cliente</Label>
              <Select value={form.perfil} onValueChange={(v) => setForm({ ...form, perfil: v })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERFIL_OPTIONS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Responsável pela carteira</Label>
              <Select disabled={!canManageCarteira} value={form.carteira_responsavel_id || "none"} onValueChange={(v) => setForm({ ...form, carteira_responsavel_id: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem responsável</SelectItem>
                  {operational.map((m) => (<SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>))}
                </SelectContent>
              </Select>
              {!canManageCarteira && <p className="text-[10px] text-muted-foreground">Somente a coordenação pode alterar a carteira.</p>}
            </div>
            <div className="space-y-2">
              <Label>Responsabilidade a partir de</Label>
              <Input
                placeholder="MM/AAAA"
                value={form.competencia_inicio}
                onChange={(e) => {
                  let v = e.target.value.replace(/\D/g, "").slice(0, 6);
                  if (v.length > 2) v = v.slice(0, 2) + "/" + v.slice(2);
                  setForm({ ...form, competencia_inicio: v });
                }}
                maxLength={7}
              />
            </div>

            {(canEditFimContrato || canManageCarteira) && (
              <div className="pt-2 border-t space-y-3">
                <div className="space-y-2">
                  <Label>Situação contratual</Label>
                  <Select
                    value={form.situacao_contratual}
                    disabled={!canManageCarteira || form.situacao_contratual === "encerrado"}
                    onValueChange={(v) => setForm({ ...form, situacao_contratual: v, motivo_distrato: v !== "ativo" && !(CLOSURE_MOTIVOS as readonly string[]).includes(form.motivo_distrato) ? "" : form.motivo_distrato })}
                  >
                    <SelectTrigger aria-label="Situação contratual"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ativo">Ativo</SelectItem>
                      <SelectItem value="em_encerramento">Em encerramento</SelectItem>
                      {form.situacao_contratual === "encerrado" && <SelectItem value="encerrado">Encerrado</SelectItem>}
                    </SelectContent>
                  </Select>
                  {form.situacao_contratual === "encerrado" && (
                    <p className="text-xs text-muted-foreground">Encerrado pela página Encerramentos. Para reabrir, use "Reabrir encerramento" lá.</p>
                  )}
                  {!canManageCarteira && <p className="text-xs text-muted-foreground">Somente Coordenação ou Administrador alteram a situação.</p>}
                </div>
                {form.situacao_contratual !== "ativo" ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <Label>Motivo *</Label>
                        <Select value={form.motivo_distrato} onValueChange={(v) => setForm({ ...form, motivo_distrato: v })}>
                          <SelectTrigger aria-label="Motivo do encerramento"><SelectValue placeholder="Selecione" /></SelectTrigger>
                          <SelectContent>{CLOSURE_MOTIVOS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="cl-distrato">Data do distrato/baixa *</Label>
                        <Input id="cl-distrato" type="date" value={form.data_distrato} onChange={(e) => setForm({ ...form, data_distrato: e.target.value })} />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="cl-ultimo">Último mês de responsabilidade *</Label>
                        <MonthPicker id="cl-ultimo" label="Último mês de responsabilidade" value={form.ultimo_mes} onChange={(v) => setForm({ ...form, ultimo_mes: v })} />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="cl-prazo">Prazo final de entrega</Label>
                        <Input id="cl-prazo" type="date" value={form.encerramento_prazo_entrega} onChange={(e) => setForm({ ...form, encerramento_prazo_entrega: e.target.value })} />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label>Responsável pelo encerramento</Label>
                      <Select value={form.encerramento_responsavel_id || "none"} onValueChange={(v) => setForm({ ...form, encerramento_responsavel_id: v === "none" ? "" : v })}>
                        <SelectTrigger aria-label="Responsável pelo encerramento"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Sem responsável</SelectItem>
                          {operational.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="cl-obs">Observações</Label>
                      <Textarea id="cl-obs" rows={2} value={form.encerramento_observacoes} onChange={(e) => setForm({ ...form, encerramento_observacoes: e.target.value })} />
                    </div>
                    <p className="text-xs text-muted-foreground">Os meses após o último mês de responsabilidade ficam bloqueados no Fechamento. A empresa passa a aparecer só na página Encerramentos.</p>
                  </div>
                ) : canEditFimContrato ? (
              <div className="pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setEncerramentoOpen((o) => !o)}
                  className="flex items-center gap-1.5 text-sm font-medium text-foreground hover:text-primary"
                >
                  {encerramentoOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  {form.data_fim_contrato ? "Encerramento de contrato" : "+ Registrar encerramento de contrato"}
                </button>
                {encerramentoOpen && (
                  <div className="space-y-3 mt-3">
                    <div className="space-y-2">
                      <Label>Data fim de contrato</Label>
                      <Input
                        type="date"
                        value={form.data_fim_contrato}
                        min={(() => {
                          const c = normalizeCompetencia(form.competencia_inicio);
                          if (!c) return undefined;
                          const [mm, yyyy] = c.split("/");
                          return `${yyyy}-${mm}-01`;
                        })()}
                        onChange={(e) => setForm({ ...form, data_fim_contrato: e.target.value })}
                      />
                      {form.data_fim_contrato && (
                        <div className="flex items-start gap-2 p-2.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            Após salvar, este cliente será considerado encerrado a partir de{" "}
                            <strong>{formatDateBR(form.data_fim_contrato)}</strong>. Competências posteriores não serão contadas no backlog, mas o histórico fica preservado.
                          </span>
                        </div>
                      )}
                      {form.data_fim_contrato && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => setForm({ ...form, data_fim_contrato: "", motivo_distrato: "" })}
                        >
                          Limpar (cliente voltou)
                        </Button>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label>Motivo do distrato (opcional)</Label>
                      <Textarea
                        placeholder="Ex.: cliente mudou para escritório próprio, inadimplência, encerramento de atividade..."
                        value={form.motivo_distrato}
                        rows={2}
                        onChange={(e) => setForm({ ...form, motivo_distrato: e.target.value })}
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : null}
              </div>
            )}

            {editingId && (
              <div className="pt-2 border-t">
                <ClientContactsManager clientId={editingId} />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={upsertMutation.isPending}>
                {upsertMutation.isPending ? "Salvando..." : "Salvar"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
