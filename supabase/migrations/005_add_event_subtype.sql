-- Add sub_type to game_events for ACE, SERVICE_ERROR, etc.
alter table public.game_events
  add column sub_type text;
