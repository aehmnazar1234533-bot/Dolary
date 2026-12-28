-- Make campaign placement limits real plan data instead of hard-coded business logic.
ALTER TABLE plans ADD COLUMN placement_limit INTEGER NOT NULL DEFAULT 1 CHECK (placement_limit BETWEEN 1 AND 50);

UPDATE plans SET placement_limit = CASE slug
  WHEN 'starter' THEN 1
  WHEN 'featured' THEN 3
  WHEN 'premium' THEN 6
  ELSE 1
END;
