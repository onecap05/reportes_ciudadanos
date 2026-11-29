BEGIN;
CREATE TABLE IF NOT EXISTS notification_inbox (
 event_id uuid PRIMARY KEY, processed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS notification_preferences (
 user_id uuid PRIMARY KEY, status_updates boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS notifications (
 id uuid PRIMARY KEY, user_id uuid NOT NULL, incident_id uuid NOT NULL,
 municipality_id uuid NOT NULL, kind text NOT NULL,
 title text NOT NULL, message text NOT NULL, created_at timestamptz NOT NULL,
 read_at timestamptz NULL
);
CREATE INDEX IF NOT EXISTS ix_notifications_user_date ON notifications(user_id,created_at DESC,id);
COMMIT;
