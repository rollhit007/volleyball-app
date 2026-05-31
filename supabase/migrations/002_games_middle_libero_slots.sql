-- Libero substitution: middle_slot and libero_slot (1–6, nullable)
alter table public.games
  add column if not exists middle_slot int check (middle_slot is null or (middle_slot >= 1 and middle_slot <= 6)),
  add column if not exists libero_slot int check (libero_slot is null or (libero_slot >= 1 and libero_slot <= 6));
