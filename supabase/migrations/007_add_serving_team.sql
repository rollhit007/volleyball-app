ALTER TABLE games ADD COLUMN serving_team TEXT CHECK (serving_team IN ('OUR', 'OPPONENT'));
UPDATE games SET serving_team = 'OUR' WHERE serving_team IS NULL;
