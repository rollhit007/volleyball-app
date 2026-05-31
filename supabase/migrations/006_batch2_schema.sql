-- Add default_lineup to teams
alter table public.teams
  add column default_lineup jsonb; 

-- Note: action_type in game_events is a text field with no check constraint in original (just application level types), 
-- so "TIMEOUT" is already allowed by the database schema.
