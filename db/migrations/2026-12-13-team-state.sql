-- Dedicated trusted local owner only. Independent of application memberships.
BEGIN;
CREATE SCHEMA team_private;
REVOKE ALL ON SCHEMA team_private FROM PUBLIC;
CREATE TABLE team_private.state (
    merchant_id text PRIMARY KEY CHECK (merchant_id COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    revision bigint NOT NULL DEFAULT 0 CHECK (revision >= 0),
    payload jsonb NOT NULL CHECK (
        (jsonb_typeof(payload->'members') = 'array'
         AND jsonb_array_length(payload->'members') > 0
         AND jsonb_typeof(payload->'pending') = 'array'
         AND jsonb_typeof(payload->'events') = 'array'
         AND jsonb_array_length(payload->'events') = revision) IS TRUE
    )
);
REVOKE ALL ON team_private.state FROM PUBLIC;
ALTER TABLE team_private.state ENABLE ROW LEVEL SECURITY;
COMMIT;
