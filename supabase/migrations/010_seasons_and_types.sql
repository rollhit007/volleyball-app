-- Migration 010: Seasons, Player Pool, and Game Types

-- 1. Seasons Table
CREATE TABLE IF NOT EXISTS public.seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  is_active boolean DEFAULT true,
  start_date date,
  end_date date,
  created_at timestamptz DEFAULT now()
);

-- 2. Add season_id to teams
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS season_id uuid REFERENCES public.seasons(id) ON DELETE SET NULL;

-- 3. Player Pool Table
CREATE TABLE IF NOT EXISTS public.player_pool (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  jersey_number text DEFAULT '',
  position text,
  created_at timestamptz DEFAULT now()
);

-- 4. Add game_type to games
-- Types: 'SEASON_MATCH', 'FRIENDLY', 'TRAINING'
ALTER TABLE public.games ADD COLUMN IF NOT EXISTS game_type text DEFAULT 'SEASON_MATCH';

-- 5. Create a default season for existing data
DO $$
DECLARE
  default_season_id uuid;
BEGIN
  -- Only create default if no seasons exist
  IF NOT EXISTS (SELECT 1 FROM public.seasons) THEN
    INSERT INTO public.seasons (name, is_active) VALUES ('Season 1', true) RETURNING id INTO default_season_id;
    UPDATE public.teams SET season_id = default_season_id WHERE season_id IS NULL;
  END IF;
END $$;
