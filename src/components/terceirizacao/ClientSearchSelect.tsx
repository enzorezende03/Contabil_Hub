import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type ClientOption = { id: string; razao_social: string; cnpj: string; apelido?: string | null };

const norm = (s: string) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Matches any part of razão social, apelido or CNPJ (with or without punctuation); lists every match. */
export function filterClients(clients: ClientOption[], term: string) {
  const t = norm(term.trim());
  if (!t) return [];
  const digits = term.replace(/\D/g, "");
  return clients.filter((c) =>
    norm(c.razao_social).includes(t) || norm(c.apelido || "").includes(t) ||
    (digits.length >= 2 && (c.cnpj || "").replace(/\D/g, "").includes(digits)));
}

export function ClientSearchSelect({ clients, value, onChange }: { clients: ClientOption[]; value: string | null; onChange: (id: string | null) => void }) {
  const [term, setTerm] = useState("");
  const selected = clients.find((c) => c.id === value);
  const matches = useMemo(() => filterClients(clients, term), [clients, term]);
  return (
    <div className="space-y-1">
      {selected ? (
        <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span><span className="font-medium">{selected.razao_social}</span> <span className="text-muted-foreground">· {selected.cnpj}</span></span>
          <button type="button" className="text-xs text-primary underline" onClick={() => onChange(null)}>Trocar</button>
        </div>
      ) : (
        <>
          <Input placeholder="Buscar por parte da razão social ou do CNPJ" value={term} onChange={(e) => setTerm(e.target.value)} />
          {term.trim() && (
            <div className="max-h-56 overflow-y-auto rounded-md border" role="listbox" aria-label="Empresas encontradas">
              {matches.length === 0 && <p className="p-2 text-sm text-muted-foreground">Nenhuma empresa encontrada.</p>}
              {matches.map((c) => (
                <button key={c.id} type="button" role="option" aria-selected={false}
                  className={cn("block w-full px-3 py-1.5 text-left text-sm hover:bg-muted")}
                  onClick={() => { onChange(c.id); setTerm(""); }}>
                  {c.razao_social} <span className="text-muted-foreground">· {c.cnpj}</span>
                </button>
              ))}
            </div>
          )}
          {term.trim() && matches.length > 0 && <p className="text-xs text-muted-foreground">{matches.length} empresa(s) encontrada(s)</p>}
        </>
      )}
    </div>
  );
}
