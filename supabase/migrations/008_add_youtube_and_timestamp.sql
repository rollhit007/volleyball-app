-- Add YouTube video URL to games and video timestamp to game events
ALTER TABLE public.games ADD COLUMN IF NOT EXISTS youtube_url TEXT;
ALTER TABLE public.game_events ADD COLUMN IF NOT EXISTS video_timestamp REAL;
