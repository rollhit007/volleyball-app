-- Volleyball stats schema (run in Supabase SQL Editor)
-- If you have existing "players" or "actions" tables from the old app, drop them first:
--   drop table if exists public.actions; drop table if exists public.players;
-- Optional: add user_id to teams/games when you enable auth

-- Teams
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz default now()
);

-- Players (roster per team)
create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null,
  jersey_number text not null default '',
  position text,
  created_at timestamptz default now()
);

-- Games
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  opponent_name text not null default 'Opponent',
  match_date date not null default current_date,
  best_of_sets int not null default 5 check (best_of_sets in (3, 5)),
  current_set int not null default 1,
  rotation_index int not null default 0 check (rotation_index >= 0 and rotation_index <= 5),
  created_at timestamptz default now()
);

-- Which players are in this game and their rotation slot (1–6)
create table if not exists public.game_players (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  slot int not null check (slot >= 1 and slot <= 6),
  created_at timestamptz default now(),
  unique(game_id, slot)
);

-- Set scores (one row per set per game)
create table if not exists public.set_scores (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  set_number int not null,
  our_score int not null default 0,
  opponent_score int not null default 0,
  created_at timestamptz default now(),
  unique(game_id, set_number)
);

-- Events: points, errors, first-ball quality
create table if not exists public.game_events (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  set_number int not null,
  team text not null check (team in ('OUR', 'OPPONENT')),
  action_type text not null check (action_type in ('POINT', 'ERROR', 'FIRST_BALL')),
  player_id uuid references public.players(id) on delete set null,
  first_ball_quality int check (first_ball_quality is null or (first_ball_quality >= 0 and first_ball_quality <= 3)),
  created_at timestamptz default now()
);

-- Indexes for common queries
create index if not exists idx_players_team on public.players(team_id);
create index if not exists idx_games_team on public.games(team_id);
create index if not exists idx_game_players_game on public.game_players(game_id);
create index if not exists idx_set_scores_game on public.set_scores(game_id);
create index if not exists idx_game_events_game on public.game_events(game_id);

-- RLS (optional; enable when you add auth)
-- alter table public.teams enable row level security;
-- create policy "Users can manage own teams" on public.teams for all using (auth.uid() = user_id);
