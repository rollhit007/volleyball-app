-- Update rotation_index to be 1-based (1–6) instead of 0-based (0–5)

-- 1. Drop the old constraint (default name usually)
alter table public.games
  drop constraint if exists games_rotation_index_check;

-- 2. Update existing data (0->1, ..., 5->6)
update public.games
  set rotation_index = rotation_index + 1
  where rotation_index >= 0 and rotation_index <= 5;

-- 3. Add new constraint and default
alter table public.games
  add constraint games_rotation_index_check check (rotation_index >= 1 and rotation_index <= 6),
  alter column rotation_index set default 1;
