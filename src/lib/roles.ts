// Cargos de gestão (editam qualquer card, carteiras, notas) e cargos sem tarefas/empresas.
export const MANAGEMENT_ROLES = ["coordenacao", "diretoria", "lider"];
/** Cargos que não recebem tarefas nem são responsáveis por carteira. */
export const NO_TASK_ROLES = ["coordenacao", "diretoria"];
export const isManagementRole = (role?: string | null) => !!role && MANAGEMENT_ROLES.includes(role);
export const isNoTaskRole = (role?: string | null) => !!role && NO_TASK_ROLES.includes(role);
