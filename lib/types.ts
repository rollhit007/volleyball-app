export type Season = {
  id: string;
  name: string;
  is_active: boolean;
  start_date?: string;
  end_date?: string;
  created_at?: string;
};

export type PlayerPool = {
  id: string;
  name: string;
  jersey_number: string;
  position?: string;
  created_at?: string;
};

export type GameType = "SEASON_MATCH" | "FRIENDLY" | "TRAINING";

export type Game = {
  id: string;
  season_id: string;
  opponent_name: string;
  match_date: string;
  game_type?: GameType;
  best_of_sets: 3 | 5;
  current_set: number;
  rotation_index: number; // 1–6: which of the 6 slots is in position 1
  middle_slot?: number | null; // 1–6: slot of middle blocker (libero subs out when middle serves)
  libero_slot?: number | null; // 1–6: slot of libero (subs in for middle when middle is back row)
  serving_team?: "OUR" | "OPPONENT" | null; // Who served first in the current set (or currently serving)
  youtube_url?: string | null; // YouTube video URL for the match
  created_at?: string;
};

export type SlotRole = "opposite" | "setter" | "wing" | "middle" | "libero";

export type GamePlayer = {
  id: string;
  game_id: string;
  player_id: string;
  slot: number; // 1–6 rotation order
  position?: SlotRole | null; // role in this game (drives libero sub)
  created_at?: string;
};

export type EventTeam = "OUR" | "OPPONENT";
export type EventAction = "POINT" | "ERROR" | "FIRST_BALL" | "SUBSTITUTION" | "TIMEOUT";

export type GameEvent = {
  id: string;
  game_id: string;
  set_number: number;
  team: EventTeam;
  action_type: EventAction;
  player_id: string | null;
  first_ball_quality: number | null; // 0–3
  sub_type?: string | null; // e.g. "ACE", "SERVICE_ERROR"
  video_timestamp?: number | null; // YouTube video time in seconds when event was recorded
  created_at?: string;
};

export type SetScore = {
  id: string;
  game_id: string;
  set_number: number;
  our_score: number;
  opponent_score: number;
  youtube_url?: string | null; // Per-set YouTube video URL (overrides game-level URL)
  created_at?: string;
};

// For Supabase insert (optional fields)
export type SeasonInsert = Omit<Season, "id"> & { id?: string };
export type PlayerPoolInsert = Omit<PlayerPool, "id"> & { id?: string };
export type GameInsert = Omit<Game, "id" | "current_set" | "rotation_index"> & {
  id?: string;
  current_set?: number;
  rotation_index?: number;
};
export type GamePlayerInsert = Omit<GamePlayer, "id"> & { id?: string };
export type GameEventInsert = Omit<GameEvent, "id"> & { id?: string };
export type SetScoreInsert = Omit<SetScore, "id"> & { id?: string };
