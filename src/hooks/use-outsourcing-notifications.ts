import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export type OutsourcingNotification = {
  id: string;
  client_name: string;
  titulo: string;
  texto: string;
  read_at: string | null;
  created_at: string;
};

const KEY = "outsourcing-notifications";

/** Avisos da Terceirização do usuário atual (não lidos), criados por triggers no banco. */
export function useOutsourcingNotifications() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data = [] } = useQuery({
    queryKey: [KEY, user?.id],
    enabled: !!user?.id,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("outsourcing_notifications")
        .select("id, client_name, titulo, texto, read_at, created_at")
        .is("read_at", null)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data || []) as OutsourcingNotification[];
    },
  });

  const markRead = async (ids: string[]) => {
    if (!ids.length) return;
    await supabase.from("outsourcing_notifications").update({ read_at: new Date().toISOString() }).in("id", ids);
    qc.invalidateQueries({ queryKey: [KEY] });
  };

  return { notifications: data, markRead };
}
