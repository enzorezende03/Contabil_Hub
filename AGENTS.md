
## Terceirização (parceiros externos)
- Partner users are identified by `public.is_partner()` (user_roles 'parceiro' or a `partner_users` row); internal helpers (`is_active_staff`, `is_team_member`, `is_coordenacao`, `has_action_permission`) return false for partners — why: partners must never inherit internal staff access.
- Partner scoping uses RESTRICTIVE policies ("Partner scope"/"Partner blocked") plus separate permissive "Partner ..." policies; every new table must get one of them — why: keeps internal rules untouched while capping partners.
- Partners read companies only through `partner_clients()`, never `clients` directly — why: hides contract/financial columns.
- `demand_status_entries` and `closing_attachments` carry `client_id`, auto-filled from razão social by trigger; policies filter by `client_id` — why: names are not unique/stable.
- Outsourcing access labels and the revoke reminder come from `src/lib/outsourcing.ts`; `*_por`/`*_em` access stamps are set by the `stamp_outsourcing_access` trigger, never by the client — why: one naming source and trustworthy audit of who marked.
- Every change to Nibo/e-CAC/acessos_revogados on `client_outsourcing` is logged to `client_outsourcing_events` by the `log_outsourcing_access_events` trigger; revoking requires situação 'concluida' (enforced in `stamp_outsourcing_access`) — why: auditable history and no premature revocation.
- `fill_client_id_from_name`: when a razão social matches several clients, link to the single matriz (CNPJ branch 0001) and log to `client_link_warnings`; no single matriz → leave unlinked and log — why: never guess silently between duplicate names.
- Partner sessions: `AuthContext.isPartner` (user_roles 'parceiro') drives a separate menu and `PARTNER_PAGES` route allowlist; shared pages load companies via `fetchPartnerClientRows()` (partner_clients + vínculo period as competência início/fim) when `getIsPartner()` — why: reuse internal screens without partners reading `clients`.
- Outsourcing note attachments live in private bucket `terceirizacao-anexos` under `<outsourcing_id>/...`, opened by 10-min signed URLs; paths are stored in `client_outsourcing_events.anexos` — why: per-vínculo scoping in `partner_can_access_storage`.
- Link-warning fixes go through RPC `resolve_client_link_warning` (coord/admin only) — why: updates the record and the warning atomically.
