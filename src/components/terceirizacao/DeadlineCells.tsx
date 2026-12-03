import { TableCell } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { isOverdue } from "@/lib/outsourcing";

const fmtD = (v?: string | null) => (v ? new Date(v + "T12:00:00").toLocaleDateString("pt-BR") : "—");

export function DeadlineCells({ link }: { link: any }) {
  const later = link.prazo_parceiro && link.prazo_sugerido_2m && link.prazo_parceiro > link.prazo_sugerido_2m;
  const open = !["concluida", "encerrada"].includes(link.situacao);
  return (
    <>
      <TableCell className={cn("text-sm whitespace-nowrap", open && isOverdue(link.prazo_sugerido_2m) && "text-destructive font-medium")}>{fmtD(link.prazo_sugerido_2m)}</TableCell>
      <TableCell className="text-sm whitespace-nowrap">
        <span className={cn(open && isOverdue(link.prazo_parceiro) && "text-destructive font-medium")}>{fmtD(link.prazo_parceiro)}</span>
        {later && <Badge variant="outline" className="ml-1 border-warning text-warning">Prazo após o sugerido</Badge>}
      </TableCell>
    </>
  );
}

