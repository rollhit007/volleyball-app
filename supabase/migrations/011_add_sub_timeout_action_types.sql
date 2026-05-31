-- Add SUBSTITUTION and TIMEOUT to game_events action_type constraint
-- This is needed for substitution and timeout history tracking

ALTER TABLE public.game_events
  DROP CONSTRAINT IF EXISTS game_events_action_type_check;

ALTER TABLE public.game_events
  ADD CONSTRAINT game_events_action_type_check
  CHECK (action_type IN ('POINT', 'ERROR', 'FIRST_BALL', 'SUBSTITUTION', 'TIMEOUT'));
