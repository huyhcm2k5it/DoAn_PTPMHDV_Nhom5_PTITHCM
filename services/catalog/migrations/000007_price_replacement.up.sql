-- Published price snapshots remain unchanged. Withdrawal is a separate,
-- one-time lifecycle decision, linked to its successor and administrator.
ALTER TABLE price_versions
  ADD COLUMN withdrawn_at timestamptz,
  ADD COLUMN replaced_by uuid REFERENCES price_versions(id) DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN withdrawn_by uuid,
  ADD COLUMN withdrawal_recorded_at timestamptz,
  ADD CONSTRAINT price_withdrawal_complete CHECK (
    (withdrawn_at IS NULL AND replaced_by IS NULL AND withdrawn_by IS NULL AND withdrawal_recorded_at IS NULL)
    OR (withdrawn_at IS NOT NULL AND replaced_by IS NOT NULL AND withdrawn_by IS NOT NULL AND withdrawal_recorded_at IS NOT NULL
        AND withdrawn_at>effective_from AND (effective_to IS NULL OR withdrawn_at<effective_to) AND replaced_by<>id));
DO $$ DECLARE constraint_name text; BEGIN
  FOR constraint_name IN SELECT conname FROM pg_constraint
    WHERE conrelid='price_versions'::regclass AND contype='x'
  LOOP EXECUTE format('ALTER TABLE price_versions DROP CONSTRAINT %I',constraint_name); END LOOP;
END $$;
ALTER TABLE price_versions ADD CONSTRAINT price_effective_period_exclusion
  EXCLUDE USING gist(item_type WITH =,item_id WITH =,
    tstzrange(effective_from,COALESCE(withdrawn_at,effective_to),'[)') WITH &&);

CREATE FUNCTION guard_published_price() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(NEW)-ARRAY['withdrawn_at','replaced_by','withdrawn_by','withdrawal_recorded_at'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['withdrawn_at','replaced_by','withdrawn_by','withdrawal_recorded_at'])
     OR OLD.withdrawn_at IS NOT NULL THEN
    RAISE EXCEPTION 'Published price snapshot and recorded withdrawal are immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER published_price_immutable BEFORE UPDATE ON price_versions
  FOR EACH ROW EXECUTE FUNCTION guard_published_price();
