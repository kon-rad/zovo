-- Up Migration
ALTER TABLE card_runs ADD COLUMN delivery jsonb;

-- board_card_finish closes the run before updating the card. Other paths
-- (manual moves, regular finish, replay after redo) cannot substitute prose.
CREATE FUNCTION board_require_delivery() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.contract ? 'evidence' AND OLD.status <> 'done' AND OLD.status <> NEW.status
     AND (NEW.status = 'done' OR (NEW.status = 'archived' AND EXISTS (
       SELECT FROM card_deps WHERE depends_on = NEW.id
     )))
     AND (OLD.status <> 'running' OR NOT coalesce((
       SELECT outcome = 'done' AND delivery->>'status' = 'verified'
         AND delivery->>'run' = id::text AND delivery->>'card' = NEW.id
         AND lease_until > clock_timestamp()
       FROM card_runs WHERE card_id = NEW.id ORDER BY id DESC LIMIT 1
     ), false)) THEN
    RAISE EXCEPTION 'verified paired delivery required';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER board_require_delivery BEFORE UPDATE OF status ON cards
  FOR EACH ROW EXECUTE FUNCTION board_require_delivery();
