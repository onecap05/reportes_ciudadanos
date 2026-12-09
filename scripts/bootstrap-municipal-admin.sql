\if :apply
BEGIN;
SET LOCAL lock_timeout = '5s';
-- Serialize with Identity's grant/revoke operations and other bootstrap attempts.
LOCK TABLE public.municipal_role_assignments IN SHARE ROW EXCLUSIVE MODE;
\set user_lock 'FOR UPDATE'
\else
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
\set user_lock ''
\endif
SET LOCAL statement_timeout = '10s';

WITH target AS MATERIALIZED (
    SELECT "Id", "IsActive", "EmailVerified"
    FROM public.users
    WHERE "NormalizedEmail" = convert_from(decode($1, 'hex'), 'UTF8')
    :user_lock
), scope AS (
    SELECT "UserId", "Role"
    FROM public.municipal_role_assignments
    WHERE "MunicipalityId" = $2::uuid
)
SELECT
    coalesce(target."Id"::text, '') AS target_id,
    (SELECT count(*) FROM scope WHERE "Role" = 'municipal') AS administrators,
    (SELECT count(*) FROM scope WHERE "Role" = 'worker') AS workers,
    CASE
        WHEN target."Id" IS NULL THEN 'not_found'
        WHEN NOT target."IsActive" THEN 'inactive'
        WHEN NOT target."EmailVerified" THEN 'unverified'
        WHEN to_regclass('public.system_administrators') IS NOT NULL THEN 'central_administration'
        WHEN $3::boolean AND target."Id" <> $4::uuid THEN 'account_changed'
        WHEN EXISTS (SELECT 1 FROM scope WHERE "Role" = 'municipal' AND "UserId" = target."Id") THEN 'duplicate'
        WHEN EXISTS (SELECT 1 FROM scope WHERE "Role" = 'municipal') THEN 'administrator_exists'
        ELSE 'ready'
    END AS status
FROM (VALUES (1)) AS singleton(n)
LEFT JOIN target ON true
\bind :email_hex :municipality :apply :expected_id
\gset

SELECT :'status' = 'ready' AND :'apply'::boolean AS insert_allowed
\gset

\set assigned_at ''
\if :insert_allowed
INSERT INTO public.municipal_role_assignments ("UserId", "MunicipalityId", "Role", "AssignedAt", "AssignedBy")
VALUES ($1::uuid, $2::uuid, 'municipal', now(), NULL)
RETURNING "AssignedAt" AT TIME ZONE 'UTC' AS assigned_at
\bind :target_id :municipality
\gset
COMMIT;
\set status applied
\else
ROLLBACK;
\endif

SELECT json_build_object(
    'status', :'status', 'accountId', nullif(:'target_id', ''),
    'assignedAt', nullif(:'assigned_at', ''),
    'administrators', :'administrators'::integer, 'workers', :'workers'::integer);
