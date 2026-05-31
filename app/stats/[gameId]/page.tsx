"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend,
  BarChart, Bar, XAxis, YAxis, CartesianGrid
} from 'recharts';
import { supabase } from "../../../lib/supabase";
import type { Game, PlayerPool as Player, GameEvent, SetScore } from "../../../lib/types";

type PlayerStats = {
  player: Player;
  points: number;
  errors: number;
  firstBalls: number[];
  firstBallAvg: number | null;
};

export default function StatsPage() {
  const params = useParams();
  const gameId = params?.gameId as string;
  /* State */
  const [game, setGame] = useState<Game | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [setScores, setSetScores] = useState<SetScore[]>([]);
  const [loading, setLoading] = useState(true);

  // New State
  const [selectedSet, setSelectedSet] = useState<number | "all">("all");
  const [editingEvent, setEditingEvent] = useState<GameEvent | null>(null);
  const [busy, setBusy] = useState(false);

  /* Reload Logic */
  const load = useCallback(async () => {
    if (!gameId) return;
    const [{ data: gameData }, { data: eventsData }, { data: scoresData }] = await Promise.all([
      supabase.from("games").select("*").eq("id", gameId).single(),
      supabase.from("game_events").select("*").eq("game_id", gameId).order("created_at", { ascending: false }),
      supabase.from("set_scores").select("*").eq("game_id", gameId).order("set_number"),
    ]);

    if (!gameData) {
      setLoading(false);
      return;
    }

    setGame(gameData as Game);

    // Fetch all players for the season/pool
    const { data: teamPlayers } = await supabase.from("player_pool").select("*").order("name", { ascending: true });
    setPlayers((teamPlayers ?? []) as Player[]);

    setEvents((eventsData ?? []) as GameEvent[]);
    setSetScores((scoresData ?? []) as SetScore[]);
    setLoading(false);
  }, [gameId]);

  useEffect(() => {
    load();
  }, [load]);

  /* Derived State */
  const filteredEvents = useMemo(() => {
    if (selectedSet === "all") return events;
    return events.filter(e => e.set_number === selectedSet);
  }, [events, selectedSet]);

  const playerStats = useMemo((): PlayerStats[] => {
    return players.map((player) => {
      const ourPoints = filteredEvents.filter((e) => e.team === "OUR" && e.action_type === "POINT" && e.player_id === player.id).length;
      const ourErrors = filteredEvents.filter((e) => e.team === "OUR" && e.action_type === "ERROR" && e.player_id === player.id).length;
      const firstBalls = filteredEvents.filter((e) => e.action_type === "FIRST_BALL" && e.player_id === player.id).map((e) => e.first_ball_quality ?? 0);

      const validPassingObs = firstBalls.map(q => q === -1 ? 0 : q);
      const sum = validPassingObs.reduce((a, b) => a + b, 0);
      const firstBallAvg = validPassingObs.length ? sum / validPassingObs.length : null;

      return {
        player,
        points: ourPoints,
        errors: ourErrors,
        firstBalls,
        firstBallAvg: firstBallAvg !== null ? Math.round(firstBallAvg * 100) / 100 : null,
      };
    }).sort((a, b) => b.points - a.points); // Sort by most points
  }, [players, filteredEvents]);

  // Aggregate Data for Charts
  const pointDistribution = useMemo(() => {
    const kills = filteredEvents.filter(e => e.team === "OUR" && e.sub_type === "KILL").length;
    const aces = filteredEvents.filter(e => e.team === "OUR" && e.sub_type === "ACE").length;
    const blocks = filteredEvents.filter(e => e.team === "OUR" && e.sub_type === "BLOCK").length;
    const otherOurPoints = filteredEvents.filter(e => e.team === "OUR" && e.action_type === "POINT" && !["KILL", "ACE", "BLOCK"].includes(e.sub_type as string)).length;
    const oppErrors = filteredEvents.filter(e => e.team === "OPPONENT" && e.action_type === "ERROR").length;

    return [
      { name: 'Kills', value: kills, color: '#3b82f6' }, // Soft Blue
      { name: 'Aces', value: aces, color: '#fbbf24' },  // Soft Yellow/Gold
      { name: 'Blocks', value: blocks, color: '#2dd4bf' }, // Soft Teal
      { name: 'Other (US)', value: otherOurPoints, color: '#94a3b8' }, // Slate-400
      { name: 'Opp Errors', value: oppErrors, color: '#818cf8' }, // Indigo-400
    ].filter(d => d.value > 0);
  }, [filteredEvents]);

  const errorDistribution = useMemo(() => {
    const attack = filteredEvents.filter(e => e.team === "OUR" && e.sub_type === "ATTACK_ERROR").length;
    const service = filteredEvents.filter(e => e.team === "OUR" && e.sub_type === "SERVICE_ERROR").length;
    const ballHandling = filteredEvents.filter(e => e.team === "OUR" && e.sub_type === "BALL_HANDLING").length;
    const otherErrors = filteredEvents.filter(e => e.team === "OUR" && e.action_type === "ERROR" && !["ATTACK_ERROR", "SERVICE_ERROR", "BALL_HANDLING"].includes(e.sub_type as string)).length;

    return [
      { name: 'Attack', value: attack, color: '#fb923c' }, // Warm Orange
      { name: 'Service', value: service, color: '#f87171' }, // Soft Red
      { name: 'Ball Hand.', value: ballHandling, color: '#9ca3af' }, // Muted Slate
      { name: 'Other', value: otherErrors, color: '#64748b' }, // Slate-500
    ].filter(d => d.value > 0);
  }, [filteredEvents]);

  const passingDistribution = useMemo(() => {
    const firstBalls = filteredEvents.filter(e => e.action_type === "FIRST_BALL").map(e => e.first_ball_quality ?? 0);
    const counts = [0, 1, 2, 3].map(q => {
      const val = firstBalls.filter(v => (v === -1 ? 0 : v) === q).length;
      return { rating: `Q${q}`, count: val };
    });
    return counts;
  }, [filteredEvents]);

  const matchSummary = useMemo(() => {
    const ourTotalPoints = filteredEvents.filter(e => e.team === "OUR" && e.action_type === "POINT").length;
    const ourTotalErrors = filteredEvents.filter(e => e.team === "OUR" && e.action_type === "ERROR").length;
    const firstBalls = filteredEvents.filter(e => e.action_type === "FIRST_BALL").map(e => e.first_ball_quality === -1 ? 0 : (e.first_ball_quality ?? 0));
    const avgPass = firstBalls.length ? (firstBalls.reduce((a, b) => a + b, 0) / firstBalls.length).toFixed(2) : "—";

    return { ourTotalPoints, ourTotalErrors, avgPass };
  }, [filteredEvents]);

  /* Actions */
  const calculateScoreDelta = (team: "OUR" | "OPPONENT", action: "POINT" | "ERROR") => {
    const isOurPoint = (team === "OUR" && action === "POINT") || (team === "OPPONENT" && action === "ERROR");
    const isOppPoint = (team === "OPPONENT" && action === "POINT") || (team === "OUR" && action === "ERROR");
    return { our: isOurPoint ? 1 : 0, opp: isOppPoint ? 1 : 0 };
  };

  const deleteEvent = async (id: string, setNum: number, team: "OUR" | "OPPONENT", action: "POINT" | "ERROR" | "FIRST_BALL" | "TIMEOUT") => {
    if (!confirm("Are you sure you want to delete this event? Score will be adjusted.")) return;
    setBusy(true);

    const { error } = await supabase.from("game_events").delete().eq("id", id);
    if (error) {
      alert("Error deleting event");
      setBusy(false);
      return;
    }

    if (action === "POINT" || action === "ERROR") {
      const { our, opp } = calculateScoreDelta(team, action);
      if (our > 0 || opp > 0) {
        const { data: s } = await supabase.from("set_scores").select("*").eq("game_id", gameId).eq("set_number", setNum).single();
        if (s) {
          await supabase.from("set_scores").update({
            our_score: Math.max(0, s.our_score - our),
            opponent_score: Math.max(0, s.opponent_score - opp)
          }).eq("id", s.id);
        }
      }
    }

    await load();
    setBusy(false);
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
      alert("Error updating event");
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
    await load();
    setBusy(false);
  };

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-950 p-6 flex items-center justify-center">
        <div className="w-12 h-12 border-4 border-blue-500/20 border-t-blue-500 rounded-full animate-spin" />
      </main>
    );
  }
  if (!game) {
    return (
      <main className="min-h-screen bg-slate-950 p-6 flex flex-col items-center justify-center text-center">
        <p className="text-slate-500 font-bold uppercase tracking-widest text-sm mb-6">Match data not found</p>
        <Link href="/" className="px-8 py-3 rounded-2xl bg-slate-900 text-white font-black uppercase tracking-widest text-xs hover:bg-slate-800 transition-all border border-slate-800">
          Back to Dashboard
        </Link>
      </main>
    );
  }

  // Combine for editing dropdown
  // We need 'allPlayers' which includes bench?
  // Currently we only fetched 'players' (Active in game_players).
  // Ideally we should fetch all from team, but for stats display, 'players' is fine.
  // For EDITING, we might need bench players if we change player ID.
  // Let's assume 'players' covers most cases or fetch all if needed. For now use 'players'.

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 lg:p-8 font-sans">
      <div className="mx-auto max-w-7xl">
        {/* // -- Global Navigation Header (Breadcrumbs) -- */}
        <div className="mb-6 flex items-center gap-2 text-xs font-semibold tracking-wide">
          <Link href="/" className="text-slate-500 hover:text-white transition-colors">Dashboard</Link>
          <span className="text-slate-700">/</span>
          {game?.season_id ? (
            <span className="text-slate-500">Season</span>
          ) : (
            <span className="text-slate-500">Season</span>
          )}
          <span className="text-slate-700">/</span>
          <Link href={`/game/${gameId}`} className="text-slate-500 hover:text-white transition-colors">
            Match vs {game?.opponent_name}
          </Link>
          <span className="text-slate-700">/</span>
          <span className="text-blue-400">Analysis Stats</span>
        </div>

        {/* Header Section */}
        <div className="flex flex-col md:flex-row md:items-start justify-between mb-12 gap-8">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h1 className="text-5xl font-black tracking-tighter text-white uppercase leading-none">Match Analysis</h1>
              {game.game_type && game.game_type !== "SEASON_MATCH" && (
                <span className={`px-2 py-1 rounded-lg text-xs font-black uppercase tracking-widest ${game.game_type === "TRAINING" ? "bg-amber-500/10 text-amber-500 border border-amber-500/20" : "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                  }`}>
                  {game.game_type}
                </span>
              )}
            </div>
            <p className="text-slate-400 font-black uppercase tracking-[0.2em] text-[10px]">
              vs {game.opponent_name} • {new Date(game.match_date).toLocaleDateString()}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <select
              className="rounded-xl border border-slate-800 bg-slate-900 text-sm p-3 font-semibold text-white shadow-xl focus:ring-2 focus:ring-blue-500 outline-none"
              value={selectedSet}
              onChange={e => setSelectedSet(e.target.value === "all" ? "all" : Number(e.target.value))}
            >
              <option value="all">Full Match Total</option>
              {setScores.map(s => <option key={s.set_number} value={s.set_number}>Set {s.set_number} Breakdown</option>)}
            </select>
            <Link href={`/game/${gameId}`} className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-500 transition-all shadow-lg active:scale-95">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" /></svg>
              Live Tracking
            </Link>
          </div>
        </div>

        {/* Summary Stats Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          {[
            { label: 'Points Scored', value: matchSummary.ourTotalPoints, color: 'text-emerald-400' },
            { label: 'Total Errors', value: matchSummary.ourTotalErrors, color: 'text-rose-400' },
            { label: 'Passing Avg', value: matchSummary.avgPass, color: 'text-blue-400' },
            { label: 'Total Aces', value: filteredEvents.filter(e => e.team === "OUR" && e.sub_type === "ACE").length, color: 'text-purple-400' }
          ].map((stat, i) => (
            <div key={i} className="bg-slate-900/50 border border-slate-800 p-5 rounded-2xl shadow-inner shadow-black/20">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500 mb-1">{stat.label}</p>
              <p className={`text-2xl font-black ${stat.color}`}>{stat.value}</p>
            </div>
          ))}
        </div>

        {/* Player Stats Chart Row */}
        <div className="bg-slate-900 border border-slate-800 p-8 rounded-3xl shadow-xl mb-8">
          <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-6">Player Points vs Errors</h3>
          <div className="h-[400px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={playerStats.slice(0, 8)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis dataKey="player.name" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 10 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 10 }} />
                <Tooltip
                  cursor={{ fill: '#1e293b' }}
                  contentStyle={{ backgroundColor: 'rgba(15, 23, 42, 0.8)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px' }}
                />
                <Legend />
                <Bar name="Points" dataKey="points" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                <Bar name="Errors" dataKey="errors" fill="#fb923c" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Chart Grid Row */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
          {/* Point Distribution */}
          <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl shadow-xl flex flex-col h-[400px]">
            <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Point Distribution</h3>
            <div className="flex-1 min-h-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pointDistribution}
                    innerRadius={55}
                    outerRadius={80}
                    paddingAngle={3}
                    dataKey="value"
                    stroke="none"
                  >
                    {pointDistribution.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ backgroundColor: 'rgba(15, 23, 42, 0.8)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', fontSize: '12px' }}
                    itemStyle={{ color: '#fff' }}
                  />
                  <Legend verticalAlign="bottom" height={36} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Error Breakdown */}
          <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl shadow-xl flex flex-col h-[400px]">
            <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Error Breakdown</h3>
            <div className="flex-1 min-h-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={errorDistribution}
                    innerRadius={55}
                    outerRadius={80}
                    paddingAngle={3}
                    dataKey="value"
                    stroke="none"
                  >
                    {errorDistribution.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ backgroundColor: 'rgba(15, 23, 42, 0.8)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', fontSize: '12px' }}
                  />
                  <Legend verticalAlign="bottom" height={36} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Passing Histogram */}
          <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl shadow-xl flex flex-col h-[400px]">
            <h3 className="text-xs font-black uppercase tracking-widest text-slate-500 mb-4">Serve Receive Profile</h3>
            <div className="flex-1 min-h-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={passingDistribution}>
                  <XAxis dataKey="rating" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 12 }} />
                  <YAxis hide />
                  <Tooltip
                    cursor={{ fill: 'rgba(30, 41, 59, 0.5)' }}
                    contentStyle={{ backgroundColor: 'rgba(15, 23, 42, 0.8)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px' }}
                  />
                  <Bar dataKey="count" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Table & Log Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-8 mb-12">
          {/* Detailed Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
            <div className="px-6 py-4 border-b border-slate-800 bg-slate-800/20">
              <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-500">Leaderboard</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-800 text-[10px] uppercase font-bold text-slate-500">
                    <th className="px-6 py-4">Player</th>
                    <th className="px-6 py-4">Pts</th>
                    <th className="px-6 py-4">Err</th>
                    <th className="px-6 py-4">Pass</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/50">
                  {playerStats.map(({ player, points, errors, firstBallAvg }) => (
                    <tr key={player.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <span className="w-6 h-6 rounded-full bg-slate-800 text-[10px] font-bold flex items-center justify-center text-slate-400">
                            {player.jersey_number || '—'}
                          </span>
                          <span className="font-bold text-sm text-white">{player.name}</span>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-emerald-400 font-extrabold">{points}</td>
                      <td className="px-6 py-4 text-rose-400 font-bold">{errors}</td>
                      <td className="px-6 py-4 text-blue-400">{firstBallAvg != null ? firstBallAvg.toFixed(2) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Event Log */}
          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-xl flex flex-col max-h-[600px]">
            <h3 className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-4">Event Timeline</h3>
            <div className="flex-1 overflow-y-auto space-y-3 pr-2 custom-scrollbar">
              {filteredEvents.length === 0 ? (
                <p className="text-slate-600 italic text-sm">No recorded events for this selection.</p>
              ) : (
                filteredEvents.map(ev => {
                  const isOurTeam = ev.team === "OUR";
                  const isPositive = (isOurTeam && ev.action_type === "POINT") || (!isOurTeam && ev.action_type === "ERROR");
                  const isNegative = (isOurTeam && ev.action_type === "ERROR") || (!isOurTeam && ev.action_type === "POINT");

                  let colorClass = "text-slate-400";
                  if (isPositive) colorClass = "text-emerald-400";
                  if (isNegative) colorClass = "text-rose-400";

                  let desc = "";
                  if ((ev.action_type as any) === "TIMEOUT") {
                    desc = `${isOurTeam ? "Our" : "Opponent"} Timeout`;
                    colorClass = "text-amber-400";
                  } else if (ev.action_type === "POINT") {
                    desc = `${isOurTeam ? "Our" : "Opp"} Point ${ev.sub_type ? `(${ev.sub_type})` : ""}`;
                  } else if (ev.action_type === "ERROR") {
                    desc = `${isOurTeam ? "Our" : "Opp"} Error ${ev.sub_type ? `(${ev.sub_type})` : ""}`;
                  } else if (ev.action_type === "FIRST_BALL") {
                    desc = `Pass Quality Q${ev.first_ball_quality}`;
                    colorClass = "text-blue-400";
                  } else if (ev.action_type === "SUBSTITUTION") {
                    const pIn = players.find(p => p.id === ev.player_id)?.name ?? "Player";
                    desc = `Sub: ${pIn} IN`;
                    colorClass = "text-purple-400 text-[10px]";
                  }

                  return (
                    <div key={ev.id} className="flex gap-4 items-start group relative">
                      <div className={`mt-1.5 w-1.5 h-1.5 rounded-full flex-shrink-0 ${isPositive ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]' : isNegative ? 'bg-rose-500' : 'bg-slate-600'}`} />
                      <div className="flex-1 border-l border-slate-800 pl-4 py-1">
                        <div className="flex justify-between items-start">
                          <p className={`text-xs font-bold leading-none ${colorClass}`}>{desc}</p>
                          <span className="text-[10px] font-mono text-slate-600 uppercase tracking-tighter">
                            {new Date(ev.created_at!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <div className="mt-2 opacity-0 group-hover:opacity-100 transition-opacity flex gap-3">
                          <button className="text-[10px] text-blue-500 hover:text-blue-400 uppercase font-black tracking-widest" onClick={() => setEditingEvent(ev)}>Edit</button>
                          <button className="text-[10px] text-rose-600 hover:text-rose-400 uppercase font-black tracking-widest" onClick={() => deleteEvent(ev.id, ev.set_number, ev.team, ev.action_type as any)}>Del</button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="py-8 border-t border-slate-900 text-center">
          <Link href="/" className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-600 hover:text-white transition-colors">Volleyball Tracker v2.0</Link>
        </div>
      </div>

      {/* Edit Modal (Styled Dark) */}
      {editingEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-[2rem] bg-slate-900 border border-slate-800 p-8 shadow-2xl">
            <h2 className="text-xl font-black text-white mb-6 uppercase tracking-tight">Modify Event</h2>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-500 ml-1">Team</label>
                  <select
                    className="mt-1 block w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white focus:border-blue-500 outline-none"
                    value={editingEvent.team}
                    onChange={e => setEditingEvent({ ...editingEvent, team: e.target.value as "OUR" | "OPPONENT" })}
                  >
                    <option value="OUR">Our Team</option>
                    <option value="OPPONENT">Opponent</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-500 ml-1">Phase</label>
                  <select
                    className="mt-1 block w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white focus:border-blue-500 outline-none"
                    value={editingEvent.action_type}
                    onChange={e => setEditingEvent({ ...editingEvent, action_type: e.target.value as any })}
                  >
                    <option value="POINT">Point</option>
                    <option value="ERROR">Error</option>
                    <option value="TIMEOUT">Timeout</option>
                    <option value="SUBSTITUTION">Substitution</option>
                  </select>
                </div>
              </div>

              {editingEvent.team === "OUR" && (
                <div>
                  <label className="text-[10px] font-black uppercase text-slate-500 ml-1">Player Attribution</label>
                  <select
                    className="mt-1 block w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white focus:border-blue-500 outline-none"
                    value={editingEvent.player_id || ""}
                    onChange={e => setEditingEvent({ ...editingEvent, player_id: e.target.value || null })}
                  >
                    <option value="">-- Unattributed --</option>
                    {players.map(p => (
                      <option key={p.id} value={p.id}>#{p.jersey_number} {p.name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="text-[10px] font-black uppercase text-slate-500 ml-1">Action Type</label>
                <select
                  className="mt-1 block w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white focus:border-blue-500 outline-none"
                  value={editingEvent.sub_type || ""}
                  onChange={e => setEditingEvent({ ...editingEvent, sub_type: e.target.value || null })}
                >
                  <option value="">-- Standard --</option>
                  <option value="KILL">Kill</option>
                  <option value="ACE">Ace</option>
                  <option value="BLOCK">Block</option>
                  <option value="SERVICE_ERROR">Service Error</option>
                  <option value="ATTACK_ERROR">Attack Error</option>
                  <option value="BALL_HANDLING">Ball Handling</option>
                </select>
              </div>
            </div>

            <div className="mt-8 flex gap-3">
              <button
                onClick={() => setEditingEvent(null)}
                className="flex-1 rounded-2xl border border-slate-800 bg-slate-900 py-4 text-xs font-black uppercase tracking-widest text-slate-400 hover:text-white transition-all"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  const original = events.find(e => e.id === editingEvent.id);
                  if (original) {
                    saveEventEdit(original, editingEvent.team, editingEvent.action_type as any, editingEvent.player_id, editingEvent.sub_type ?? null);
                  }
                }}
                className="flex-[2] rounded-2xl bg-blue-600 py-4 text-xs font-black uppercase tracking-widest text-white hover:bg-blue-500 transition-all shadow-lg active:scale-[0.98]"
              >
                Sync Changes
              </button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
}
