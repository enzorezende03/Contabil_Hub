
## Terceirização (parceiros externos)
- Management roles are `coordenacao`, `diretoria`, `lider` (`src/lib/roles.ts`, DB `is_coordenacao`); `coordenacao`/`diretoria` never get tasks or carteiras (`excludeCoordenacao`), `lider` does — why: leadership without own workload.
- Partner users are identified by `public.is_partner()` (user_roles 'parceiro' or a `partner_users` row); internal helpers (`is_active_staff`, `is_team_member`, `is_coordenacao`, `has_action_permission`) return false for partners — why: partners must never inherit internal staff access.
- Partner scoping uses RESTRICTIVE policies ("Partner scope"/"Partner blocked") plus separate permissive "Partner ..." policies; every new table must get one of them — why: keeps internal rules untouched while capping partners.
- Partners read companies only through `partner_clients()`, never `clients` directly — why: hides contract/financial columns.
- `demand_status_entries` and `closing_attachments` carry `client_id`, auto-filled from razão social by trigger; policies filter by `client_id` — why: names are not unique/stable.
- Outsourcing access labels and the revoke reminder come from `src/lib/outsourcing.ts`; `*_por`/`*_em` access stamps are set by the `stamp_outsourcing_access` trigger, never by the client — why: one naming source and trustworthy audit of who marked.
- Every change to Nibo/e-CAC/SCI/acessos_revogados on `client_outsourcing` is logged to `client_outsourcing_events` by the `log_outsourcing_access_events` trigger; revoking requires situação 'concluida' (enforced in `stamp_outsourcing_access`) — why: auditable history and no premature revocation.
- `fill_client_id_from_name`: when a razão social matches several clients, link to the single matriz (CNPJ branch 0001) and log to `client_link_warnings`; no single matriz → leave unlinked and log — why: never guess silently between duplicate names.
- Partner sessions: `AuthContext.isPartner` (user_roles 'parceiro') drives a separate menu and `PARTNER_PAGES` route allowlist; shared pages load companies via `fetchPartnerClientRows()` (partner_clients + vínculo period as competência início/fim) when `getIsPartner()` — why: reuse internal screens without partners reading `clients`.
- Outsourcing note attachments live in private bucket `terceirizacao-anexos` under `<outsourcing_id>/...`, opened by 10-min signed URLs; paths are stored in `client_outsourcing_events.anexos` — why: per-vínculo scoping in `partner_can_access_storage`.
- Link-warning fixes go through RPC `resolve_client_link_warning` (coord/admin only) — why: updates the record and the warning atomically.
- Partner review submissions get their reviewer from trigger `set_partner_submission_reviewer` (previous reviewer of that empresa/competência, else the vínculo's `responsavel_2m`); the partner UI shows no reviewer picker — why: partners must not choose reviewers and coordination reassignments stay valid.
- On Pendências, `isPartner` shows only view/answer/comment/attach (`PartnerItemActions`, card `partnerMode`); create, redistribute, cobrar, resolver, cancel/excluir stay hidden — why: partners only respond.

- Partner situação moves come from `partnerSituacaoOptions` (`src/lib/outsourcing.ts`) and must match trigger `guard_client_outsourcing_partner_update`: from start states into the working states, never back, never to concluída/encerrada — why: a freshly released repasse must not be locked for the partner.

## Encerramentos (distrato/baixa)
- `clients.situacao_contratual` (ativo/em_encerramento/encerrado) drives visibility: Fechamento shows only `ativo` (or one client via `?encerramento=<razão>`), Minhas empresas/Planejamento/new-task pickers hide `encerrado` — why: closing clients keep their records but leave operational screens.
- "Último mês de responsabilidade" is stored in the existing `data_fim_contrato` (last day of month) and the motivo in `motivo_distrato`; no duplicate fields — why: existing month blocking keeps working.
- Situação changes only by coord/admin (trigger `guard_client_situacao`), concluding requires `closure_checklist_complete`, reopening only via RPC `reopen_client_closure` with justificativa; changes are logged to `client_closure_events` — why: auditable, server-enforced rules.
- Closure checklist keys/labels live in `src/lib/closure.ts` and must match `closure_checklist_complete` — why: one list for UI and DB.

## Avisos da Terceirização
- Outsourcing notifications are rows in `outsourcing_notifications`, created only by triggers (`notify_outsourcing_link_change`, `notify_outsourcing_note`) through `notify_outsourcing()`; the side is chosen by `is_partner(actor)` (partner acts → management roles, 2M acts → that partner's users). The bell reads them via `useOutsourcingNotifications` — why: recipients are decided server-side, never by the client.
