-- Role per slot for this game: opposite, setter, wing, middle, libero (drives libero sub logic)
alter table public.game_players
  add column if not exists position text check (position is null or position in ('opposite', 'setter', 'wing', 'middle', 'libero'));
