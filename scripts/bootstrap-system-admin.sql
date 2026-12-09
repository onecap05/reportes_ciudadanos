\if :apply
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.system_administrators IN SHARE ROW EXCLUSIVE MODE;
\set user_lock 'FOR UPDATE'
\else
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
\set user_lock ''
\endif
SET LOCAL statement_timeout = '10s';

WITH target AS MATERIALIZED (
    SELECT "Id", "IsActive", "EmailVerified" FROM public.users
    WHERE "NormalizedEmail" = convert_from(decode($1, 'hex'), 'UTF8')
    :user_lock
)
SELECT coalesce(target."Id"::text, '') AS target_id, CASE
    WHEN target."Id" IS NULL THEN 'not_found'
    WHEN NOT target."IsActive" THEN 'inactive'
    WHEN NOT target."EmailVerified" THEN 'unverified'
    WHEN $2::boolean AND target."Id" <> $3::uuid THEN 'account_changed'
    WHEN EXISTS (SELECT 1 FROM system_administrators WHERE "UserId" = target."Id") THEN 'duplicate'
    WHEN EXISTS (SELECT 1 FROM system_administrators) THEN 'administrator_exists'
    ELSE 'ready' END AS status
FROM (VALUES (1)) AS singleton(n) LEFT JOIN target ON true
\bind :email_hex :apply :expected_id
\gset

SELECT :'status' = 'ready' AND :'apply'::boolean AS insert_allowed
\gset
\if :insert_allowed
INSERT INTO system_administrators ("UserId", "GrantedAt") VALUES ($1::uuid, now())
\bind :target_id
\g
INSERT INTO administrative_audit ("Id", "ResourceId", "Action", "Result", "CorrelationId", "OccurredAt")
VALUES (gen_random_uuid(), $1::uuid, 'system-admin.bootstrap', 'ok', gen_random_uuid()::text, now())
\bind :target_id
\g
COMMIT;
\set status applied
\else
ROLLBACK;
\endif
SELECT json_build_object('status', :'status', 'accountId', nullif(:'target_id', ''));
