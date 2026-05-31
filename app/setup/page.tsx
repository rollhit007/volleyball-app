"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "../../lib/supabase";
import type { Season, GameType } from "../../lib/types";

type Step = "context" | "game";

export default function SetupPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const paramSeasonId = searchParams.get("seasonId");

  const [step, setStep] = useState<Step>("context");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Context / Season
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>(paramSeasonId || "");
  const [newSeasonName, setNewSeasonName] = useState("");

  // Game
  const [opponentName, setOpponentName] = useState("");
  const [matchDate, setMatchDate] = useState(new Date().toISOString().split("T")[0]);
  const [bestOf, setBestOf] = useState<3 | 5>(5);
  const [gameType, setGameType] = useState<GameType>("SEASON_MATCH");

  const load = useCallback(async () => {
    setLoading(true);

    // Fetch Seasons
    const { data: sData } = await supabase.from("seasons").select("*").order("start_date", { ascending: false });
    const slist = (sData ?? []) as Season[];
    setSeasons(slist);

    if (paramSeasonId) {
      setSelectedSeasonId(paramSeasonId);
      setStep("game");
    } else if (slist.length > 0) {
      setStep("context");
    }

    setLoading(false);
  }, [paramSeasonId]);

  useEffect(() => { load(); }, [load]);

  const handleCreateSeason = async () => {
    if (!newSeasonName.trim()) return;
    setBusy(true);
    const { data, error } = await supabase.from("seasons").insert({ name: newSeasonName.trim(), is_active: true }).select().single();
    if (data) {
      setSeasons([data, ...seasons]);
      setSelectedSeasonId(data.id);
      setStep("game");
    }
    setBusy(false);
  };

  const handleCreateGame = async () => {
    if (!selectedSeasonId) return;
    setBusy(true);
    const { data: gameData, error: gameErr } = await supabase.from("games").insert({
      season_id: selectedSeasonId,
      opponent_name: gameType === "TRAINING" ? "Scrimmage/Training" : (opponentName.trim() || "Opponent"),
      match_date: matchDate,
      best_of_sets: bestOf,
      game_type: gameType,
    }).select().single();

    if (gameData) {
      await supabase.from("set_scores").insert({
        game_id: gameData.id,
        set_number: 1,
        our_score: 0,
        opponent_score: 0,
      });
      router.push(`/game/${gameData.id}`);
    }
    setBusy(false);
  };

  if (loading) return (
    <main className="min-h-screen bg-slate-950 p-6 flex items-center justify-center">
      <div className="w-12 h-12 border-4 border-blue-500/20 border-t-blue-500 rounded-full animate-spin" />
    </main>
  );

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-6 lg:p-12 font-sans">
      <div className="mx-auto max-w-xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-blue-400 transition-colors uppercase tracking-widest mb-12">
          ← Cancel
        </Link>

        {/* 1. Season Step */}
        {step === "context" && (
          <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4">
            <h1 className="text-5xl font-black text-white tracking-tighter uppercase leading-none">Select<br />Season</h1>
            <div className="grid gap-3">
              {seasons.map(s => (
                <button key={s.id} onClick={() => {
                  setSelectedSeasonId(s.id);
                  setStep("game");
                }} className="w-full p-6 text-left rounded-3xl bg-slate-900/50 border border-slate-800 hover:border-blue-500/50 hover:bg-slate-900 transition-all font-bold text-lg">
                  {s.name}
                </button>
              ))}
            </div>
            <div className="pt-6 border-t border-slate-900">
              <input type="text" placeholder="Or create new season..." value={newSeasonName} onChange={e => setNewSeasonName(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-6 py-4 text-white mb-3" />
              <button onClick={handleCreateSeason} disabled={busy || !newSeasonName} className="w-full py-4 rounded-2xl bg-slate-800 font-black uppercase tracking-widest text-xs hover:bg-slate-700 transition-all">Start New Season</button>
            </div>
          </div>
        )}

        {/* 2. Game Step */}
        {step === "game" && (
          <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4">
            <h1 className="text-5xl font-black text-white tracking-tighter uppercase leading-none">Configure<br />Match</h1>
            <div className="space-y-4">
              <div className="flex gap-2 p-1.5 rounded-2xl bg-slate-900 border border-slate-800">
                {["SEASON_MATCH", "FRIENDLY", "TRAINING"].map(t => (
                  <button key={t} onClick={() => setGameType(t as GameType)} className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${gameType === t ? "bg-blue-600 text-white" : "text-slate-500 hover:text-slate-300"}`}>{t.replace("_", " ")}</button>
                ))}
              </div>
              {gameType !== "TRAINING" && (
                <input type="text" placeholder="Opponent Name" value={opponentName} onChange={e => setOpponentName(e.target.value)} className="w-full bg-slate-950 border border-slate-800 rounded-2xl px-6 py-4 text-white" />
              )}
              <div className="grid grid-cols-2 gap-3">
                <input type="date" value={matchDate} onChange={e => setMatchDate(e.target.value)} className="bg-slate-950 border border-slate-800 rounded-2xl px-6 py-4 text-white text-center" />
                <select value={bestOf} onChange={e => setBestOf(Number(e.target.value) as 3 | 5)} className="bg-slate-950 border border-slate-800 rounded-2xl px-6 py-4 text-white text-center appearance-none">
                  <option value={3}>Best of 3</option>
                  <option value={5}>Best of 5</option>
                </select>
              </div>
            </div>
            <button onClick={handleCreateGame} disabled={busy} className="w-full py-5 rounded-[2rem] bg-gradient-to-br from-emerald-600 to-emerald-700 font-black uppercase tracking-widest text-sm hover:from-emerald-500 hover:to-emerald-600 transition-all shadow-xl shadow-emerald-900/20">Launch Game Room</button>
          </div>
        )}
      </div>
    </main>
  );
}
