-- Add per-set YouTube URL to set_scores
ALTER TABLE public.set_scores ADD COLUMN IF NOT EXISTS youtube_url TEXT;
