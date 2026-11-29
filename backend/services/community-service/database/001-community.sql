BEGIN;
CREATE TABLE IF NOT EXISTS community_incidents (
 incident_id uuid PRIMARY KEY, municipality_id uuid NOT NULL,
 source_revision bigint NOT NULL CHECK (source_revision > 0),
 is_open boolean NOT NULL, author_ids uuid[] NOT NULL CHECK (cardinality(author_ids)>0),
 priority_revision bigint NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_community_municipality ON community_incidents(municipality_id);
CREATE TABLE IF NOT EXISTS community_confirmations (
 incident_id uuid NOT NULL REFERENCES community_incidents(incident_id),
 user_id uuid NOT NULL, confirmed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(incident_id,user_id)
);
CREATE TABLE IF NOT EXISTS community_inbox (
 event_id uuid PRIMARY KEY, processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS community_outbox (
 event_id uuid PRIMARY KEY, payload text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS ix_community_outbox_pending ON community_outbox(created_at) WHERE published_at IS NULL;
COMMIT;
