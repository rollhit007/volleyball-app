-- Migration 012: Replace Teams with Seasons and Unified Player Pool

-- 1. Add season_id to games
ALTER TABLE public.games ADD COLUMN IF NOT EXISTS season_id uuid REFERENCES public.seasons(id) ON DELETE CASCADE;

-- 2. Backfill games.season_id based on games.team_id -> teams.season_id
UPDATE public.games g
SET season_id = t.season_id
FROM public.teams t
WHERE g.team_id = t.id;

-- Assign any remaining games to a default season if null
DO $$
DECLARE
  default_season_id uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.games WHERE season_id IS NULL) THEN
    SELECT id INTO default_season_id FROM public.seasons LIMIT 1;
    IF default_season_id IS NULL THEN
      INSERT INTO public.seasons (name, is_active) VALUES ('Season 1', true) RETURNING id INTO default_season_id;
    END IF;
    UPDATE public.games SET season_id = default_season_id WHERE season_id IS NULL;
  END IF;
END $$;

ALTER TABLE public.games ALTER COLUMN season_id SET NOT NULL;

-- 3. Consolidate players into player_pool based on exact name match
INSERT INTO public.player_pool (name, jersey_number, position)
SELECT DISTINCT ON (trim(name)) 
  trim(name), 
  coalesce(nullif(jersey_number, ''), '0'), 
  position
FROM public.players p
WHERE NOT EXISTS (
  SELECT 1 FROM public.player_pool pp WHERE trim(pp.name) = trim(p.name)
);

-- 4. Drop old foreign keys
ALTER TABLE public.game_players DROP CONSTRAINT IF EXISTS game_players_player_id_fkey;
ALTER TABLE public.game_events DROP CONSTRAINT IF EXISTS game_events_player_id_fkey;

-- 5. Update game_players and game_events to use player_pool.id
UPDATE public.game_players gp
SET player_id = pp.id
FROM public.players p
JOIN public.player_pool pp ON trim(pp.name) = trim(p.name)
WHERE gp.player_id = p.id;

UPDATE public.game_events ge
SET player_id = pp.id
FROM public.players p
JOIN public.player_pool pp ON trim(pp.name) = trim(p.name)
WHERE ge.player_id = p.id;

-- 6. Add new foreign keys referencing player_pool
ALTER TABLE public.game_players ADD CONSTRAINT game_players_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.player_pool(id) ON DELETE CASCADE;
ALTER TABLE public.game_events ADD CONSTRAINT game_events_player_id_fkey FOREIGN KEY (player_id) REFERENCES public.player_pool(id) ON DELETE SET NULL;

-- 7. Remove team dependency from games
ALTER TABLE public.games DROP CONSTRAINT IF EXISTS games_team_id_fkey;
DROP INDEX IF EXISTS public.idx_games_team;
ALTER TABLE public.games DROP COLUMN IF EXISTS team_id;

-- 8. Create index on games(season_id)
CREATE INDEX IF NOT EXISTS idx_games_season ON public.games(season_id);

-- 9. Drop the old tables safely
DROP TABLE IF EXISTS public.players CASCADE;
DROP TABLE IF EXISTS public.teams CASCADE;
