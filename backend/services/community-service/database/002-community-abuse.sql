BEGIN;
CREATE TABLE IF NOT EXISTS community_confirmation_attempts (
    user_id uuid NOT NULL,
    municipality_id uuid NOT NULL,
    incident_id uuid NOT NULL,
    bucket timestamptz NOT NULL,
    accepted integer NOT NULL DEFAULT 0 CHECK (accepted >= 0),
    duplicate integer NOT NULL DEFAULT 0 CHECK (duplicate >= 0),
    own_incident integer NOT NULL DEFAULT 0 CHECK (own_incident >= 0),
    closed integer NOT NULL DEFAULT 0 CHECK (closed >= 0),
    limited integer NOT NULL DEFAULT 0 CHECK (limited >= 0),
    PRIMARY KEY (user_id, bucket, incident_id)
);
CREATE INDEX IF NOT EXISTS ix_community_attempt_scope ON community_confirmation_attempts(municipality_id,bucket);
CREATE INDEX IF NOT EXISTS ix_community_attempt_retention ON community_confirmation_attempts(bucket);
COMMIT;
