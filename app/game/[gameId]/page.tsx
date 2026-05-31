"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { supabase } from "../../../lib/supabase";
import type { Game, PlayerPool as Player, GameEvent, SetScore } from "../../../lib/types";

type PlayerWithSlot = Player & { slot: number; position?: string };

// Rally Flow State Machine Types
type RallyPhase = "IDLE" | "OUTCOME_SELECTED" | "SUBTYPE_SELECTED" | "SUBSTITUTION_SELECTED";
type RallyOutcome = "OUR_POINT" | "OPP_ERROR" | "OPP_POINT" | "OUR_ERROR" | null;
type RallySubType = "KILL" | "ACE" | "BLOCK" | "ATTACK_ERROR" | "SERVICE_ERROR" | "BALL_HANDLING" | null;

// Display order: 1-6 ascending
const ROTATION_DISPLAY_ORDER = [0, 1, 2, 3, 4, 5] as const;
// Court View Grid:
// Net
// 4 3 2
// 5 6 1
// Back
const COURT_VIEW_ORDER = [3, 2, 1, 4, 5, 0] as const; // indices into courtOrder (which is ordered by slot 1-6)
const POSITION_LABELS: Record<number, string> = {
  1: "1 (Server)",
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
};

// Court position constants (positions 1-6 in volleyball)
// 1=RB(server), 2=RF, 3=MF, 4=LF, 5=LB, 6=MB
const FRONT_ROW_POSITIONS = [2, 3, 4] as const;
const BACK_ROW_POSITIONS = [1, 5, 6] as const;

// Role detection helpers — centralised so logic is consistent everywhere
const isLiberoPosition = (pos: string | undefined | null): boolean => {
  const p = (pos || "").toLowerCase();
  return p === "libero" || p === "lib" || p.includes("libero");
};
const isMiddlePosition = (pos: string | undefined | null): boolean => {
  const p = (pos || "").toLowerCase();
  return p === "middle" || p === "mb" || p.includes("middle");
};
const isSetterRole = (pos: string | undefined | null): boolean => {
  const p = (pos || "").toLowerCase();
  return p === "setter" || p === "s" || p.includes("setter");
};
const isOppositeRole = (pos: string | undefined | null): boolean => {
  const p = (pos || "").toLowerCase();
  return p === "opposite" || p === "opp" || p.includes("opposite");
};
const isWingRole = (pos: string | undefined | null): boolean => {
  const p = (pos || "").toLowerCase();
  return p === "wing" || p === "outside hitter" || p === "oh" || p.includes("wing") || p.includes("outside");
};

const validateCourtLineup = (players: any[]): string | null => {
  if (players.length !== 6) return "The court must have exactly 6 players.";
  
  let setters = 0;
  let opposites = 0;
  let middles = 0;
  let wings = 0;

  players.forEach(p => {
    const pos = p.position || p.rosterPosition;
    if (isSetterRole(pos)) setters++;
    else if (isOppositeRole(pos)) opposites++;
    else if (isMiddlePosition(pos)) middles++;
    else if (isWingRole(pos)) wings++;
  });

  if (setters !== 1) return `Invalid Rotation: Expected 1 Setter, but found ${setters}.`;
  if (opposites !== 1) return `Invalid Rotation: Expected 1 Opposite, but found ${opposites}.`;
  if (middles !== 2) return `Invalid Rotation: Expected 2 Middles, but found ${middles}.`;
  if (wings !== 2) return `Invalid Rotation: Expected 2 Wings, but found ${wings}.`;

  return null;
};

function extractYouTubeVideoId(url: string): string | null {
  if (!url) return null;
  const patterns = [
    /(?:youtube\.com\/watch\?v=)([^&\s]+)/,
    /(?:youtu\.be\/)([^?\s]+)/,
    /(?:youtube\.com\/embed\/)([^?\s]+)/,
    /(?:youtube\.com\/shorts\/)([^?\s]+)/,
    /v=([^&\s]+)/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return null;
}

function formatTimestamp(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

declare global {
  interface Window {
    YT: any;
    onYouTubeIframeAPIReady: (() => void) | undefined;
  }
}

export default function GamePage() {
  const params = useParams();
  const router = useRouter();
  const gameId = params?.gameId as string;
  const [game, setGame] = useState<Game | null>(null);
  const [teamName, setTeamName] = useState("");
  const [playersInRotation, setPlayersInRotation] = useState<PlayerWithSlot[]>([]);
  const [designatedLibero, setDesignatedLibero] = useState<Player | null>(null); // The chosen auto-sub libero
  const [bench, setBench] = useState<Player[]>([]); // New: Bench players
  const [setScores, setSetScores] = useState<SetScore[]>([]);
  const [history, setHistory] = useState<GameEvent[]>([]); // New: History
  const [timeouts, setTimeouts] = useState<{ our: number; opponent: number }>({ our: 0, opponent: 0 }); // New: Timeouts
  const [loading, setLoading] = useState(true);
  const [subbedOutIds, setSubbedOutIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editOpponent, setEditOpponent] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editBestOf, setEditBestOf] = useState<3 | 5>(5);

  // Lineup Editor State
  const [editingRotation, setEditingRotation] = useState(false); // Start false, user can open it
  const [lineupConfirmed, setLineupConfirmed] = useState(false); // Dismisses the 0-0 lineup prompt
  const [selectedCourtPlayer, setSelectedCourtPlayer] = useState<string | null>(null);
  const [editingSlot, setEditingSlot] = useState<number | null>(null); // Which court slot is being edited inline
  const [selectedBenchPlayer, setSelectedBenchPlayer] = useState<string | null>(null);

  // History Filter
  const [historySetFilter, setHistorySetFilter] = useState<number | "all">("all");

  // Event Editing State
  const [editingEvent, setEditingEvent] = useState<GameEvent | null>(null);

  // YouTube Player
  const ytPlayerRef = useRef<any>(null);
  const ytContainerRef = useRef<HTMLDivElement>(null);
  const [ytReady, setYtReady] = useState(false);
  const [editYoutubeUrl, setEditYoutubeUrl] = useState("");

  // Rally Flow State Machine
  const [rallyPhase, setRallyPhase] = useState<RallyPhase>("IDLE");
  const [rallyOutcome, setRallyOutcome] = useState<RallyOutcome>(null);
  const [rallySubType, setRallySubType] = useState<RallySubType>(null);
  const [pendingTimestamp, setPendingTimestamp] = useState<number | null>(null);
  const [selectedSubSlot, setSelectedSubSlot] = useState<number | null>(null);
  const [isLiberoSubMode, setIsLiberoSubMode] = useState(false); // true = only liberos shown in sub panel
  const autoDismissRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confirmFlash, setConfirmFlash] = useState<{ msg: string; type: "success" | "error" } | null>(null);
  const [attributionProgress, setAttributionProgress] = useState(0); // 0 to 100
  const [historyVisible, setHistoryVisible] = useState(true);
  const [videoCollapsed, setVideoCollapsed] = useState(false);

  // Libero prompt: shown when a middle rotates to backcourt
  const [liberoPrompt, setLiberoPrompt] = useState<{
    slot: number;           // the slot where the middle is
    middleName: string;     // name of the middle rotating back
  } | null>(null);

  const [pendingRoleSelection, setPendingRoleSelection] = useState<{ slot: number; playerId: string; availableRoles: string[]; actionType: "sub" | "lineup" } | null>(null);

  const [setterConflict, setSetterConflict] = useState<{
    incomingSetterId: string;
    targetSlot: number;
    existingSetterSlot: number;
    existingSetterId: string;
  } | null>(null);

  // Custom Modal System
  const [modalState, setModalState] = useState<{
    title: string;
    message: string;
    type: "alert" | "confirm" | "danger";
    resolve: (value: boolean) => void;
  } | null>(null);

  const resetRally = useCallback(() => {
    setRallyPhase("IDLE");
    setRallyOutcome(null);
    setRallySubType(null);
    setSelectedSubSlot(null);
    setIsLiberoSubMode(false);
    setPendingTimestamp(null);
    if (autoDismissRef.current) clearTimeout(autoDismissRef.current);
    autoDismissRef.current = null;
    // Resume video when action is cancelled
    ytPlayerRef.current?.playVideo?.();
  }, []);

  const showAlert = useCallback((message: string, title = "Notice") => {
    return new Promise<boolean>((resolve) => {
      setModalState({ title, message, type: "alert", resolve });
    });
  }, []);

  const showConfirm = useCallback((message: string, title = "Confirm", danger = false) => {
    return new Promise<boolean>((resolve) => {
      setModalState({ title, message, type: danger ? "danger" : "confirm", resolve });
    });
  }, []);

  const handleModalClose = useCallback((result: boolean) => {
    modalState?.resolve(result);
    setModalState(null);
  }, [modalState]);

  const loadGame = useCallback(async () => {
    if (!gameId) return;
    const { data: gameData, error: gameErr } = await supabase
      .from("games")
      .select("*, serving_team, youtube_url, game_type")
      .eq("id", gameId)
      .single();
    if (gameErr || !gameData) {
      setLoading(false);
      return;
    }
    const g = gameData as Game;
    setGame(g);
    setEditOpponent(g.opponent_name);
    setEditDate(g.match_date);
    setEditBestOf(g.best_of_sets);
    setEditYoutubeUrl(g.youtube_url || "");

    // Fetch Season Name
    const { data: seasonData } = await supabase
      .from("seasons")
      .select("name")
      .eq("id", g.season_id)
      .single();
    if (seasonData) {
      setTeamName(seasonData.name);
    }

    // Load history and timeouts early so we can use it for sub detection
    const { data: evData } = await supabase
      .from("game_events")
      .select("*")
      .eq("game_id", gameId)
      .order("created_at", { ascending: false });
    const evs = (evData ?? []) as GameEvent[];
    setHistory(evs);

    const { data: gpData } = await supabase
      .from("game_players")
      .select("player_id, slot, position")
      .eq("game_id", gameId)
      .order("slot");
    const gpList = (gpData ?? []) as { player_id: string; slot: number; position?: string | null }[];

    // Only rotation players (slot 1-6)
    const rotationGpList = gpList.filter(g => g.slot >= 1 && g.slot <= 6);

    const playerIds = rotationGpList.map((g) => g.player_id);
    const { data: playerData } = await supabase.from("player_pool").select("*").in("id", playerIds.length > 0 ? playerIds : ['__none__']);
    const playersMap = new Map((playerData ?? []).map((p) => [p.id, p as Player]));

    // Fetch Bench (all players in pool not in rotation)
    const { data: allPoolPlayers } = await supabase.from("player_pool").select("*").order("name");
    const allP = (allPoolPlayers ?? []) as Player[];
    const benchList = allP.filter(p => !playerIds.includes(p.id));
    setBench(benchList);

    // Designated libero: read from localStorage, fall back to auto-detect
    const storedLiberoId = localStorage.getItem(`libero_${gameId}`);
    const storedLibero = storedLiberoId ? allP.find(p => p.id === storedLiberoId) : null;
    if (storedLibero) {
      setDesignatedLibero(storedLibero);
    } else {
      // Auto-detect first bench libero
      const firstBenchLibero = benchList.find(p => isLiberoPosition(p.position));
      if (firstBenchLibero) {
        localStorage.setItem(`libero_${gameId}`, firstBenchLibero.id);
        setDesignatedLibero(firstBenchLibero);
      } else {
        setDesignatedLibero(null);
      }
    }

    // Calc timeouts and subs for current set
    const currentSetVal = g.current_set;

    const substitutions = evs.filter(e => e.set_number === currentSetVal && (e.action_type as any) === "SUBSTITUTION");
    const subbedInIds = new Set(substitutions.map(e => e.player_id).filter(id => id != null) as string[]);
    const subbedOutIds = new Set(substitutions.map(e => e.sub_type).filter(id => id != null) as string[]);

    setSubbedOutIds(subbedOutIds);

    const withSlot = rotationGpList.map((g) => {
      const p = playersMap.get(g.player_id);
      if (!p) return null;
      const naturalPos = p.position || undefined;
      const isLibero = isLiberoPosition(naturalPos);

      const res: PlayerWithSlot & { wasSubbed?: boolean; rosterPosition?: string } = {
        ...p,
        slot: g.slot,
        position: isLibero ? naturalPos : (g.position || naturalPos || undefined),
        rosterPosition: naturalPos,
        wasSubbed: subbedInIds.has(p.id)
      };
      return res;
    })
      .filter((p): p is PlayerWithSlot => p != null);
    setPlayersInRotation(withSlot);

    const { data: scoresData } = await supabase
      .from("set_scores")
      .select("*")
      .eq("game_id", gameId)
      .order("set_number");
    setSetScores((scoresData ?? []) as SetScore[]);

    const ourTO = evs.filter(e => e.set_number === currentSetVal && (e.action_type as any) === "TIMEOUT" && e.team === "OUR").length;
    const oppTO = evs.filter(e => e.set_number === currentSetVal && (e.action_type as any) === "TIMEOUT" && e.team === "OPPONENT").length;
    setTimeouts({ our: ourTO, opponent: oppTO });

    setLoading(false);
  }, [gameId]);

  useEffect(() => {
    loadGame();
  }, [loadGame]);

  const rotationIndex = game?.rotation_index ?? 1;
  const currentSet = game?.current_set ?? 1;

  // Resolve effective YouTube URL: per-set URL takes priority, falls back to game-level URL
  const currentSetScore = setScores.find((s) => s.set_number === currentSet);
  const effectiveYoutubeUrl = currentSetScore?.youtube_url || game?.youtube_url || null;

  // YouTube IFrame API initialization -- re-initializes when the resolved URL changes
  useEffect(() => {
    if (!effectiveYoutubeUrl) return;
    const videoId = extractYouTubeVideoId(effectiveYoutubeUrl.trim());
    if (!videoId) return;

    let pollCount = 0;
    let pollInterval: any = null;

    const initPlayer = () => {
      // If we don't have the container yet, we can't mount
      if (!ytContainerRef.current) {
        if (pollCount < 20) {
          pollCount++;
          pollInterval = setTimeout(initPlayer, 200);
        }
        return;
      }

      // Check if global YT API exists
      if (!window.YT || !window.YT.Player) {
        if (pollCount < 100) { // Poll up to 20 seconds
          pollCount++;
          pollInterval = setTimeout(initPlayer, 200);
        } else {
          console.error("YouTube Player API failed to load after 20s");
        }
        return;
      }

      // Clear previous player
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch (e) {
          console.error("Error destroying YT player:", e);
        }
        ytPlayerRef.current = null;
      }

      // Prepare DOM
      ytContainerRef.current.innerHTML = '';
      const div = document.createElement('div');
      div.id = 'yt-player-' + Date.now();
      div.style.position = 'absolute';
      div.style.inset = '0';
      div.style.width = '100%';
      div.style.height = '100%';
      ytContainerRef.current.appendChild(div);

      try {
        ytPlayerRef.current = new window.YT.Player(div.id, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            modestbranding: 1,
            rel: 0,
            origin: typeof window !== 'undefined' ? window.location.origin : undefined
          },
          events: {
            onReady: () => {
              console.log("YouTube Player Ready");
              setYtReady(true);
            },
            onError: (e: any) => console.error("YouTube Player Error:", e.data),
          },
        });
      } catch (err) {
        console.error("Failed to create YT.Player:", err);
      }
    };

    // Load IFrame API script if not already present
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }

    // Start polling/init
    initPlayer();

    return () => {
      if (pollInterval) clearTimeout(pollInterval);
      if (ytPlayerRef.current) {
        try { ytPlayerRef.current.destroy(); } catch (e) { }
        ytPlayerRef.current = null;
      }
      setYtReady(false);
    };
  }, [effectiveYoutubeUrl]);


  const courtOrder = useMemo(() => {
    const order: (PlayerWithSlot | undefined)[] = [];
    for (let i = 0; i < 6; i++) {
      const slot = ((rotationIndex - 1 + i) % 6) + 1;
      const p = playersInRotation.find((x) => x.slot === slot);
      order.push(p);
    }
    return order;
  }, [playersInRotation, rotationIndex]);

  // Determine who served last (or who is serving now)
  // Returns true (we serve), false (they serve), or null (unknown — not yet set for this set).
  const isWeServing = useMemo((): boolean | null => {
    const currentSetHistory = history.filter(e => e.set_number === currentSet);

    // Find last SCORING event in history for this set
    const lastScoring = currentSetHistory.find(e => e.action_type === "POINT" || e.action_type === "ERROR");

    if (!lastScoring) {
      // No points yet — rely solely on the explicit game-level serving_team.
      // If it hasn't been set yet, return null so the UI can block play.
      if (game?.serving_team === "OUR") return true;
      if (game?.serving_team === "OPPONENT") return false;
      return null; // Unknown — user must choose
    }

    const ourWin = (lastScoring.team === "OUR" && lastScoring.action_type === "POINT") ||
                   (lastScoring.team === "OPPONENT" && lastScoring.action_type === "ERROR");
    return ourWin;
  }, [history, game?.serving_team, currentSet]);

  // Helper: Centralized Visual Player Logic
  // Returns the player who should VISUALLY be in the slot, handling auto-subs.
  //
  // KEY RULE: Auto-subs ONLY swap between one designated libero and one
  // designated middle. A bench player is only eligible for auto-sub if they
  // are NOT already assigned to a court slot in `game_players` (i.e. they
  // haven't been manually subbed onto court).
  const getVisualPlayerForSlot = useCallback((slotNum: number, currentRotIndex: number, players: (PlayerWithSlot & { wasSubbed?: boolean; rosterPosition?: string })[], benchList: Player[], serving: boolean, _subbedOutIds: Set<string>, _designatedLiberoId: string | null = null) => {
    const originalPlayer = players.find(p => p.slot === slotNum);
    if (!originalPlayer) return undefined;

    // Use preserved rosterPosition for stable identification of roles
    const rosterRole = originalPlayer.rosterPosition || originalPlayer.position || "";
    const isLiberoRole = isLiberoPosition(rosterRole);
    const isMiddleRole = isMiddlePosition(rosterRole);

    // Calculate current court position (1-6) of this slot
    const i = (slotNum - currentRotIndex + 6) % 6;
    const courtPos = i + 1;
    const isFront = (FRONT_ROW_POSITIONS as readonly number[]).includes(courtPos);
    // Back-row positions where the middle should be replaced by a libero:
    // When serving: positions 5 & 6 (middle serves from pos 1)
    // When receiving: positions 1, 5 & 6
    const isBackRowAutoSub = serving ? [5, 6].includes(courtPos) : [1, 5, 6].includes(courtPos);

    // Helper: find a bench-only player with a given role
    // CRITICAL: exclude players who already have a game_players slot
    // Prioritize the designated libero if searching for a libero
    const findBenchOnly = (roleFn: (pos: string | undefined | null) => boolean, preferDesignated = false) => {
      const candidates = benchList.filter(p => {
        if (!roleFn(p.position)) return false;
        const isOnCourt = players.some(cp => cp.id === p.id);
        return !isOnCourt;
      });
      if (candidates.length === 0) return undefined;
      // If we have a designated libero and are looking for a libero, prefer them
      if (preferDesignated) {
        const designated = candidates.find(c => c.id === _designatedLiberoId);
        if (designated) return designated;
      }
      return candidates[0];
    };

    // CASE 1: Slot player is a LIBERO (in game_players roster)
    if (isLiberoRole) {
      // Libero CANNOT play in front court — swap the middle back in
      if (isFront) {
        const middle = findBenchOnly(isMiddlePosition, false);
        if (middle) return { ...middle, slot: slotNum, position: "middle" };
        return originalPlayer; // Safety fallback
      }
      // Libero should not serve — swap the middle back in for pos 1 when serving
      if (courtPos === 1 && serving) {
        const middle = findBenchOnly(isMiddlePosition);
        if (middle) return { ...middle, slot: slotNum, position: "middle" };
      }
      return originalPlayer;
    }

    // CASE 2: Slot player is a MIDDLE — auto-replace with libero in back row
    if (isMiddleRole && isBackRowAutoSub) {
      const libero = findBenchOnly(isLiberoPosition, true);
      if (libero) {
        return { ...libero, slot: slotNum, position: libero.position || "libero" };
      }
    }

    return originalPlayer;
  }, []);

  const displayCourtOrder = useMemo(() => {
    // We iterate 0..5 (positions in court view order: 3, 2, 1, 4, 5, 0 -> 4,3,2,5,6,1)
    const serving = isWeServing === true; // coerce null -> false
    return COURT_VIEW_ORDER.map(idx => {
      const p = courtOrder[idx];
      if (!p) return undefined;
      return getVisualPlayerForSlot(p.slot, rotationIndex, playersInRotation, bench, serving, subbedOutIds, designatedLibero?.id ?? null);
    });
  }, [courtOrder, rotationIndex, playersInRotation, bench, isWeServing, subbedOutIds, getVisualPlayerForSlot, designatedLibero]);

  const allPlayers = useMemo(() => {
    // Combine bench (non-slot) + playersInRotation (slot)
    // De-dupe by ID just in case
    const combined = [...bench, ...playersInRotation];
    return combined.filter((p, i, a) => a.findIndex(x => x.id === p.id) === i);
  }, [bench, playersInRotation]);

  const visualBench = useMemo(() => {
    const serving = isWeServing === true; // coerce null -> false
    const visuallyOnCourtIds = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const slot = ((rotationIndex - 1 + i) % 6) + 1;
      const visualPlayer = getVisualPlayerForSlot(slot, rotationIndex, playersInRotation, bench, serving, subbedOutIds, designatedLibero?.id ?? null);
      if (visualPlayer) visuallyOnCourtIds.add(visualPlayer.id);
      const rosteredPlayer = playersInRotation.find(p => p.slot === slot);
      if (rosteredPlayer) visuallyOnCourtIds.add(rosteredPlayer.id);
    }
    return allPlayers.filter(p => !visuallyOnCourtIds.has(p.id));
  }, [allPlayers, playersInRotation, rotationIndex, bench, isWeServing, subbedOutIds, getVisualPlayerForSlot, designatedLibero]);

  const editorBench = useMemo(() => {
    // For editor, we use RAW slots (courtOrder).
    const onCourtIds = courtOrder
      .filter((p): p is PlayerWithSlot => !!p)
      .map(p => p.id);
    return allPlayers.filter(p => !onCourtIds.includes(p.id));
  }, [allPlayers, courtOrder]);

  // NOTE: getPlayerForSlot was removed — use getVisualPlayerForSlot instead
  // (it was a near-duplicate with weaker logic)


  const showFlash = useCallback((msg: string, type: "success" | "error" = "success") => {
    setConfirmFlash({ msg, type });
    setTimeout(() => setConfirmFlash(null), 2000);
  }, []);

  /* Notifications Helper */
  const checkAutoSubs = (prevRot: number, prevServing: boolean, nextRot: number, nextServing: boolean) => {
    // Compare visual players for all 6 slots
    for (let s = 1; s <= 6; s++) {
      const prevP = getVisualPlayerForSlot(s, prevRot, playersInRotation, bench, prevServing, subbedOutIds, designatedLibero?.id ?? null);
      const nextP = getVisualPlayerForSlot(s, nextRot, playersInRotation, bench, nextServing, subbedOutIds, designatedLibero?.id ?? null);

      if (prevP && nextP && prevP.id !== nextP.id) {
        const toLibero = isLiberoPosition(nextP.position);
        const fromLibero = isLiberoPosition(prevP.position);

        if (toLibero) {
          // A middle just rotated to the backcourt — prompt the user instead of auto-subbing silently
          const originalPlayer = playersInRotation.find(p => p.slot === s);
          if (originalPlayer && isMiddlePosition((originalPlayer as any).rosterPosition || originalPlayer.position)) {
            setLiberoPrompt({ slot: s, middleName: originalPlayer.name });
          } else {
            showFlash(`Auto-Sub: Libero IN for ${prevP.name}`);
          }
        } else if (fromLibero) {
          showFlash(`Auto-Sub: ${nextP.name} IN for Libero`);
        }
      }
    }
  };

  const executeSubstitute = useCallback(async (slot: number, newPlayerId: string, chosenRole?: string) => {
    if (!gameId) return;
    setBusy(true);

    const oldPlayer = playersInRotation.find((p) => p.slot === slot);
    const newPlayer = allPlayers.find(p => p.id === newPlayerId);

    let incomingRole = chosenRole || newPlayer?.position || oldPlayer?.position || null;
    if (incomingRole) incomingRole = incomingRole.toLowerCase();

    if (oldPlayer) {
      // Check if the VISUAL player in this slot is the auto-subbed libero
      const visualPlayer = getVisualPlayerForSlot(slot, rotationIndex, playersInRotation, bench, isWeServing === true, subbedOutIds, designatedLibero?.id ?? null);
      const isLiberoSlot = visualPlayer && visualPlayer.id !== oldPlayer.id && isLiberoPosition(visualPlayer.position);

      if (isLiberoSlot && isLiberoPosition(incomingRole)) {
        // LIBERO-FOR-LIBERO swap: just change the designated libero, don't touch rotation
        setDesignatedLibero(newPlayer || null);
        localStorage.setItem(`libero_${gameId}`, newPlayerId);

        // Log Sub Event (libero swap)
        await supabase.from("game_events").insert({
          game_id: gameId,
          set_number: currentSet,
          team: "OUR",
          action_type: "SUBSTITUTION",
          player_id: newPlayerId, // New libero IN
          sub_type: visualPlayer.id // Old libero OUT
        });

        setHistory(prev => [{
          id: crypto.randomUUID(),
          game_id: gameId,
          set_number: currentSet,
          team: "OUR",
          action_type: "SUBSTITUTION",
          player_id: newPlayerId,
          sub_type: visualPlayer.id,
          created_at: new Date().toISOString()
        } as GameEvent, ...prev]);

        showFlash(`Libero swap: ${newPlayer?.name || 'Player'} IN for ${visualPlayer.name}`);
        setSelectedSubSlot(null);
        resetRally();
        setBusy(false);
        return;
      }
    }

    // NORMAL ROTATION SUB: replace the actual rotation slot player
    await supabase.from("game_players").delete().eq("game_id", gameId).eq("slot", slot);
    await supabase.from("game_players").insert({
      game_id: gameId,
      player_id: newPlayerId,
      slot: slot,
      position: incomingRole
    });



    if (oldPlayer) {
      // Log Sub Event
      const { error: subErr } = await supabase.from("game_events").insert({
        game_id: gameId,
        set_number: currentSet,
        team: "OUR",
        action_type: "SUBSTITUTION",
        player_id: newPlayerId,
        sub_type: oldPlayer.id
      });

      if (subErr) {
        console.error("Substitution event error:", subErr);
        showAlert(`Substitution logged in roster but history event failed: ${subErr.message}`, "Warning");
      }

      setHistory(prev => [{
        id: crypto.randomUUID(),
        game_id: gameId,
        set_number: currentSet,
        team: "OUR",
        action_type: "SUBSTITUTION",
        player_id: newPlayerId,
        sub_type: oldPlayer.id,
        created_at: new Date().toISOString()
      } as GameEvent, ...prev]);

      showFlash(`Sub: ${newPlayer?.name || 'Player'} IN for ${oldPlayer.name}`);
    } else {
      showFlash(`Assigned: ${newPlayer?.name || 'Player'} to slot ${slot}`);
    }

    // Refresh
    setSelectedSubSlot(null);
    resetRally();
    await loadGame();
    setBusy(false);
  }, [gameId, currentSet, playersInRotation, allPlayers, loadGame, showFlash, resetRally, showAlert, getVisualPlayerForSlot, rotationIndex, bench, isWeServing, subbedOutIds, designatedLibero]);

  const substitute = useCallback(async (slot: number, newPlayerId: string, chosenRole?: string) => {
    const newPlayer = allPlayers.find(p => p.id === newPlayerId);
    let incomingRole = chosenRole || newPlayer?.position || null;
    
    if (!chosenRole && newPlayer && newPlayer.position && newPlayer.position.includes(",")) {
      setPendingRoleSelection({
        slot,
        playerId: newPlayerId,
        availableRoles: newPlayer.position.split(",").map((r: string) => r.trim()).filter(Boolean),
        actionType: "sub"
      });
      return;
    }

    if (incomingRole) incomingRole = incomingRole.toLowerCase();

    if (isSetterRole(incomingRole)) {
      const existingSetterOnCourt = playersInRotation.find(p => p.slot !== slot && isSetterRole(p.position || (p as any).rosterPosition));
      if (existingSetterOnCourt) {
        setSetterConflict({
          incomingSetterId: newPlayerId,
          targetSlot: slot,
          existingSetterSlot: existingSetterOnCourt.slot,
          existingSetterId: existingSetterOnCourt.id,
        });
        return; 
      }
    }

    // Special case: libero-for-libero swap — skip FIVB roster validation.
    // The visual libero (auto-subbed in for a middle) is being swapped for another libero.
    // executeSubstitute handles this path correctly by only changing designatedLibero.
    if (isLiberoPosition(incomingRole)) {
      const visualAtSlot = getVisualPlayerForSlot(
        slot, rotationIndex, playersInRotation, bench,
        isWeServing === true, subbedOutIds, designatedLibero?.id ?? null
      );
      const isLiberoSwap = visualAtSlot && isLiberoPosition(visualAtSlot.position);
      if (isLiberoSwap) {
        await executeSubstitute(slot, newPlayerId, chosenRole);
        return;
      }
    }

    // 3. General FIVB Validation (not a libero swap)
    const nextCourt = playersInRotation.map(p => {
      if (p.slot === slot) {
        return { ...newPlayer, slot, position: incomingRole || newPlayer?.position } as any;
      }
      return p;
    });
    if (!playersInRotation.find(p => p.slot === slot)) {
      nextCourt.push({ ...newPlayer, slot, position: incomingRole || newPlayer?.position } as any);
    }

    const validationError = validateCourtLineup(nextCourt);
    if (validationError) {
      showAlert(`This substitution violates FIVB rules.\n\n${validationError}\n\nPlease perform a Double Substitution or change roles if necessary.`, "Invalid Substitution");
      return;
    }

    await executeSubstitute(slot, newPlayerId, chosenRole);
  }, [allPlayers, executeSubstitute, playersInRotation, rotationIndex, bench, isWeServing, subbedOutIds, designatedLibero, getVisualPlayerForSlot, showAlert]);

  const resolveSetterConflictWithRoleChange = useCallback(async (newRole: string) => {
    if (!setterConflict || !gameId) return;
    setBusy(true);
    const { incomingSetterId, targetSlot, existingSetterSlot, existingSetterId } = setterConflict;
    
    await supabase.from("game_players")
      .update({ position: newRole.toLowerCase() })
      .eq("game_id", gameId)
      .eq("slot", existingSetterSlot);
      
    setSetterConflict(null);
    await executeSubstitute(targetSlot, incomingSetterId, "setter");
  }, [setterConflict, gameId, executeSubstitute]);

  const resolveSetterConflictWithDoubleSub = useCallback(async (benchPlayerId: string) => {
    if (!setterConflict || !gameId) return;
    setBusy(true);
    const { incomingSetterId, targetSlot, existingSetterSlot, existingSetterId } = setterConflict;
    
    setSetterConflict(null);
    await executeSubstitute(targetSlot, incomingSetterId, "setter");
    await executeSubstitute(existingSetterSlot, benchPlayerId);
  }, [setterConflict, gameId, executeSubstitute]);

  const executeLineupAssign = useCallback(async (slot: number, newPlayerId: string, chosenRole?: string) => {
    setBusy(true);
    const selectedPlayer = allPlayers.find(x => x.id === newPlayerId);
    let incomingRole = chosenRole || selectedPlayer?.position || null;
    if (incomingRole) incomingRole = incomingRole.toLowerCase();

    await supabase.from("game_players").delete().eq("game_id", gameId).eq("player_id", newPlayerId);
    await supabase.from("game_players").delete().eq("game_id", gameId).eq("slot", slot);
    await supabase.from("game_players").insert({ 
      game_id: gameId, 
      player_id: newPlayerId, 
      slot: slot, 
      position: incomingRole 
    });
    
    
    await loadGame();
    setEditingSlot(null); // Close the drawer
    setBusy(false);
  }, [gameId, allPlayers, loadGame]);

  const ensureSetScore = useCallback(async (setNum: number) => {
    if (!gameId) return;
    const exists = setScores.some((s) => s.set_number === setNum);
    if (exists) return;
    const { data } = await supabase
      .from("set_scores")
      .insert({ game_id: gameId, set_number: setNum, our_score: 0, opponent_score: 0 })
      .select("*")
      .single();
    if (data) setSetScores((prev) => [...prev, data as SetScore]);
  }, [gameId, setScores]);

  const commitRally = useCallback(
    async (team: "OUR" | "OPPONENT", action: "POINT" | "ERROR" | "FIRST_BALL", playerId: string | null, firstBallQuality?: number, subType?: string, videoTs: number | null = null) => {
      if (!gameId || busy || !game) return null;
      await ensureSetScore(currentSet);
      setBusy(true);

      // 1. Insert Event
      const { data: evData, error: evErr } = await supabase.from("game_events").insert({
        game_id: gameId,
        set_number: currentSet,
        team: team,
        action_type: action,
        player_id: playerId,
        first_ball_quality: action === "FIRST_BALL" ? firstBallQuality ?? null : null,
        sub_type: subType ?? null,
        video_timestamp: videoTs,
      }).select().single();

      if (evErr || !evData) {
        setBusy(false);
        return null;
      }

      // 2. Update Local History (This triggers UI updates like isWeServing)
      const newEv: GameEvent = evData as GameEvent;
      setHistory(prev => [newEv, ...prev]);

      // 3. Update Score & Rotation (If scoring event)
      const ourGetsPoint = (team === "OUR" && action === "POINT") || (team === "OPPONENT" && action === "ERROR");
      const theyGetPoint = (team === "OPPONENT" && action === "POINT") || (team === "OUR" && action === "ERROR");

      if (ourGetsPoint || theyGetPoint) {
        // Update Score
        const { data: scores } = await supabase.from("set_scores").select("*").eq("game_id", gameId).eq("set_number", currentSet).single();
        if (scores) {
          const s = scores as SetScore;
          const our = s.our_score + (ourGetsPoint ? 1 : 0);
          const opp = s.opponent_score + (theyGetPoint ? 1 : 0);
          await supabase.from("set_scores").update({ our_score: our, opponent_score: opp }).eq("game_id", gameId).eq("set_number", currentSet);
          setSetScores((prev) => prev.map((x) => (x.set_number === currentSet ? { ...x, our_score: our, opponent_score: opp } : x)));
        }

        // Determine Rotation
        // isWeServing can be null (unknown) — treat null as 'not serving us' for rotation safety
        // (if serving is genuinely unknown, we err on the side of NOT skipping a rotation)
        const wasWeServing = isWeServing === true;
        if (ourGetsPoint && !wasWeServing) {
          const nextRot = (game.rotation_index % 6) + 1;
          await supabase.from("games").update({ rotation_index: nextRot }).eq("id", gameId);
          setGame((g) => (g ? { ...g, rotation_index: nextRot } : null));
          checkAutoSubs(game.rotation_index, false, nextRot, true);
        } else {
          checkAutoSubs(game.rotation_index, wasWeServing, game.rotation_index, ourGetsPoint);
        }
      }

      // Resume video once the action is fully committed
      ytPlayerRef.current?.playVideo?.();
      setBusy(false);
      return evData.id;
    },
    [gameId, currentSet, busy, game, ensureSetScore, isWeServing, checkAutoSubs]
  );


  const undoLastEvent = useCallback(async () => {
    if (!gameId || busy || !game) return;
    if (!(await showConfirm("Are you sure you want to undo the last event?", "Undo Event"))) return;
    setBusy(true);
    const { data: events, error: fetchErr } = await supabase
      .from("game_events")
      .select("id, set_number, team, action_type, created_at")
      .eq("game_id", gameId)
      .order("created_at", { ascending: false })
      .limit(1);
    if (fetchErr || !events?.length) {
      setBusy(false);
      return;
    }
    const last = events[0] as GameEvent;
    const ourGetsPoint = (last.team === "OUR" && last.action_type === "POINT") || (last.team === "OPPONENT" && last.action_type === "ERROR");
    const theyGetPoint = (last.team === "OPPONENT" && last.action_type === "POINT") || (last.team === "OUR" && last.action_type === "ERROR");
    const { error: delErr } = await supabase.from("game_events").delete().eq("id", last.id);
    if (delErr) {
      setBusy(false);
      return;
    }
    if (ourGetsPoint || theyGetPoint) {
      const { data: scores } = await supabase.from("set_scores").select("*").eq("game_id", gameId).eq("set_number", last.set_number).single();
      if (scores) {
        const s = scores as SetScore;
        const our = s.our_score - (ourGetsPoint ? 1 : 0);
        const opp = s.opponent_score - (theyGetPoint ? 1 : 0);
        await supabase.from("set_scores").update({ our_score: Math.max(0, our), opponent_score: Math.max(0, opp) }).eq("game_id", gameId).eq("set_number", last.set_number);
      }
    }
    if (ourGetsPoint) {
      // Find the LAST SCORING event before the one we just deleted to see who was serving
      const { data: previousEvents } = await supabase
        .from("game_events")
        .select("team, action_type")
        .eq("game_id", gameId)
        .eq("set_number", last.set_number)
        .in("action_type", ["POINT", "ERROR"])
        .lt("created_at", last.created_at) // Use created_at for better chronological accuracy
        .order("created_at", { ascending: false })
        .limit(1);

      const prevScoring = previousEvents?.[0];
      let causedRotation = false;

      if (!prevScoring) {
        // First point of the set. If they served first, we rotated.
        if (game.serving_team === "OPPONENT") causedRotation = true;
      } else {
        const prevWasOpponentPoint = (prevScoring.team === "OPPONENT" && prevScoring.action_type === "POINT") ||
          (prevScoring.team === "OUR" && prevScoring.action_type === "ERROR");
        if (prevWasOpponentPoint) causedRotation = true;
      }

      if (causedRotation) {
        const prevRot = game.rotation_index === 1 ? 6 : game.rotation_index - 1;
        await supabase.from("games").update({ rotation_index: prevRot }).eq("id", gameId);
        setGame((g) => (g ? { ...g, rotation_index: prevRot } : null));
      }
    }

    setBusy(false);
    loadGame();
  }, [gameId, busy, game, loadGame, showConfirm]);

  const exportToCSV = useCallback(() => {
    const sortedHistory = [...history].reverse();
    const headers = ["Set", "Team", "Action", "Details", "Player", "Jersey", "Quality", "Video Time", "Date Logged"];
    
    const rows = sortedHistory.map(ev => {
      const player = allPlayers.find(p => p.id === ev.player_id);
      let details = ev.sub_type || "";
      let playerName = player ? player.name : "";
      let jersey = player ? String(player.jersey_number) : "";
      
      if (ev.action_type === "SUBSTITUTION") {
        const outPlayer = allPlayers.find(p => p.id === ev.sub_type);
        details = `IN: ${player?.name || "Unknown"}, OUT: ${outPlayer?.name || "Unknown"}`;
        playerName = "";
        jersey = "";
      }
      
      const vTime = ev.video_timestamp != null ? formatTimestamp(ev.video_timestamp) : "";
      const date = ev.created_at ? new Date(ev.created_at).toLocaleString() : "";
      
      return [
        ev.set_number,
        ev.team === "OUR" ? "US" : "THEM",
        ev.action_type,
        details,
        playerName,
        jersey,
        ev.first_ball_quality != null ? ev.first_ball_quality : "",
        vTime,
        date
      ].map(val => `"${String(val).replace(/"/g, '""')}"`).join(",");
    });
    
    const csvContent = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `${teamName || "Team"}_vs_${game?.opponent_name || "Opponent"}_MatchData.csv`.replace(/\s+/g, '_'));
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, [history, allPlayers, teamName, game?.opponent_name]);

  const manualRotate = useCallback(async () => {
    if (!gameId || busy || !game) return;
    const confirmed = await showConfirm(
      `Manually rotate the lineup? This overrides automatic rotation.\n\nThe event will be logged so you can identify if this game had a rotation bug.`,
      "⚠️ Manual Rotation Override"
    );
    if (!confirmed) return;
    setBusy(true);
    const next = (game.rotation_index % 6) + 1;
    await supabase.from("games").update({ rotation_index: next }).eq("id", gameId);
    setGame((g) => (g ? { ...g, rotation_index: next } : null));
    // Log the manual rotation as an event for audit purposes
    const { data: manualRotEv } = await supabase.from("game_events").insert({
      game_id: gameId,
      set_number: currentSet,
      team: "OUR",
      action_type: "SUBSTITUTION", // reuse closest supported type
      player_id: null,
      sub_type: "MANUAL_ROTATION",
    }).select().single();
    if (manualRotEv) {
      setHistory(prev => [manualRotEv as GameEvent, ...prev]);
    }
    setBusy(false);
    showFlash("Manual Rotation applied & logged");
  }, [gameId, busy, game, currentSet, showConfirm, showFlash]);

  const saveGameEdit = useCallback(async () => {
    if (!gameId || !game) return;
    if (editDate && editDate !== game.match_date) {
      // Check if another game exists on this date for this season
      const { data: existing } = await supabase.from("games").select("id").eq("season_id", game.season_id).eq("match_date", editDate).neq("id", gameId);
      if (existing?.length) {
        showAlert("This team already has a game on this date. Pick another date.", "Duplicate Date");
        return;
      }
    }
    setBusy(true);
    await supabase
      .from("games")
      .update({
        opponent_name: editOpponent.trim() || game.opponent_name,
        match_date: editDate || game.match_date,
        best_of_sets: editBestOf,
        youtube_url: editYoutubeUrl.trim() || null,
      })
      .eq("id", gameId);

    // Save Set Scores (including per-set YouTube URLs)
    for (const s of setScores) {
      await supabase.from("set_scores").update({
        our_score: s.our_score,
        opponent_score: s.opponent_score,
        youtube_url: s.youtube_url?.trim() || null,
      }).eq("id", s.id);
    }

    setGame((g) => g ? { ...g, opponent_name: editOpponent.trim() || g.opponent_name, match_date: editDate || g.match_date, best_of_sets: editBestOf, youtube_url: editYoutubeUrl.trim() || null } : null);
    setBusy(false);
    setEditing(false);
  }, [gameId, game, editOpponent, editDate, editBestOf, editYoutubeUrl, setScores]);


  const addTimeout = useCallback(async (team: "OUR" | "OPPONENT") => {
    if (!gameId || busy || !game) return;
    setBusy(true);

    const rawTs = ytPlayerRef.current?.getCurrentTime?.() ?? null;
    const videoTs = rawTs !== null ? Math.max(0, rawTs - 5) : null;

    const { error: toErr } = await supabase.from("game_events").insert({
      game_id: gameId,
      set_number: currentSet,
      team: team,
      action_type: "TIMEOUT",
      video_timestamp: videoTs
    });

    if (toErr) {
      console.error("Timeout event error:", toErr);
      showAlert(`Error logging timeout: ${toErr.message}`, "Error");
      setBusy(false);
      return;
    }

    showFlash(`Timeout: ${team === "OUR" ? "US" : "THEM"}`);
    loadGame();
    setBusy(false);
  }, [gameId, game, currentSet, busy, loadGame, showFlash]);

  const deleteHistory = useCallback(async (targetSet: number | "all") => {
    const scope = targetSet === "all" ? "ENTIRE GAME" : `Set ${targetSet}`;
    const firstConfirm = await showConfirm(`You are about to delete the history for ${scope}. This cannot be undone. Are you sure?`, "⚠️ Danger", true);
    if (!firstConfirm) return;

    const secondConfirm = await showConfirm(`Are you REALLY sure you want to reset all scores and events for ${scope}?`, "⚠️ Final Warning", true);
    if (!secondConfirm) return;

    if (!gameId || busy) return;
    setBusy(true);

    try {
      let query = supabase.from("game_events").delete().eq("game_id", gameId);
      if (targetSet !== "all") {
        query = query.eq("set_number", targetSet);
      }
      const { error: delErr } = await query;
      if (delErr) throw delErr;

      // Reset scores to 0-0
      let scoreQuery = supabase.from("set_scores").update({ our_score: 0, opponent_score: 0 }).eq("game_id", gameId);
      if (targetSet !== "all") {
        scoreQuery = scoreQuery.eq("set_number", targetSet);
      }
      const { error: scoreErr } = await scoreQuery;
      if (scoreErr) throw scoreErr;

      showFlash(`History deleted for ${scope}`);
      // Reset rotation for a clean restart
      const gameUpdate: Record<string, number> = { rotation_index: 1 };
      if (targetSet === "all") {
        gameUpdate.current_set = 1; // Go back to set 1
      } else {
        gameUpdate.current_set = targetSet; // Go back to the specific set
      }
      await supabase.from("games").update(gameUpdate).eq("id", gameId);
      setLineupConfirmed(false); // Re-prompt lineup on next 0-0
      await loadGame();
    } catch (err) {
      console.error("Delete history error:", err);
      showAlert("Failed to delete history.", "Error");
    } finally {
      setBusy(false);
    }
  }, [gameId, busy, loadGame, showFlash, showConfirm, showAlert]);

  const resetRallyFromUI = resetRally; // Alias if needed, but we'll use resetRally

  const currentScores = useMemo(() => {
    const currentSetHistory = history.filter(
      e => e.set_number === currentSet && (e.action_type === "POINT" || e.action_type === "ERROR")
    );
    const our = currentSetHistory.filter(
      e => (e.team === "OUR" && e.action_type === "POINT") || (e.team === "OPPONENT" && e.action_type === "ERROR")
    ).length;
    const opponent = currentSetHistory.filter(
      e => (e.team === "OPPONENT" && e.action_type === "POINT") || (e.team === "OUR" && e.action_type === "ERROR")
    ).length;
    return { our, opponent };
  }, [history, currentSet]);

  const isSetOver = useMemo(() => {
    const { our, opponent: opp } = currentScores;
    const isFifthSet = currentSet === 5;
    const pointsToWin = isFifthSet ? 15 : 25;
    const cap = isFifthSet ? 20 : 30;

    const reachedPoints = (our >= pointsToWin || opp >= pointsToWin);
    const winByTwo = Math.abs(our - opp) >= 2;
    const reachedCap = (our === cap || opp === cap);

    return (reachedPoints && winByTwo) || reachedCap;
  }, [currentScores, currentSet]);

  // -- Rally Flow Handlers --

  // Timer Effect
  useEffect(() => {
    if (rallyPhase !== "SUBTYPE_SELECTED") {
      setAttributionProgress(0);
      return;
    }

    setAttributionProgress(100);
    const step = 100 / 50; // 50 steps for 5 seconds (100ms each)
    const interval = setInterval(() => {
      setAttributionProgress(prev => Math.max(0, prev - step));
    }, 100);

    return () => clearInterval(interval);
  }, [rallyPhase]);

  // Determine the server player (position 1 = index 0 in courtOrder)
  const serverPlayer = useMemo(() => {
    return displayCourtOrder[5]; // index 5 in COURT_VIEW_ORDER maps to court position 1
  }, [displayCourtOrder]);

  // Step 1: Tap an outcome button
  const handleOutcome = useCallback((outcome: RallyOutcome) => {
    if (busy) return;

    // Capture timestamp immediately
    const rawTs = ytPlayerRef.current?.getCurrentTime?.() ?? null;
    const videoTs = rawTs !== null ? Math.max(0, rawTs - 10) : null;

    // Opponent outcomes commit immediately — no "How?" step needed
    if (outcome === "OPP_POINT" || outcome === "OPP_ERROR") {
      const team: "OUR" | "OPPONENT" = outcome === "OPP_POINT" ? "OPPONENT" : "OPPONENT";
      const action: "POINT" | "ERROR" = outcome === "OPP_POINT" ? "POINT" : "ERROR";
      commitRally(team, action, null, undefined, undefined, videoTs).then(() => {
        showFlash(outcome === "OPP_POINT" ? "Them +1" : "Them Error");
        resetRally();
      });
      return;
    }

    // Our outcomes proceed to the "How?" sub-type step
    // Pause video while logging
    ytPlayerRef.current?.pauseVideo?.();
    setPendingTimestamp(videoTs);
    setRallyOutcome(outcome);
    setRallyPhase("OUTCOME_SELECTED");
  }, [busy, commitRally, showFlash, resetRally]);

  // Step 2: Tap a sub-type button ("how?")
  const handleSubType = useCallback((subType: RallySubType) => {
    if (busy || !rallyOutcome) return;
    setRallySubType(subType);

    // Auto-attribute serve actions to server
    if (subType === "ACE" && serverPlayer) {
      commitRally("OUR", "POINT", serverPlayer.id, undefined, "ACE", pendingTimestamp).then(() => {
        showFlash(`Ace! -> ${serverPlayer.name}`);
        resetRally();
      });
      return;
    }
    if (subType === "SERVICE_ERROR" && serverPlayer) {
      commitRally("OUR", "ERROR", serverPlayer.id, undefined, "SERVICE_ERROR", pendingTimestamp).then(() => {
        showFlash(`S.Error -> ${serverPlayer.name}`, "error");
        resetRally();
      });
      return;
    }

    // Move to player attribution phase
    setRallyPhase("SUBTYPE_SELECTED");

    // Auto-dismiss after 5s (keep as generic point/error)
    if (autoDismissRef.current) clearTimeout(autoDismissRef.current);
    autoDismissRef.current = setTimeout(() => {
      if (!rallyOutcome) {
        resetRally();
        return;
      }
      const team = (rallyOutcome === "OUR_POINT" || rallyOutcome === "OUR_ERROR") ? "OUR" : "OPPONENT";
      const action = (rallyOutcome === "OUR_POINT" || rallyOutcome === "OPP_POINT") ? "POINT" : "ERROR";

      commitRally(team, action, null, undefined, subType ?? undefined, pendingTimestamp).then(() => {
        showFlash(`${subType || 'Point'} finalized (no player)`);
        resetRally();
      });
    }, 5000);
  }, [busy, rallyOutcome, serverPlayer, commitRally, pendingTimestamp, showFlash, resetRally]);

  // First-ball quality state (declared before attribution handler that uses it)
  const [pendingFirstBallQuality, setPendingFirstBallQuality] = useState<number | null>(null);

  // Step 3: Tap a player on the court
  const handlePlayerAttribution = useCallback((player: PlayerWithSlot | undefined) => {
    if (!player || (rallyPhase !== "SUBTYPE_SELECTED" && rallyPhase !== "OUTCOME_SELECTED")) return;
    if (autoDismissRef.current) clearTimeout(autoDismissRef.current);

    // Handle first-ball quality attribution
    if (pendingFirstBallQuality !== null) {
      commitRally("OUR", "FIRST_BALL", player.id, pendingFirstBallQuality, undefined, pendingTimestamp).then(() => {
        showFlash(`Pass Q${pendingFirstBallQuality} -> ${player.name}`);
        setPendingFirstBallQuality(null);
        resetRally();
      });
      return;
    }

    if (!rallyOutcome) return;

    const team = (rallyOutcome === "OUR_POINT" || rallyOutcome === "OUR_ERROR") ? "OUR" : "OPPONENT";
    const action = (rallyOutcome === "OUR_POINT" || rallyOutcome === "OPP_POINT") ? "POINT" : "ERROR";

    commitRally(team, action, player.id, undefined, rallySubType ?? undefined, pendingTimestamp).then(() => {
      showFlash(`${rallySubType ?? (rallyOutcome.includes("POINT") ? "Point" : "Error")} -> ${player.name}`);
      resetRally();
    });
  }, [rallyPhase, rallyOutcome, rallySubType, pendingTimestamp, pendingFirstBallQuality, commitRally, showFlash, resetRally]);


  const handleFirstBall = useCallback((quality: number) => {
    if (busy) return;

    // Capture timestamp immediately
    const rawTs = ytPlayerRef.current?.getCurrentTime?.() ?? null;
    const videoTs = rawTs !== null ? Math.max(0, rawTs - 10) : null;
    // Pause video while logging
    ytPlayerRef.current?.pauseVideo?.();
    setPendingTimestamp(videoTs);

    setPendingFirstBallQuality(quality);
    setRallyPhase("SUBTYPE_SELECTED");

    // Auto-dismiss after 5s (keep as generic first ball)
    if (autoDismissRef.current) clearTimeout(autoDismissRef.current);
    autoDismissRef.current = setTimeout(() => {
      commitRally("OUR", "FIRST_BALL", null, quality, undefined, videoTs).then(() => {
        showFlash(`Pass Q${quality} logged (no player)`);
        setPendingFirstBallQuality(null);
        resetRally();
      });
    }, 5000);
  }, [busy, commitRally, showFlash, resetRally]);

  // Helper: get court position (1-6) of a player
  const getCourtPosition = useCallback((player: PlayerWithSlot) => {
    const i = (player.slot - rotationIndex + 6) % 6;
    return i + 1;
  }, [rotationIndex]);

  // Helper: is a player in front row?
  const isFrontRow = useCallback((player: PlayerWithSlot) => {
    const pos = getCourtPosition(player);
    return (FRONT_ROW_POSITIONS as readonly number[]).includes(pos);
  }, [getCourtPosition]);


  // Arrow key seeking for video
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!ytPlayerRef.current?.seekTo || !ytPlayerRef.current?.getCurrentTime) return;
      // Don't intercept if user is typing in an input
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      const currentTime = ytPlayerRef.current.getCurrentTime();
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        ytPlayerRef.current.seekTo(currentTime + 5, true);
        showFlash('>> +5s');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        ytPlayerRef.current.seekTo(Math.max(0, currentTime - 5), true);
        showFlash('<< -5s');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showFlash]);

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-50 p-6">
        <p className="text-slate-600">Loading game...</p>
      </main>
    );
  }
  if (!game) {
    return (
      <main className="min-h-screen bg-slate-50 p-6">
        <p className="text-slate-600">Game not found.</p>
        <Link href="/" className="mt-4 block text-slate-900 underline">Back to home</Link>
      </main>
    );
  }

  // Moved functions to avoid hoisting issues
  const calculateScoreDelta = (team: "OUR" | "OPPONENT", action: "POINT" | "ERROR") => {
    const isOurPoint = (team === "OUR" && action === "POINT") || (team === "OPPONENT" && action === "ERROR");
    const isOppPoint = (team === "OPPONENT" && action === "POINT") || (team === "OUR" && action === "ERROR");
    return { our: isOurPoint ? 1 : 0, opp: isOppPoint ? 1 : 0 };
  };


  const saveEventEdit = async (original: GameEvent, newTeam: "OUR" | "OPPONENT", newAction: "POINT" | "ERROR" | "FIRST_BALL" | "TIMEOUT", newPlayerId: string | null, newSubType: string | null) => {
    setBusy(true);

    let oldOur = 0, oldOpp = 0;
    if (original.action_type === "POINT" || original.action_type === "ERROR") {
      const d = calculateScoreDelta(original.team, original.action_type);
      oldOur = d.our;
      oldOpp = d.opp;
    }

    let newOur = 0, newOpp = 0;
    if (newAction === "POINT" || newAction === "ERROR") {
      const d = calculateScoreDelta(newTeam, newAction);
      newOur = d.our;
      newOpp = d.opp;
    }

    const { error } = await supabase.from("game_events").update({
      team: newTeam,
      action_type: newAction,
      player_id: newPlayerId,
      sub_type: newSubType
    }).eq("id", original.id);

    if (error) {
      showAlert("Error updating event", "Error");
      setBusy(false);
      return;
    }

    const deltaOur = newOur - oldOur;
    const deltaOpp = newOpp - oldOpp;

    if (deltaOur !== 0 || deltaOpp !== 0) {
      const { data: s } = await supabase.from("set_scores").select("*").eq("game_id", gameId).eq("set_number", original.set_number).single();
      if (s) {
        await supabase.from("set_scores").update({
          our_score: Math.max(0, s.our_score + deltaOur),
          opponent_score: Math.max(0, s.opponent_score + deltaOpp)
        }).eq("id", s.id);
      }
    }

    setEditingEvent(null);
    await loadGame();
    setBusy(false);
  };

  const handleCourtClick = async (player: PlayerWithSlot | undefined) => {
    if (!player) return;

    if (selectedBenchPlayer) {
      const benchP = editorBench.find(b => b.id === selectedBenchPlayer);
      if (benchP) {
        const pos1 = (player.position || "").toLowerCase();
        const pos2 = (benchP.position || "").toLowerCase();

        const isMatch = pos1 === pos2;
        const isSpecialist = pos2 === "libero" || pos2 === "ds";

        if (!isMatch && !isSpecialist) {
          if (!(await showConfirm(`Position mismatch: ${player.name} (${pos1}) vs ${benchP.name} (${pos2}).\nAre you sure you want to sub?`, "Position Mismatch"))) {
            return;
          }
        }

        if (await showConfirm(`Sub ${player.name} OUT, ${benchP.name} IN?`, "Substitution")) {
          // Check for Libero/DS Sub Warning
          if (isSpecialist) {
            showAlert("Note: Libero replacements for Middles in the back row are automatic.\nOnly proceed if this is a permanent lineup change.", "Libero Info");
          }
          await substitute(player.slot, benchP.id);
          setSelectedBenchPlayer(null);
        }
      }
      return;
    }

    if (selectedCourtPlayer === null) {
      setSelectedCourtPlayer(player.id);
    } else {
      if (selectedCourtPlayer === player.id) {
        setSelectedCourtPlayer(null);
      } else {
        const player1 = playersInRotation.find(p => p.id === selectedCourtPlayer);
        const player2 = player;
        if (player1 && player2) {
          if (await showConfirm(`Swap positions: ${player1.name} ↔ ${player2.name}?`, "Swap Players")) {
            setBusy(true);
            const { error: e1 } = await supabase.from("game_players").update({ player_id: player2.id }).eq("game_id", gameId).eq("slot", player1.slot);
            const { error: e2 } = await supabase.from("game_players").update({ player_id: player1.id }).eq("game_id", gameId).eq("slot", player2.slot);

            if (e1 || e2) {
              showAlert("Error swapping players", "Error");
              console.error(e1, e2);
            }

            await loadGame();
            setBusy(false);
            setSelectedCourtPlayer(null);
          }
        }
      }
    }
  };

  return (
    <main className="h-screen bg-slate-950 flex flex-col overflow-hidden" style={{ fontFamily: "'Inter', system-ui, sans-serif" }}>
      {/* // -- Confirm Flash Toast -- */}
      {confirmFlash && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] animate-bounce">
          <div className={`${confirmFlash.type === "error" ? "bg-rose-600" : "bg-emerald-500"} text-white px-5 py-2.5 rounded-xl shadow-2xl text-sm font-semibold tracking-wide`}>
            {confirmFlash.msg}
          </div>
        </div>
      )}

      {/* // -- Global Navigation Header (Breadcrumbs) -- */}
      <div className="px-4 py-2 bg-slate-950 border-b border-slate-900 flex items-center gap-2 text-xs font-semibold tracking-wide flex-shrink-0">
        <Link href="/" className="text-slate-500 hover:text-white transition-colors">Dashboard</Link>
        <span className="text-slate-700">/</span>
        {game?.season_id ? (
          <span className="text-slate-500">{teamName || "Season"}</span>
        ) : (
          <span className="text-slate-500">Season</span>
        )}
        <span className="text-slate-700">/</span>
        <span className="text-white">Match vs {game?.opponent_name}</span>
      </div>

      {/* // -- Score Bar (top, always visible) -- */}
      <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex-shrink-0">
        <div className="flex items-center gap-4">
          {/* Score */}
          <div className="flex items-center gap-2">
            <span className="text-3xl font-black text-white tabular-nums">{currentScores.our}</span>
            <span className="text-slate-600 text-lg">-</span>
            <span className="text-3xl font-black text-white tabular-nums">{currentScores.opponent}</span>
          </div>
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-slate-200 uppercase tracking-tight">
                {teamName || "Our Team"} vs {game.opponent_name}
              </span>
              {game.game_type && game.game_type !== "SEASON_MATCH" && (
                <span className={`px-1.5 py-0.5 rounded text-[8px] font-black uppercase tracking-tighter ${game.game_type === "TRAINING" ? "bg-amber-500/10 text-amber-500 border border-amber-500/20" : "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                  }`}>
                  {game.game_type}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className={`text-[10px] font-bold ${
                isWeServing === null ? "text-rose-400 animate-pulse" :
                isWeServing ? "text-emerald-400" : "text-amber-400"
              }`}>
                {isWeServing === null ? "⚠ Serve Not Set" : isWeServing ? "* We Serve" : "* They Serve"}
              </span>
              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">• Set {currentSet}</span>
            </div>
          </div>
          {/* Redundant Set scores summary removed as per request */}
        </div>
        {/* Controls */}
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 ml-2">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-tighter">TO</span>
            <div className="flex gap-1">
              {[1, 2].map(i => (
                <div key={i} className={`w-2 h-2 rounded-full border ${i <= timeouts.our ? "bg-emerald-500 border-emerald-400" : "border-slate-700"}`} />
              ))}
            </div>
            <button onClick={() => addTimeout("OUR")} disabled={busy || timeouts.our >= 2}
              className="ml-1 rounded-md bg-slate-800 px-1.5 py-0.5 text-[8px] font-black text-slate-400 hover:bg-slate-700 disabled:opacity-40">
              +
            </button>
          </div>
          <div className="flex items-center gap-1.5 ">
            <div className="flex gap-1">
              {[1, 2].map(i => (
                <div key={i} className={`w-2 h-2 rounded-full border ${i <= timeouts.opponent ? "bg-amber-500 border-amber-400" : "border-slate-700"}`} />
              ))}
            </div>
            <button onClick={() => addTimeout("OPPONENT")} disabled={busy || timeouts.opponent >= 2}
              className="mr-1 rounded-md bg-slate-800 px-1.5 py-0.5 text-[8px] font-black text-slate-400 hover:bg-slate-700 disabled:opacity-40">
              +
            </button>
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-tighter">THEM</span>
          </div>
          <button onClick={manualRotate} disabled={busy}
            className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-400 hover:bg-slate-700 disabled:opacity-40">
            Rotate
          </button>
          <button onClick={undoLastEvent} disabled={busy}
            className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-400 hover:bg-amber-500/20 disabled:opacity-40">
            Undo
          </button>
          <button onClick={() => setEditing(!editing)}
            className="rounded border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-300 hover:bg-slate-700">
            {editing ? "Close" : "Edit"}
          </button>
          <button onClick={exportToCSV} disabled={busy || history.length === 0}
            className="rounded border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-400 hover:bg-emerald-500/20 transition-colors disabled:opacity-40">
            Export CSV
          </button>
          <Link href={`/stats/${gameId}`} className="flex items-center gap-2 rounded border border-blue-500/30 bg-blue-500/10 px-4 py-1.5 text-xs font-bold text-blue-400 hover:bg-blue-500/20 transition-colors">
            Analysis
            <svg xmlns="http://www.w3.org/2000/svg" className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M12.293 5.293a1 1 0 011.414 0l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414-1.414L14.586 11H3a1 1 0 110-2h11.586l-2.293-2.293a1 1 0 010-1.414z" clipRule="evenodd" />
            </svg>
          </Link>
        </div>
      </div>

      {/* // -- Edit Panel (collapsible) -- */}
      {editing && (
        <div className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex-shrink-0">
          <h3 className="font-semibold text-white text-sm mb-2">Edit game</h3>
          <div className="flex flex-wrap gap-2 items-end">
            <input type="text" placeholder="Opponent" value={editOpponent} onChange={(e) => setEditOpponent(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-sm text-white" />
            <input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-sm text-white" />
            <select value={editBestOf} onChange={(e) => setEditBestOf(Number(e.target.value) as 3 | 5)} className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-sm text-white">
              <option value={3}>Best of 3</option>
              <option value={5}>Best of 5</option>
            </select>
            <input type="url" placeholder="YouTube URL" value={editYoutubeUrl} onChange={(e) => setEditYoutubeUrl(e.target.value)} className="flex-1 min-w-[200px] rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-sm text-white" />
            <div className="w-full mt-2 border-t border-slate-800 pt-2">
              <h4 className="text-xs font-medium text-slate-400 mb-1">Set Scores & Videos</h4>
              {setScores.map(s => (
                <div key={s.id} className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="text-xs text-slate-500 w-8">S{s.set_number}</span>
                  <input type="number" className="w-14 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-white" value={s.our_score} onChange={(e) => { const val = Number(e.target.value); setSetScores(prev => prev.map(x => x.id === s.id ? { ...x, our_score: val } : x)); }} />
                  <span className="text-xs text-slate-600">-</span>
                  <input type="number" className="w-14 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-white" value={s.opponent_score} onChange={(e) => { const val = Number(e.target.value); setSetScores(prev => prev.map(x => x.id === s.id ? { ...x, opponent_score: val } : x)); }} />
                  <input type="url" placeholder="Set video URL" value={s.youtube_url ?? ""} onChange={(e) => { const val = e.target.value; setSetScores(prev => prev.map(x => x.id === s.id ? { ...x, youtube_url: val || null } : x)); }} className="flex-1 min-w-[160px] rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-white" />
                </div>
              ))}
            </div>
            <div className="w-full mt-4 p-4 rounded-xl bg-red-950/20 border border-red-900/30">
              <h3 className="text-xs font-black text-red-400 uppercase tracking-widest flex items-center gap-2 mb-2">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
                Danger Zone: Reset History
              </h3>
              <div className="flex flex-wrap gap-2">
                {[1, 2, 3, 4, 5].map(s => (
                  <button
                    key={s}
                    onClick={() => deleteHistory(s)}
                    disabled={busy}
                    className="flex-1 min-w-[90px] rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[10px] font-bold text-red-400 hover:bg-red-500/20 disabled:opacity-40 transition-colors"
                  >
                    Reset Set {s}
                  </button>
                ))}
                <button
                  onClick={() => deleteHistory("all")}
                  disabled={busy}
                  className="w-full rounded-lg bg-red-600 px-4 py-2 text-xs font-black text-white hover:bg-red-700 disabled:opacity-40 transition-shadow shadow-lg shadow-red-900/20"
                >
                  RESET ENTIRE MATCH HISTORY
                </button>
              </div>
            </div>

            <div className="w-full flex justify-end gap-3 pt-4 border-t border-slate-800">
              <button onClick={saveGameEdit} disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60">Save Changes</button>
              <button onClick={() => setEditing(false)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm font-bold text-slate-400 hover:bg-slate-800">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* // -- Set/Match Controls -- */}
      {(() => {
        // A set is won if a team has reached 25 (or 15 for 5th set) AND leads by 2, or reaches the cap
        // Use currentScores (derived from history) for the current set to avoid DB sync lag
        const setWonByUs = (ourScore: number, oppScore: number, setNum: number) => {
          const isFifthSet = setNum === 5;
          const pointsToWin = isFifthSet ? 15 : 25;
          const cap = isFifthSet ? 20 : 30;
          return (ourScore >= pointsToWin && ourScore - oppScore >= 2) || ourScore === cap;
        };
        const setWonByOpp = (ourScore: number, oppScore: number, setNum: number) => {
          const isFifthSet = setNum === 5;
          const pointsToWin = isFifthSet ? 15 : 25;
          const cap = isFifthSet ? 20 : 30;
          return (oppScore >= pointsToWin && oppScore - ourScore >= 2) || oppScore === cap;
        };

        const winsOur = setScores.reduce((a, s) => {
          // For the current set, use live currentScores to avoid DB lag
          const our = s.set_number === currentSet ? currentScores.our : s.our_score;
          const opp = s.set_number === currentSet ? currentScores.opponent : s.opponent_score;
          return a + (setWonByUs(our, opp, s.set_number) ? 1 : 0);
        }, 0);

        const winsOpp = setScores.reduce((a, s) => {
          const our = s.set_number === currentSet ? currentScores.our : s.our_score;
          const opp = s.set_number === currentSet ? currentScores.opponent : s.opponent_score;
          return a + (setWonByOpp(our, opp, s.set_number) ? 1 : 0);
        }, 0);

        const setsToWin = Math.ceil(game.best_of_sets / 2);
        const isMatchOver = winsOur >= setsToWin || winsOpp >= setsToWin;
        if (isMatchOver) return (
          <div className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center gap-3 flex-shrink-0">
            <span className={`rounded-xl px-4 py-2 text-sm font-bold ${winsOur > winsOpp ? "bg-emerald-600 text-white" : "bg-slate-700 text-slate-300"}`}>{winsOur > winsOpp ? " Victory!" : "Match Over"}</span>
            <span className="text-xs text-slate-400 font-medium">{winsOur} – {winsOpp} sets</span>
            <Link href="/" className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs text-white hover:bg-slate-600">Exit</Link>
          </div>
        );
        if (isSetOver) return (
          <div className="bg-slate-900 border-b border-slate-800 px-4 py-2 flex items-center gap-3 flex-shrink-0">
            <span className="text-sm font-bold text-amber-400 animate-pulse">Set {currentSet} complete!</span>
            <button onClick={async () => {
              if (await showConfirm(`Start Set ${currentSet + 1}?`, "Next Set")) {
                setBusy(true);
                const n = currentSet + 1;
                await supabase.from("set_scores").insert({ game_id: gameId, set_number: n, our_score: 0, opponent_score: 0 });
                // Reset rotation_index and clear serving_team — user must pick again for the new set
                await supabase.from("games").update({ current_set: n, rotation_index: 1, serving_team: null }).eq("id", gameId);
                setLineupConfirmed(false);
                window.location.reload();
              }
            }} disabled={busy}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60 animate-pulse">
              Start Set {currentSet + 1}
            </button>
          </div>
        );
        return null;
      })()}

      {/* // -- Main Content -- */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-0 relative">
        {/* Lineup Prompt Overlay for 0-0 */}
        {currentScores.our === 0 && currentScores.opponent === 0 && !editingRotation && !editing && !lineupConfirmed && (
          <div className="absolute inset-0 z-[40] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-6 text-center">
            <div className="max-w-md bg-slate-900 border border-slate-800 p-8 rounded-2xl shadow-2xl">
              <div className="w-16 h-16 bg-blue-600/20 text-blue-500 rounded-full flex items-center justify-center mx-auto mb-6">
                <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
              </div>
              <h2 className="text-xl font-black text-white mb-2">Ready to Start?</h2>
              <p className="text-slate-400 text-sm mb-6 leading-relaxed">
                The score is 0-0. Please set your starting lineup and rotation before you begin tracking the match.
              </p>
              <button
                onClick={() => setEditingRotation(true)}
                className="w-full rounded-xl bg-blue-600 py-4 text-sm font-black text-white hover:bg-blue-700 transition-transform hover:scale-[1.02] active:scale-[0.98] shadow-lg shadow-blue-900/40"
              >
                {playersInRotation.length >= 6 ? "Adjust Lineup" : "Set Starting Lineup"}
              </button>
              {/* Skip is only available once the lineup is full AND serving team is chosen */}
              {playersInRotation.length >= 6 && (
                isWeServing === null ? (
                  <p className="w-full mt-3 text-xs font-bold text-amber-400 py-2">
                    ⚠️ You must choose who serves first before starting. Open "Adjust Lineup" to set this.
                  </p>
                ) : (
                  <button
                    onClick={() => setLineupConfirmed(true)}
                    className="w-full mt-3 rounded-xl border border-slate-700 py-3 text-sm font-bold text-slate-400 hover:bg-slate-800 transition-colors"
                  >
                    Skip — Keep Current Lineup
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {/* LEFT: Video & History */}
        <div className="flex-[0.6] min-h-0 flex flex-col p-3 gap-3">
          {effectiveYoutubeUrl && extractYouTubeVideoId(effectiveYoutubeUrl) && (
            <div className="flex-shrink-0">
              <button onClick={() => setVideoCollapsed(!videoCollapsed)} className="w-full flex items-center justify-between px-3 py-1.5 rounded-t-xl bg-slate-800 text-xs text-slate-400 hover:bg-slate-700">
                <span>Video</span>
                <span>{videoCollapsed ? "▶ Show" : "▼ Hide"}</span>
              </button>
              <div
                ref={ytContainerRef}
                className={`w-full relative bg-black rounded-b-xl overflow-hidden ${videoCollapsed ? "hidden" : ""}`}
                style={{ aspectRatio: "16 / 9" }}
              />
            </div>
          )}

          {/* History */}
          {/* History Toggle */}
          {/* Note: In order to stick nicely, the button and the content are separate. When history is visible, we eliminate the gap to make it look like one container. */}
          <div className="flex-1 min-h-0 flex flex-col pt-2 border-t border-slate-800">
            <button onClick={() => setHistoryVisible(!historyVisible)} className={`w-full flex-shrink-0 flex items-center justify-between px-3 py-1.5 bg-slate-800 text-xs text-slate-400 hover:bg-slate-700 transition-all ${historyVisible ? 'rounded-t-xl' : 'rounded-xl'}`}>
              <span className="font-bold">History</span>
              <span>{historyVisible ? "▼ Hide" : "▶ Show"}</span>
            </button>

            {/* History Content */}
            <div className={`flex-1 min-h-0 overflow-y-auto rounded-b-xl border border-slate-800 bg-slate-900 border-t-0 shadow-lg ${!historyVisible ? 'hidden' : ''}`}>
              <div className="px-3 py-2 border-b border-slate-800 flex justify-between items-center sticky top-0 bg-slate-900 z-10 shadow-sm">
                <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-500">History Log</h3>
                <select className="text-[10px] bg-transparent font-medium text-slate-500 border-none outline-none cursor-pointer" value={historySetFilter} onChange={(e) => setHistorySetFilter(e.target.value === "all" ? "all" : parseInt(e.target.value))}>
                  <option value="all">All Sets</option>
                  {setScores.map(s => <option key={s.set_number} value={s.set_number}>Set {s.set_number}</option>)}
                </select>
              </div>
              <div className="divide-y divide-slate-800/50">
                {history.filter(ev => historySetFilter === "all" || ev.set_number === historySetFilter).map((ev) => {
                  const player = allPlayers.find(p => p.id === ev.player_id);
                  const isPoint = ev.action_type === "POINT";
                  const isError = ev.action_type === "ERROR";
                  const isSub = (ev.action_type as any) === "SUBSTITUTION";
                  const isTimeout = (ev.action_type as any) === "TIMEOUT";

                  return (
                    <div key={ev.id} className="p-3 flex items-start gap-3 hover:bg-slate-800/30 transition-colors group">
                      <div className="flex-shrink-0 mt-0.5">
                        {isPoint ? <div className="w-5 h-5 rounded-full bg-emerald-500/20 text-emerald-500 flex items-center justify-center font-bold text-xs">+</div> :
                          isError ? <div className="w-5 h-5 rounded-full bg-rose-500/20 text-rose-500 flex items-center justify-center font-bold text-xs">-</div> :
                            isSub ? <div className="w-5 h-5 rounded-full bg-blue-500/20 text-blue-500 flex items-center justify-center font-bold text-xs">↕</div> :
                              isTimeout ? <div className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-500 flex items-center justify-center font-bold text-xs">T</div> :
                                <div className="w-5 h-5 rounded-full bg-slate-700 flex items-center justify-center font-bold text-xs" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-sm font-bold truncate ${ev.team === "OUR" ? "text-blue-400" : "text-rose-400"}`}>
                            {ev.team === "OUR" ? "US" : "THEM"} {ev.action_type}
                          </span>
                          <span className="text-[10px] text-slate-500 font-medium whitespace-nowrap">
                            Set {ev.set_number}
                          </span>
                        </div>
                        {isSub ? (
                          <div className="text-xs text-slate-300 mt-1 flex flex-col gap-0.5">
                            <span className="font-bold text-emerald-400">IN: {player?.name || 'Unknown'}</span>
                            <span className="font-bold text-rose-400">OUT: {allPlayers.find(p => p.id === ev.sub_type)?.name || 'Unknown'}</span>
                          </div>
                        ) : isTimeout ? (
                          <div className="text-xs text-slate-300 mt-1">
                            Timeout Called
                          </div>
                        ) : (
                          <div className="text-xs text-slate-300 mt-1">
                            {player?.name ? <span className="font-semibold text-white">{player.name}</span> : "Team Error"}
                            {ev.sub_type && <span className="text-slate-400 ml-1">({ev.sub_type})</span>}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                        {ev.video_timestamp != null && (
                          <button onClick={() => { if (ytPlayerRef.current?.seekTo) ytPlayerRef.current.seekTo(ev.video_timestamp as number, true); }}
                            className="text-[10px] font-mono text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 px-1.5 py-0.5 rounded transition-all shadow-sm">
                            ▶ {formatTimestamp(ev.video_timestamp as number)}
                          </button>
                        )}
                        {ev.id === history[0]?.id && !isSub && !isTimeout && (
                          <button onClick={undoLastEvent}
                            className="text-[10px] font-bold text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 px-1.5 py-0.5 rounded transition-all shadow-sm">
                            Undo Last
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT: Court View (Primary) */}
        <div className="flex-1 min-h-0 flex flex-col p-3 gap-3">
          {/* Court */}
          <div className={`flex-1 min-h-0 rounded-2xl ${editingRotation ? 'bg-gradient-to-b from-blue-950/40 to-slate-900 border-2 border-blue-800/50' : 'bg-gradient-to-b from-orange-950/30 to-slate-900 border border-orange-900/30'} p-4 flex flex-col`}>
            {editingRotation ? (
              <>
                {/* Edit mode header */}
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <p className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-blue-400">Set Starting Lineup</p>
                    <p className="text-[9px] text-slate-500 mt-0.5">Tap a position → pick a player below</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-slate-500">{playersInRotation.length}/6</span>
                    <button onClick={async () => { 
                      const validationError = validateCourtLineup(playersInRotation);
                      if (validationError) {
                        showAlert(validationError, "Invalid Starting Lineup");
                        return;
                      }
                      if (game.serving_team !== "OUR" && game.serving_team !== "OPPONENT") {
                        showAlert("Please choose who serves first (\"We Serve\" or \"They Serve\") before confirming the lineup.", "Serving Team Required");
                        return;
                      }
                      setBusy(true); 
                      await supabase.from("games").update({ rotation_index: 1 }).eq("id", gameId); 
                      await loadGame(); 
                      setEditingRotation(false); 
                      setEditingSlot(null); 
                      setLineupConfirmed(true); 
                      setBusy(false); 
                    }} disabled={busy}
                      className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-60 transition-colors">
                      Done
                    </button>
                  </div>
                </div>
                {/* Who serves toggle */}
                <div className="flex gap-2 mb-3">
                  <button onClick={async () => { setBusy(true); await supabase.from("games").update({ serving_team: "OUR" }).eq("id", gameId); await loadGame(); setBusy(false); }}
                    className={`flex-1 rounded-lg border px-2 py-1.5 text-[10px] font-bold transition-colors ${game.serving_team !== "OPPONENT" ? "bg-emerald-600/80 text-white border-emerald-600" : "bg-slate-800/60 text-slate-500 border-slate-700 hover:bg-slate-700"}`}>
                    We Serve
                  </button>
                  <button onClick={async () => { setBusy(true); await supabase.from("games").update({ serving_team: "OPPONENT" }).eq("id", gameId); await loadGame(); setBusy(false); }}
                    className={`flex-1 rounded-lg border px-2 py-1.5 text-[10px] font-bold transition-colors ${game.serving_team === "OPPONENT" ? "bg-slate-600/80 text-white border-slate-500" : "bg-slate-800/60 text-slate-500 border-slate-700 hover:bg-slate-700"}`}>
                    They Serve
                  </button>
                </div>
                <p className="mb-1 text-center text-[9px] font-extrabold uppercase tracking-[0.3em] text-blue-500/50">NET</p>
                {/* Editable court grid */}
                <div className="flex-1 grid grid-cols-3 grid-rows-2 gap-2">
                  {COURT_VIEW_ORDER.map((courtIdx, gridIdx) => {
                    const slotNum = ((rotationIndex - 1 + courtIdx) % 6) + 1;
                    const player = playersInRotation.find(p => p.slot === slotNum);
                    const isSelected = editingSlot === slotNum;
                    const posLabels = ['4 LF', '3 MF', '2 RF', '5 LB', '6 MB', '1 RB'];
                    const isServerSlot = gridIdx === 5;

                    return (
                      <button
                        key={gridIdx}
                        onClick={() => setEditingSlot(isSelected ? null : slotNum)}
                        className={`
                          relative rounded-xl flex flex-col items-center justify-center py-2 px-2 text-center
                          transition-all duration-200 cursor-pointer select-none
                          ${isSelected
                            ? "bg-blue-600/30 border-2 border-blue-400 shadow-[0_0_20px_rgba(59,130,246,0.3)] scale-[1.02]"
                            : player
                              ? "bg-slate-800/80 border border-slate-600 hover:border-blue-500/50 hover:bg-slate-700/80"
                              : "bg-slate-800/30 border-2 border-dashed border-slate-700 hover:border-blue-500/50"
                          }
                        `}
                        style={{ minHeight: "65px" }}
                      >
                        <div className="absolute top-1 left-2 text-[8px] font-bold text-slate-600">{posLabels[gridIdx]}</div>
                        {isServerSlot && <div className="absolute top-1 right-2 text-[8px] font-black text-emerald-500">SRV</div>}
                        {player ? (
                          <>
                            <div className="font-bold text-white text-sm leading-tight truncate w-full">{player.name}</div>
                            <div className="text-[10px] text-slate-400">#{player.jersey_number}</div>
                            {player.position && <div className="text-[8px] font-semibold text-blue-400/80 uppercase">{player.position}</div>}
                          </>
                        ) : (
                          <div className="text-[10px] text-slate-500 font-medium">Tap to assign</div>
                        )}
                        {isSelected && <div className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-2 h-2 bg-blue-400 rotate-45" />}
                      </button>
                    );
                  })}
                </div>
                {/* Designated Libero Picker */}
                <div className="mt-3 flex items-center gap-2">
                  <div className="w-6 h-6 rounded-full bg-purple-900/50 border border-purple-500 flex items-center justify-center text-[9px] font-bold text-purple-400 flex-shrink-0">L</div>
                  <select className="flex-1 rounded-lg border border-purple-700/50 px-2 py-1 text-[11px] text-white bg-slate-800/80" value={designatedLibero?.id ?? ""}
                    onChange={(e) => {
                      const liberoId = e.target.value;
                      if (liberoId) {
                        const player = allPlayers.find(p => p.id === liberoId) || null;
                        setDesignatedLibero(player);
                        localStorage.setItem(`libero_${gameId}`, liberoId);
                      } else {
                        setDesignatedLibero(null);
                        localStorage.removeItem(`libero_${gameId}`);
                      }
                    }}>
                    <option value="">-- no libero --</option>
                    {allPlayers.filter(p => isLiberoPosition(p.position)).map(p => (
                      <option key={p.id} value={p.id}>#{p.jersey_number} {p.name}</option>
                    ))}
                  </select>
                </div>
              </>
            ) : (
              <>
                {/* Normal game court view */}
                <p className="mb-2 text-center text-[10px] font-extrabold uppercase tracking-[0.3em] text-orange-500/70">NET</p>
                <div className="flex-1 grid grid-cols-3 grid-rows-2 gap-2">
                  {[0, 1, 2, 3, 4, 5].map(idx => {
                    const player = displayCourtOrder[idx];
                    if (!player) return <div key={`empty-${idx}`} className="rounded-xl bg-slate-800/50 flex items-center justify-center text-slate-600 text-xs">Empty</div>;
                    const front = isFrontRow(player);
                    const isServer = idx === 5 && isWeServing === true;
                    const isAttributionPhase = rallyPhase === "SUBTYPE_SELECTED" || rallyPhase === "OUTCOME_SELECTED";
                    const isAllowedForBlock = rallySubType === "BLOCK" ? front : true;
                    const highlight = isAttributionPhase && isAllowedForBlock;
                    const isVisualSub = player.id !== playersInRotation.find(p => p.slot === player.slot)?.id;

                    return (
                      <motion.button
                        layout
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ type: "spring", stiffness: 300, damping: 25, mass: 0.8 }}
                          key={player.id}
                          onClick={() => {
                            if (isAttributionPhase) {
                              handlePlayerAttribution(player);
                            } else if (rallyPhase === "IDLE") {
                              const isVisualLibero = player.id === designatedLibero?.id;
                              // Pause video for any substitution (same as rally logging)
                              ytPlayerRef.current?.pauseVideo?.();
                              if (isVisualLibero) {
                                // Libero-swap mode: only show other liberos in bench
                                setIsLiberoSubMode(true);
                              } else {
                                setIsLiberoSubMode(false);
                              }
                              setSelectedSubSlot(player.slot);
                              setRallyPhase("SUBSTITUTION_SELECTED");
                            }
                          }}
                          className={`
                            relative rounded-xl flex flex-col items-center justify-center py-3 px-2 text-center
                            transition-colors duration-300 cursor-pointer select-none
                            ${highlight
                              ? "bg-gradient-to-br from-emerald-600/40 to-emerald-800/40 border-2 border-emerald-400 shadow-[0_0_20px_rgba(52,211,153,0.3)] backdrop-blur-md"
                              : isAttributionPhase
                                ? "bg-slate-800/60 border border-slate-700 opacity-60 hover:opacity-80 backdrop-blur-sm"
                                : rallyPhase === "SUBSTITUTION_SELECTED" && selectedSubSlot === player.slot
                                  ? "bg-blue-600/90 border-2 border-blue-400 shadow-[0_0_20px_rgba(59,130,246,0.4)] backdrop-blur-md"
                                  : isVisualSub
                                    ? "bg-gradient-to-br from-purple-900/60 to-slate-800/80 border-2 border-purple-500/50 hover:border-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.3)] backdrop-blur-md"
                                    : "bg-gradient-to-br from-orange-900/40 to-slate-800/60 border border-orange-800/40 hover:border-orange-600/60 hover:from-orange-800/50 backdrop-blur-md shadow-lg"
                            }
                          `}
                          style={{ minHeight: "70px" }}
                        >
                          <div className="font-bold text-white text-sm leading-tight truncate w-full">{player.name}</div>
                          <div className="text-xs text-slate-300 mt-0.5">#{player.jersey_number}</div>
                          {player.position && (
                            <div className="text-[9px] font-semibold text-orange-400/80 uppercase mt-0.5">{player.position}</div>
                          )}
                          {isServer && <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} className="text-[9px] font-black text-emerald-400 mt-0.5">* SRV</motion.div>}
                          {front && <div className="absolute top-1 right-1.5 w-1.5 h-1.5 rounded-full bg-orange-500 shadow-[0_0_8px_rgba(249,115,22,0.8)]" />}
                          {isAttributionPhase && (
                            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 rounded-xl flex items-center justify-center bg-black/40 backdrop-blur-[2px]">
                              <span className="text-[10px] font-bold text-white/90 tracking-widest">TAP</span>
                            </motion.div>
                          )}
                        </motion.button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          {rallyPhase === "SUBTYPE_SELECTED" && (
            <p className="text-center text-xs text-emerald-400/80 mt-2 animate-pulse">
              Tap a player to attribute — auto-logging in 5s...
            </p>
          )}
        </div>
      </div>


      {/* First-Ball Quality Row (only when they serve and serve state is known) */}
      {isWeServing === false && rallyPhase === "IDLE" && (
        <div className="px-4 py-2 bg-slate-900 border-t border-slate-800 flex items-center gap-3 flex-shrink-0">
          <span className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Serve Receive</span>
          <div className="flex gap-2">
            {[1, 2, 3].map(q => (
              <button key={q} onClick={() => handleFirstBall(q)} disabled={busy}
                className={`rounded-xl px-4 py-2 text-sm font-bold transition-all disabled:opacity-40 ${q === 1 ? "bg-rose-600/20 text-rose-400 border border-rose-600/30 hover:bg-rose-600/30" :
                  q === 2 ? "bg-amber-600/20 text-amber-400 border border-amber-600/30 hover:bg-amber-600/30" :
                    "bg-emerald-600/20 text-emerald-400 border border-emerald-600/30 hover:bg-emerald-600/30"
                  }`}
                style={{ minHeight: "44px" }}>
                Q{q} {q === 1 ? "Poor" : q === 2 ? "OK" : "Perfect"}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Action Bar (bottom, fixed position) */}
      <div className="px-4 py-3 bg-gradient-to-t from-slate-950 to-slate-900 border-t border-slate-800 flex-shrink-0">
        {/* IDLE: 4 outcome buttons */}
        {rallyPhase === "IDLE" && (
          <div className="flex gap-3">
            <motion.button whileTap={{ scale: 0.95 }} onClick={() => handleOutcome("OUR_POINT")} disabled={busy}
              className="flex-1 rounded-2xl bg-gradient-to-br from-emerald-600/90 to-emerald-700/90 text-white font-bold text-base py-4 hover:from-emerald-500 hover:to-emerald-600 border border-emerald-500/30 backdrop-blur-md transition-all shadow-lg shadow-emerald-900/30 disabled:opacity-40"
              style={{ minHeight: "56px" }}>
              US +
            </motion.button>
            <motion.button whileTap={{ scale: 0.95 }} onClick={() => handleOutcome("OPP_POINT")} disabled={busy}
              className="flex-1 rounded-2xl bg-gradient-to-br from-emerald-600/90 to-emerald-700/90 text-white font-bold text-base py-4 hover:from-emerald-500 hover:to-emerald-600 border border-emerald-500/30 backdrop-blur-md transition-all shadow-lg shadow-emerald-900/30 disabled:opacity-40"
              style={{ minHeight: "56px" }}>
              THEM +
            </motion.button>
            <motion.button whileTap={{ scale: 0.95 }} onClick={() => handleOutcome("OPP_ERROR")} disabled={busy}
              className="flex-1 rounded-2xl bg-gradient-to-br from-rose-600/90 to-rose-700/90 text-white font-bold text-base py-4 hover:from-rose-500 hover:to-rose-600 border border-rose-500/30 backdrop-blur-md transition-all shadow-lg shadow-rose-900/30 disabled:opacity-40"
              style={{ minHeight: "56px" }}>
              THEM -
            </motion.button>
            <motion.button whileTap={{ scale: 0.95 }} onClick={() => handleOutcome("OUR_ERROR")} disabled={busy}
              className="flex-1 rounded-2xl bg-gradient-to-br from-rose-600/90 to-rose-700/90 text-white font-bold text-base py-4 hover:from-rose-500 hover:to-rose-600 border border-rose-500/30 backdrop-blur-md transition-all shadow-lg shadow-rose-900/30 disabled:opacity-40"
              style={{ minHeight: "56px" }}>
              US -
            </motion.button>
          </div>
        )}

        {/* OUTCOME_SELECTED: Sub-type buttons */}
        {rallyPhase === "OUTCOME_SELECTED" && (
          <div className="flex gap-3 items-center">
            <span className="text-xs text-slate-500 font-bold uppercase">How?</span>
            {rallyOutcome === "OUR_POINT" && (
              <>
                <button onClick={() => handleSubType("KILL")} disabled={busy}
                  className="flex-1 rounded-2xl bg-emerald-700 text-white font-bold text-sm py-3 hover:bg-emerald-600 active:scale-95 transition-all disabled:opacity-40" style={{ minHeight: "48px" }}>
                  Kill
                </button>
                {isWeServing === true && (
                  <button onClick={() => handleSubType("ACE")} disabled={busy}
                    className="flex-1 rounded-2xl bg-emerald-800 text-white font-bold text-sm py-3 hover:bg-emerald-700 active:scale-95 transition-all disabled:opacity-40" style={{ minHeight: "48px" }}>
                    Ace
                  </button>
                )}
                <button onClick={() => handleSubType("BLOCK")} disabled={busy}
                  className="flex-1 rounded-2xl bg-emerald-900 text-white font-bold text-sm py-3 hover:bg-emerald-800 active:scale-95 transition-all disabled:opacity-40" style={{ minHeight: "48px" }}>
                  Block
                </button>
              </>
            )}
            {rallyOutcome === "OUR_ERROR" && (
              <>
                <button onClick={() => handleSubType("ATTACK_ERROR")} disabled={busy}
                  className="flex-1 rounded-2xl bg-rose-700 text-white font-bold text-sm py-3 hover:bg-rose-600 active:scale-95 transition-all disabled:opacity-40" style={{ minHeight: "48px" }}>
                  Att. Error
                </button>
                {isWeServing === true && (
                  <button onClick={() => handleSubType("SERVICE_ERROR")} disabled={busy}
                    className="flex-1 rounded-2xl bg-rose-800 text-white font-bold text-sm py-3 hover:bg-rose-700 active:scale-95 transition-all disabled:opacity-40" style={{ minHeight: "48px" }}>
                    S. Error
                  </button>
                )}
                <button onClick={() => handleSubType("BALL_HANDLING")} disabled={busy}
                  className="flex-1 rounded-2xl bg-rose-900 text-white font-bold text-sm py-3 hover:bg-rose-800 active:scale-95 transition-all disabled:opacity-40" style={{ minHeight: "48px" }}>
                  Ball Handling
                </button>
              </>
            )}
            <button onClick={resetRally}
              className="rounded-2xl bg-slate-800 text-slate-400 font-bold text-sm px-4 py-3 hover:bg-slate-700 active:scale-95 transition-all" style={{ minHeight: "48px" }}>
              Back
            </button>
          </div>
        )}

        {/* SUBTYPE_SELECTED: Confirmation + player prompt */}
        {rallyPhase === "SUBTYPE_SELECTED" && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-white font-semibold text-sm">
                  Attribute {rallySubType ? `(${rallySubType})` : 'action'}
                </span>
                <span className="text-slate-500 text-xs">
                  {rallySubType === "BLOCK" ? "Front Row Only" : "Tap any player"}
                </span>
              </div>
              <button onClick={resetRally}
                className="rounded-xl bg-slate-800 text-slate-400 text-xs px-3 py-2 hover:bg-slate-700">
                Cancel
              </button>
            </div>
            {/* Timer UI */}
            <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-100 ease-linear"
                style={{ width: `${attributionProgress}%` }}
              />
            </div>
          </div>
        )}
        {/* SUBSTITUTION_SELECTED: Bench list */}
        {rallyPhase === "SUBSTITUTION_SELECTED" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                <span className="text-white font-bold text-sm">
                  {isLiberoSubMode ? "Libero Swap: " : "Subbing Out: "}
                  <span className={isLiberoSubMode ? "text-purple-400" : "text-blue-400"}>
                    {displayCourtOrder.find(p => p?.slot === selectedSubSlot)?.name || playersInRotation.find(p => p.slot === selectedSubSlot)?.name}
                  </span>
                </span>
                <span className="text-slate-500 text-xs">
                  {isLiberoSubMode ? "— Select replacement Libero" : "— Select Player IN"}
                </span>
              </div>
              <button onClick={resetRally}
                className="rounded-xl bg-slate-800 text-slate-400 text-xs px-3 py-1.5 hover:bg-slate-700">
                Cancel
              </button>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
              {/* In libero-swap mode, only show liberos from the bench */}
              {(() => {
                const eligibleBench = isLiberoSubMode
                  ? visualBench.filter(p => isLiberoPosition(p.position))
                  : visualBench;
                if (eligibleBench.length === 0) return (
                  <span className="text-slate-500 text-xs py-2 italic">
                    {isLiberoSubMode ? "No other liberos on bench" : "No players on bench"}
                  </span>
                );
                return eligibleBench.map(p => (
                  <button key={p.id} onClick={() => substitute(selectedSubSlot!, p.id)} disabled={busy}
                    className={`flex-shrink-0 border rounded-xl px-4 py-2 transition-all active:scale-95 flex flex-col items-center gap-0.5 ${
                      isLiberoSubMode
                        ? "bg-purple-900/40 border-purple-600/60 hover:bg-purple-800/60 hover:border-purple-400"
                        : "bg-slate-800 border-slate-700 hover:bg-slate-700 hover:border-slate-600"
                    }`}>
                    <span className="text-white font-bold text-sm">{p.name}</span>
                    <span className="text-[10px] text-slate-400 font-medium">#{p.jersey_number} {p.position}</span>
                  </button>
                ));
              })()}
            </div>
          </div>
        )}
      </div>

      {/* Inline Player Picker (when editing lineup and a slot is selected) */}
      {editingRotation && (
        <div className="px-4 py-3 bg-gradient-to-t from-blue-950/80 to-slate-900 border-t border-blue-800/30 flex-shrink-0">
          {editingSlot ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
                  <span className="text-white font-bold text-sm">
                    Assign to Position <span className="text-blue-400">{editingSlot}</span>
                  </span>
                  {playersInRotation.find(p => p.slot === editingSlot) && (
                    <span className="text-slate-500 text-xs">
                      (currently: {playersInRotation.find(p => p.slot === editingSlot)?.name})
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {playersInRotation.find(p => p.slot === editingSlot) && (
                    <button onClick={async () => { setBusy(true); await supabase.from("game_players").delete().eq("game_id", gameId).eq("slot", editingSlot); await loadGame(); setBusy(false); }} disabled={busy}
                      className="rounded-lg bg-rose-900/50 border border-rose-700/50 text-rose-400 text-xs px-3 py-1.5 hover:bg-rose-800/50 transition-colors">
                      Clear
                    </button>
                  )}
                  <button onClick={() => setEditingSlot(null)}
                    className="rounded-lg bg-slate-800 text-slate-400 text-xs px-3 py-1.5 hover:bg-slate-700">
                    Cancel
                  </button>
                </div>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                {allPlayers.filter(p => !isLiberoPosition(p.position)).map(p => {
                  const isAssigned = playersInRotation.some(r => r.id === p.id);
                  return (
                    <button key={p.id}
                      onClick={async () => {
                        if (isAssigned) return;
                        const selectedPlayer = allPlayers.find(x => x.id === p.id);
                        if (selectedPlayer?.position?.includes(",")) {
                          setPendingRoleSelection({
                            slot: editingSlot!,
                            playerId: p.id,
                            availableRoles: selectedPlayer.position.split(",").map((r: string) => r.trim()).filter(Boolean),
                            actionType: "lineup"
                          });
                          return;
                        }
                        await executeLineupAssign(editingSlot!, p.id);
                      }}
                      disabled={busy || isAssigned}
                      className={`flex-shrink-0 rounded-xl px-4 py-2 transition-all active:scale-95 flex flex-col items-center gap-0.5
                        ${isAssigned
                          ? "bg-slate-800/40 border border-slate-800 opacity-40 cursor-not-allowed"
                          : "bg-slate-800 border border-slate-700 hover:bg-blue-900/50 hover:border-blue-600 cursor-pointer"
                        }
                      `}>
                      <span className="text-white font-bold text-sm">{p.name}</span>
                      <span className="text-[10px] text-slate-400 font-medium">#{p.jersey_number} {p.position || '—'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-center text-sm text-slate-500 py-2">
              Tap a position on the court above to assign a player
            </p>
          )}
        </div>
      )}
      {/* Libero Prompt Modal — shown when a middle rotates to back row */}
      <AnimatePresence>
        {liberoPrompt && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.95, y: 10 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 10 }}
              className="w-full max-w-sm bg-slate-900 border border-purple-500/40 rounded-2xl shadow-2xl shadow-purple-900/30 overflow-hidden"
            >
              {/* Header */}
              <div className="px-5 py-4 bg-purple-950/40 border-b border-purple-500/20 flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-purple-500/20 flex items-center justify-center text-purple-400 font-black text-sm">L</div>
                <div>
                  <h3 className="text-sm font-black text-white">Libero Sub Prompt</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    <span className="text-purple-300 font-bold">{liberoPrompt.middleName}</span> rotated to the back row
                  </p>
                </div>
              </div>
              {/* Body */}
              <div className="px-5 py-4 flex flex-col gap-3">
                <p className="text-xs text-slate-400 leading-relaxed">
                  A middle blocker is now in the back row. Choose how to handle the libero substitution:
                </p>

                {/* Option 1: Sub designated libero in */}
                {designatedLibero && (
                  <button
                    onClick={() => {
                      setLiberoPrompt(null);
                      showFlash(`Auto-Sub: ${designatedLibero.name} (Libero) IN for ${liberoPrompt.middleName}`);
                    }}
                    className="w-full flex items-center gap-3 rounded-xl bg-purple-900/40 border border-purple-600/40 px-4 py-3 hover:bg-purple-800/60 hover:border-purple-400 transition-all text-left"
                  >
                    <div className="w-8 h-8 rounded-full bg-purple-500/20 flex items-center justify-center text-purple-400 font-black text-xs flex-shrink-0">L</div>
                    <div>
                      <div className="text-sm font-bold text-white">{designatedLibero.name}</div>
                      <div className="text-[10px] text-purple-300">#{designatedLibero.jersey_number} · Designated Libero</div>
                    </div>
                    <div className="ml-auto text-[10px] font-bold text-purple-400 uppercase tracking-wider">Sub In</div>
                  </button>
                )}

                {/* Option 2: Leave middle in (no auto-sub) */}
                <button
                  onClick={() => {
                    setLiberoPrompt(null);
                    // Override designated libero to null temporarily won't work well —
                    // instead we just dismiss and the visual will show the middle naturally
                    // since getVisualPlayerForSlot only auto-subs when a bench libero exists.
                    // We log a note and the libero stays on bench.
                    showFlash(`Keeping ${liberoPrompt.middleName} in back row`);
                  }}
                  className="w-full flex items-center gap-3 rounded-xl bg-slate-800/60 border border-slate-700 px-4 py-3 hover:bg-slate-700/60 hover:border-slate-500 transition-all text-left"
                >
                  <div className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center text-slate-400 font-black text-xs flex-shrink-0">M</div>
                  <div>
                    <div className="text-sm font-bold text-white">Keep {liberoPrompt.middleName}</div>
                    <div className="text-[10px] text-slate-400">Leave the middle in the back row (no libero sub)</div>
                  </div>
                </button>

                {/* Option 3: Choose a different libero */}
                {allPlayers.filter(p => isLiberoPosition(p.position) && p.id !== designatedLibero?.id && !playersInRotation.some(r => r.id === p.id)).length > 0 && (
                  <div className="flex flex-col gap-2">
                    <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Or choose another libero:</p>
                    {allPlayers.filter(p => isLiberoPosition(p.position) && p.id !== designatedLibero?.id && !playersInRotation.some(r => r.id === p.id)).map(p => (
                      <button
                        key={p.id}
                        onClick={() => {
                          setDesignatedLibero(p);
                          localStorage.setItem(`libero_${gameId}`, p.id);
                          setLiberoPrompt(null);
                          showFlash(`${p.name} is now the designated Libero`);
                        }}
                        className="w-full flex items-center gap-3 rounded-xl bg-slate-800/40 border border-slate-700/60 px-4 py-2.5 hover:bg-purple-900/30 hover:border-purple-600/40 transition-all text-left"
                      >
                        <div className="w-7 h-7 rounded-full bg-slate-700 flex items-center justify-center text-slate-300 font-bold text-xs flex-shrink-0">L</div>
                        <div>
                          <div className="text-sm font-bold text-white">{p.name}</div>
                          <div className="text-[10px] text-slate-400">#{p.jersey_number} · {p.position}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {/* Footer */}
              <div className="px-5 py-3 border-t border-slate-800 flex justify-end">
                <button
                  onClick={() => setLiberoPrompt(null)}
                  className="px-4 py-2 rounded-xl bg-slate-800 text-slate-400 text-xs font-bold hover:bg-slate-700 transition-all"
                >
                  Dismiss
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {pendingRoleSelection && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in">
            <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-sm p-8 shadow-2xl flex flex-col items-center text-center">
              <h3 className="text-xl font-black text-white uppercase tracking-widest mb-2">Select Role</h3>
              <p className="text-slate-400 text-sm font-bold mb-6">
                Which role will {allPlayers.find(p => p.id === pendingRoleSelection.playerId)?.name || "this player"} play for this game?
              </p>
              <div className="flex flex-col gap-3 w-full">
                {pendingRoleSelection.availableRoles.map(role => {
                  const rLabel = role.charAt(0).toUpperCase() + role.slice(1);
                  return (
                    <button
                      key={role}
                      onClick={() => {
                        const { slot, playerId, actionType } = pendingRoleSelection;
                        setPendingRoleSelection(null);
                        if (actionType === "sub") {
                          executeSubstitute(slot, playerId, role);
                        } else {
                          executeLineupAssign(slot, playerId, role);
                        }
                      }}
                      className="w-full py-3 rounded-xl bg-blue-600/10 text-blue-400 font-black uppercase tracking-widest border border-blue-500/20 hover:bg-blue-600 hover:text-white transition-all"
                    >
                      {rLabel}
                    </button>
                  );
                })}
              </div>
              <button
                onClick={() => setPendingRoleSelection(null)}
                className="mt-6 w-full py-3 rounded-xl bg-slate-800 text-slate-400 font-bold hover:text-white transition-all uppercase tracking-widest text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {setterConflict && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in">
            <div className="bg-slate-900 border border-slate-700 rounded-3xl w-full max-w-lg p-6 shadow-2xl flex flex-col gap-6">
              <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
                <div className="w-10 h-10 rounded-full bg-amber-500/20 flex items-center justify-center">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-lg font-black text-white">Setter Conflict</h3>
                  <p className="text-slate-400 text-xs">There is already a setter on the court.</p>
                </div>
              </div>

              <div className="flex flex-col gap-4">
                <p className="text-sm text-slate-300">
                  <span className="font-bold text-white">{allPlayers.find(p => p.id === setterConflict.existingSetterId)?.name}</span> is currently playing as a setter. 
                  You are trying to sub in <span className="font-bold text-white">{allPlayers.find(p => p.id === setterConflict.incomingSetterId)?.name}</span> as a setter. 
                  FIVB rules generally require resolving this to maintain a valid rotation (like a 5-1 or 6-2).
                </p>

                {(() => {
                  const existingSetter = allPlayers.find(p => p.id === setterConflict.existingSetterId);
                  const canPlayOpposite = existingSetter?.position?.toLowerCase().includes("opposite") || existingSetter?.position?.toLowerCase().includes("opp");
                  
                  if (canPlayOpposite) {
                    return (
                      <div className="bg-slate-800/50 rounded-xl p-4 border border-slate-700/50 flex flex-col gap-3">
                        <h4 className="text-sm font-bold text-emerald-400">Option 1: Change Role</h4>
                        <p className="text-xs text-slate-400">Keep both players on court, but change the existing setter's role to Opposite (since they have this role).</p>
                        <div className="flex gap-2">
                          <button onClick={() => resolveSetterConflictWithRoleChange("Opposite")} disabled={busy} className="flex-1 py-2 rounded-lg bg-emerald-600/20 text-emerald-400 font-bold text-xs hover:bg-emerald-600/40 transition-colors disabled:opacity-40 border border-emerald-500/30">
                            Change to Opposite
                          </button>
                        </div>
                      </div>
                    );
                  }
                  return null;
                })()}

                <div className="bg-slate-800/50 rounded-xl p-4 border border-slate-700/50 flex flex-col gap-3">
                  <h4 className="text-sm font-bold text-blue-400">Option 2: Double Substitution</h4>
                  <p className="text-xs text-slate-400">Sub out the existing setter for a bench player (usually an Opposite).</p>
                  <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
                    {visualBench.length === 0 ? (
                      <span className="text-slate-500 text-xs py-2 italic">No players on bench</span>
                    ) : (
                      visualBench.filter(p => p.id !== setterConflict.incomingSetterId).map(p => (
                        <button key={p.id} onClick={() => resolveSetterConflictWithDoubleSub(p.id)} disabled={busy}
                          className="flex-shrink-0 bg-slate-700 border border-slate-600 rounded-lg px-3 py-2 hover:bg-blue-600 hover:border-blue-500 transition-all active:scale-95 flex flex-col items-center gap-0.5 min-w-[90px] disabled:opacity-40">
                          <span className="text-white font-bold text-xs">{p.name}</span>
                          <span className="text-[9px] text-slate-400 font-medium">#{p.jersey_number} {p.position}</span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button onClick={() => setSetterConflict(null)} disabled={busy}
                  className="px-6 py-2 rounded-xl bg-slate-800 text-slate-300 font-bold hover:bg-slate-700 transition-colors disabled:opacity-40">
                  Cancel Substitution
                </button>
              </div>
            </div>
          </div>
        )}

        {modalState && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => modalState.type === "alert" ? handleModalClose(true) : undefined}
          onKeyDown={(e) => {
            if (e.key === "Escape") handleModalClose(false);
            if (e.key === "Enter") handleModalClose(true);
          }}
        >
          <div
            className={`w-full max-w-sm rounded-2xl shadow-2xl border overflow-hidden animate-[modalIn_0.2s_ease-out] ${modalState.type === "danger"
              ? "bg-slate-900 border-rose-500/40 shadow-rose-900/30"
              : modalState.type === "confirm"
                ? "bg-slate-900 border-blue-500/30 shadow-blue-900/20"
                : "bg-slate-900 border-slate-700 shadow-slate-900/50"
              }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className={`px-5 py-3 border-b ${modalState.type === "danger"
              ? "border-rose-500/20 bg-rose-950/30"
              : modalState.type === "confirm"
                ? "border-blue-500/20 bg-blue-950/20"
                : "border-slate-800 bg-slate-800/50"
              }`}>
              <h3 className={`text-sm font-bold ${modalState.type === "danger" ? "text-rose-400" : modalState.type === "confirm" ? "text-blue-400" : "text-slate-300"
                }`}>
                {modalState.title}
              </h3>
            </div>
            {/* Body */}
            <div className="px-5 py-4">
              <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">{modalState.message}</p>
            </div>
            {/* Footer */}
            <div className="px-5 py-3 border-t border-slate-800 flex justify-end gap-2">
              {modalState.type !== "alert" && (
                <button
                  onClick={() => handleModalClose(false)}
                  autoFocus={modalState.type === "danger"}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-slate-400 bg-slate-800 hover:bg-slate-700 hover:text-slate-200 transition-all active:scale-95"
                >
                  Cancel
                </button>
              )}
              <button
                onClick={() => handleModalClose(true)}
                autoFocus={modalState.type !== "danger"}
                className={`px-4 py-2 rounded-xl text-sm font-bold transition-all active:scale-95 ${modalState.type === "danger"
                  ? "bg-rose-600 text-white hover:bg-rose-500 shadow-lg shadow-rose-900/40"
                  : modalState.type === "confirm"
                    ? "bg-blue-600 text-white hover:bg-blue-500 shadow-lg shadow-blue-900/40"
                    : "bg-slate-700 text-white hover:bg-slate-600"
                  }`}
              >
                {modalState.type === "alert" ? "OK" : modalState.type === "danger" ? "Yes, I'm sure" : "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
      </AnimatePresence>
      <style jsx>{`
        @keyframes modalIn {
          from { opacity: 0; transform: scale(0.95) translateY(10px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
      `}</style>
    </main >
  );
}
