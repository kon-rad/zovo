-- Up Migration
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sb_book_worker') THEN
    CREATE ROLE sb_book_worker NOLOGIN NOBYPASSRLS;
  END IF;
END $$;

CREATE TABLE book_imports (
  scope uuid NOT NULL,
  revision uuid NOT NULL,
  fingerprint bytea NOT NULL,
  original bytea,
  generation bytea,
  acquired timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','active','failed','withdrawn')),
  PRIMARY KEY(scope,revision),
  UNIQUE(scope,fingerprint),
  CHECK ((state='active') = (generation IS NOT NULL)),
  CHECK ((state='withdrawn') = (original IS NULL))
);
ALTER TABLE book_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE book_imports FORCE ROW LEVEL SECURITY;
CREATE POLICY book_scope ON book_imports TO sb_book_worker
  USING (scope = nullif(current_setting('library.scope',true),'')::uuid);
GRANT SELECT, INSERT, UPDATE(state,attempts,generation,original) ON book_imports TO sb_book_worker;

CREATE FUNCTION book_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.state='withdrawn' OR (NEW.state <> 'withdrawn' AND
     (OLD.state='active' OR OLD.original IS DISTINCT FROM NEW.original)) THEN
    RAISE EXCEPTION 'immutable book revision';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER book_guard BEFORE UPDATE ON book_imports
  FOR EACH ROW EXECUTE FUNCTION book_guard();
