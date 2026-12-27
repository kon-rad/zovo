-- Up Migration
CREATE TABLE board_plans (
  parent text PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
  plan_key text UNIQUE NOT NULL,
  authority jsonb NOT NULL,
  proof_hash text NOT NULL,
  proposal jsonb
);
REVOKE ALL ON board_plans FROM PUBLIC, sb_org;

-- Down Migration
DROP TABLE board_plans;
