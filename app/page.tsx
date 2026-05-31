"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { supabase } from "../lib/supabase";
import type { Game, Season } from "../lib/types";

export default function Home() {
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [activeSeasonId, setActiveSeasonId] = useState<string | null>(null);
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isCreatingSeason, setIsCreatingSeason] = useState(false);
  const [newSeasonName, setNewSeasonName] = useState("");
  const [isCreating, setIsCreating] = useState(false);

  const deleteGame = useCallback(async (gameId: string) => {
    if (!confirm("Delete this game and all its stats? This cannot be undone.")) return;
    setDeletingId(gameId);
    const { error } = await supabase.from("games").delete().eq("id", gameId);
    setDeletingId(null);
    if (error) return;
    setGames((prev) => prev.filter((g) => g.id !== gameId));
  }, []);

  const handleCreateSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSeasonName.trim()) return;
    setIsCreating(true);
    const { data, error } = await supabase.from("seasons").insert({ name: newSeasonName.trim(), is_active: true }).select().single();
    setIsCreating(false);
    if (error) {
      alert("Error creating season: " + error.message);
      return;
    }
    const newSeason = data as Season;
    setSeasons(prev => [newSeason, ...prev]);
    setActiveSeasonId(newSeason.id);
    setIsCreatingSeason(false);
    setNewSeasonName("");
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Fetch Seasons
      const { data: seasonsData, error: seasonsErr } = await supabase.from("seasons").select("*").order("start_date", { ascending: false });

      if (seasonsErr) {
        console.error("Seasons fetch error:", seasonsErr);
        setError("Database setup incomplete. Please run the SQL migration (012_replace_teams_with_seasons.sql) in your Supabase dashboard.");
        setLoading(false);
        return;
      }

      const sList = (seasonsData ?? []) as Season[];
      setSeasons(sList);

      // Default to active season or first season
      let currentSeasonId = activeSeasonId;
      if (!currentSeasonId && sList.length > 0) {
        currentSeasonId = sList.find(s => s.is_active)?.id || sList[0].id;
        setActiveSeasonId(currentSeasonId);
      }

      if (!currentSeasonId) {
        setGames([]);
        setLoading(false);
        return;
      }

      // Fetch Games for this season
      const { data: gamesData, error: gamesErr } = await supabase.from("games")
        .select("*")
        .eq("season_id", currentSeasonId)
        .order("created_at", { ascending: false });

      if (gamesErr) {
        console.error("Games fetch error:", gamesErr);
        // If the migration hasn't been run yet, just show an empty games list instead of a giant red error
        if (gamesErr.code === '42703') {
          setGames([]);
        } else {
          setError("Error loading games.");
        }
        setLoading(false);
        return;
      }

      setGames((gamesData ?? []) as Game[]);
    } catch (err: any) {
      console.error("Load error:", err);
      setError(err.message || "An unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  }, [activeSeasonId]);

  useEffect(() => {
    load();
  }, [load]);

  const activeSeason = seasons.find(s => s.id === activeSeasonId);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-6 lg:p-12 font-sans">
      <div className="mx-auto max-w-5xl">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-8 mb-16">
          <div className="flex-1">
            <h1 className="text-6xl font-black tracking-tighter text-white leading-tight">
              VOLLEYBALL<br />
              <span className="bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent">
                DASHBOARD
              </span>
            </h1>
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <div className="flex gap-1.5 p-1.5 rounded-[1.25rem] bg-slate-900/40 backdrop-blur-2xl border border-white/5 shadow-2xl overflow-x-auto no-scrollbar max-w-[calc(100vw-3rem)] md:max-w-none">
                {seasons.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setActiveSeasonId(s.id)}
                    className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all whitespace-nowrap ${activeSeasonId === s.id
                      ? "bg-gradient-to-br from-blue-600 to-blue-500 text-white shadow-lg shadow-blue-900/30 scale-105"
                      : "text-slate-400 hover:text-white hover:bg-slate-800/60"
                      }`}
                  >
                    {s.name}
                  </button>
                ))}
                {seasons.length === 0 && !isCreatingSeason && (
                  <span className="px-5 py-2.5 text-xs text-slate-600 uppercase font-bold tracking-widest italic">
                    {loading ? "Initializing..." : "No Seasons Found"}
                  </span>
                )}
                {isCreatingSeason ? (
                  <form onSubmit={handleCreateSeason} className="flex items-center gap-2 px-2">
                    <input
                      type="text"
                      autoFocus
                      placeholder="Season Name..."
                      value={newSeasonName}
                      onChange={(e) => setNewSeasonName(e.target.value)}
                      disabled={isCreating}
                      className="px-4 py-2 rounded-lg bg-slate-950/50 border border-white/10 text-white text-xs font-black uppercase tracking-widest outline-none focus:border-blue-500 w-40"
                    />
                    <button type="submit" disabled={isCreating} className="px-3 py-2 rounded-lg bg-blue-500 text-white text-xs font-black uppercase tracking-widest hover:bg-blue-400">
                      {isCreating ? "..." : "Save"}
                    </button>
                    <button type="button" onClick={() => setIsCreatingSeason(false)} className="px-3 py-2 rounded-lg bg-slate-800 text-slate-400 text-xs font-black uppercase hover:text-white">
                      Cancel
                    </button>
                  </form>
                ) : (
                  <button
                    onClick={() => setIsCreatingSeason(true)}
                    className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest text-slate-400 hover:text-white hover:bg-slate-800/60 transition-all whitespace-nowrap flex items-center gap-2"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                    </svg>
                    New
                  </button>
                )}
              </div>
            </div>

            {error && (
              <div className="mt-8 p-6 rounded-3xl bg-rose-500/10 border border-rose-500/20 text-rose-400">
                <div className="flex items-center gap-3 mb-2">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                  <span className="font-black uppercase tracking-widest text-xs">System Alert</span>
                </div>
                <p className="text-sm font-medium leading-relaxed">{error}</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            <Link href="/pool" className="flex items-center gap-2 px-6 py-4 rounded-2xl bg-slate-900/40 backdrop-blur-xl border border-white/5 text-slate-300 hover:text-white hover:bg-slate-800/60 transition-all shadow-xl group">
              <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 group-hover:scale-110 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
              <span className="text-sm font-black uppercase tracking-widest">Player Pool</span>
            </Link>
            <Link href={activeSeasonId ? `/setup?seasonId=${activeSeasonId}` : "/setup"} className="flex items-center gap-2 p-4 rounded-2xl bg-gradient-to-br from-blue-600 to-blue-500 px-6 py-4 font-black text-white hover:from-blue-500 hover:to-blue-400 transition-all active:scale-95 shadow-lg shadow-blue-900/40 uppercase tracking-widest text-sm backdrop-blur-md">
              + New Game
            </Link>
          </div>
        </div>

        <div className="space-y-12">
          {/* Active Season Games List */}
          <section>
            <div className="flex items-center justify-between mb-8">
              <h2 className="text-[10px] font-black uppercase tracking-[0.4em] text-slate-500">
                {activeSeason?.name || "Matches"}
              </h2>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map(i => (
                  <div key={i} className="h-48 rounded-[2.5rem] bg-slate-900/40 backdrop-blur-xl animate-pulse border border-white/5" />
                ))}
              </div>
            ) : games.length === 0 ? (
              <div className="rounded-[2.5rem] border-2 border-dashed border-slate-800 p-16 text-center bg-slate-900/10">
                <div className="w-16 h-16 bg-slate-900 rounded-full flex items-center justify-center mx-auto mb-6 border border-slate-800">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-8 h-8 text-slate-700" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v3m0 0v3m0-3h3m-3 0H9m12 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <p className="text-slate-400 font-bold max-w-xs mx-auto">
                  No games recorded in this season yet.
                </p>
                <Link href={`/setup?seasonId=${activeSeasonId}`} className="mt-8 inline-block px-8 py-3 rounded-2xl bg-slate-800 text-white font-black uppercase tracking-widest text-xs hover:bg-slate-700 transition-all">
                  Start Match
                </Link>
              </div>
            ) : (
              <motion.div
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
                initial="hidden"
                animate="visible"
                variants={{
                  hidden: { opacity: 0 },
                  visible: {
                    opacity: 1,
                    transition: { staggerChildren: 0.1 }
                  }
                }}
              >
                <AnimatePresence>
                  {games.map((g) => (
                    <motion.div
                      key={g.id}
                      variants={{
                        hidden: { opacity: 0, y: 30 },
                        visible: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 300, damping: 24 } }
                      }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      className="group relative rounded-[2rem] border border-white/10 bg-slate-900/40 backdrop-blur-2xl p-6 hover:bg-slate-900/60 transition-all duration-300 hover:-translate-y-2 hover:shadow-[0_20px_60px_-15px_rgba(0,0,0,0.5)] flex flex-col"
                    >
                      <div className="absolute inset-0 rounded-[2rem] bg-gradient-to-br from-white/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
                      
                      <div className="flex-1">
                        <div className="flex items-center justify-between mb-4">
                          <span className="px-2 py-1 rounded bg-slate-800 text-[9px] font-black uppercase tracking-widest text-slate-400">
                            Set {g.current_set}
                          </span>
                          {g.game_type && g.game_type !== "SEASON_MATCH" && (
                            <span className={`px-2 py-1 rounded text-[9px] font-black uppercase tracking-tighter ${g.game_type === "TRAINING" ? "bg-amber-500/10 border border-amber-500/20 text-amber-500" : "bg-emerald-500/10 border border-emerald-500/20 text-emerald-500"
                              }`}>
                              {g.game_type}
                            </span>
                          )}
                        </div>

                        <h3 className="text-2xl font-black text-white group-hover:text-blue-400 transition-colors tracking-tight mb-1">
                          vs {g.opponent_name}
                        </h3>
                        <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-6">
                          {new Date(g.match_date).toLocaleDateString()}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 mt-4 pt-4 border-t border-white/5">
                        <div className="flex gap-2 flex-1">
                          <Link href={`/game/${g.id}`} className="flex-1 text-center py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-[10px] font-black uppercase tracking-widest text-emerald-400 hover:bg-emerald-500/20 transition-colors">
                            Play
                          </Link>
                          <Link href={`/stats/${g.id}`} className="flex-1 text-center py-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-[10px] font-black uppercase tracking-widest text-blue-400 hover:bg-blue-500/20 transition-colors">
                            Stats
                          </Link>
                        </div>
                        <button
                          type="button"
                          onClick={() => deleteGame(g.id)}
                          disabled={deletingId === g.id}
                          className="p-2.5 rounded-xl text-slate-500 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                          title="Delete Game"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </motion.div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
