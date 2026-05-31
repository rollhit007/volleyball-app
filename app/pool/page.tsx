"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "../../lib/supabase";
import type { PlayerPool } from "../../lib/types";

export default function PlayerPoolPage() {
    const [players, setPlayers] = useState<PlayerPool[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [newPlayer, setNewPlayer] = useState({ name: "", jersey_number: "", position: "" });

    const load = useCallback(async () => {
        setLoading(true);
        const { data, error: err } = await supabase.from("player_pool").select("*").order("name");
        if (err) setError(err.message);
        else setPlayers(data || []);
        setLoading(false);
    }, []);

    useEffect(() => { load(); }, [load]);

    const addPlayer = async () => {
        if (!newPlayer.name.trim()) return;
        setBusy(true);
        const { error: err } = await supabase.from("player_pool").insert(newPlayer);
        if (err) setError(err.message);
        else {
            setNewPlayer({ name: "", jersey_number: "", position: "" });
            load();
        }
        setBusy(false);
    };

    const deletePlayer = async (id: string) => {
        if (!confirm("Remove this player from the global pool?")) return;
        setBusy(true);
        const { error: err } = await supabase.from("player_pool").delete().eq("id", id);
        if (err) setError(err.message);
        else load();
        setBusy(false);
    };

    const POSITION_OPTIONS = [
        { value: "setter", label: "Setter" },
        { value: "middle", label: "Middle" },
        { value: "wing", label: "Wing" },
        { value: "opposite", label: "Opposite" },
        { value: "libero", label: "Libero" },
    ];

    if (loading) {
        return (
            <main className="min-h-screen bg-slate-950 p-6 flex items-center justify-center">
                <div className="w-12 h-12 border-4 border-blue-500/20 border-t-blue-500 rounded-full animate-spin" />
            </main>
        );
    }

    return (
        <main className="min-h-screen bg-slate-950 text-slate-100 p-6 lg:p-12 font-sans">
            <div className="mx-auto max-w-4xl">
                <Link href="/" className="inline-flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-blue-400 transition-colors uppercase tracking-widest mb-8">
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M15 19l-7-7 7-7" />
                    </svg>
                    Dashboard
                </Link>
                <h1 className="text-6xl font-black text-white tracking-tighter mb-12 uppercase">Player Pool</h1>

                {error && (
                    <div className="mb-8 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 font-bold">
                        {error}
                    </div>
                )}

                <section className="mb-12 p-8 rounded-[2rem] border border-slate-800 bg-slate-900/40 shadow-2xl">
                    <h2 className="text-xs font-black uppercase tracking-[0.3em] text-slate-500 mb-6">Create New Template</h2>
                    <div className="flex flex-wrap gap-4">
                        <input
                            type="text"
                            placeholder="Full Name"
                            value={newPlayer.name}
                            onChange={(e) => setNewPlayer({ ...newPlayer, name: e.target.value })}
                            className="flex-1 min-w-[200px] bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                        />
                        <input
                            type="text"
                            placeholder="#"
                            value={newPlayer.jersey_number}
                            onChange={(e) => setNewPlayer({ ...newPlayer, jersey_number: e.target.value })}
                            className="w-20 bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-white text-center font-bold"
                        />
                        <div className="flex flex-wrap gap-2 items-center bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 flex-1">
                            {POSITION_OPTIONS.map(o => {
                                const isSelected = newPlayer.position?.split(",").includes(o.value);
                                return (
                                    <button
                                        key={o.value}
                                        onClick={() => {
                                            const current = newPlayer.position ? newPlayer.position.split(",").filter(Boolean) : [];
                                            const next = isSelected ? current.filter(p => p !== o.value) : [...current, o.value];
                                            setNewPlayer({ ...newPlayer, position: next.join(",") });
                                        }}
                                        className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all ${isSelected ? 'bg-blue-600 text-white' : 'bg-slate-900 text-slate-500 hover:text-slate-300'}`}
                                    >
                                        {o.label}
                                    </button>
                                );
                            })}
                        </div>
                        <button
                            onClick={addPlayer}
                            disabled={busy || !newPlayer.name}
                            className="px-8 py-3 rounded-xl bg-blue-600 font-black uppercase tracking-widest text-sm hover:bg-blue-500 transition-all disabled:opacity-50 shadow-lg shadow-blue-900/20"
                        >
                            Add to Pool
                        </button>
                    </div>
                </section>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {players.length === 0 ? (
                        <div className="md:col-span-2 p-12 text-center rounded-3xl border border-dashed border-slate-800 bg-slate-900/10">
                            <p className="text-slate-500 font-bold uppercase tracking-widest text-xs">Your library is empty</p>
                        </div>
                    ) : (
                        players.map(p => (
                            <div key={p.id} className="group flex items-center justify-between p-6 rounded-3xl bg-slate-900/20 border border-slate-800 hover:border-slate-700 transition-all hover:bg-slate-900/40">
                                <div className="flex items-center gap-4">
                                    <div className="w-12 h-12 rounded-full bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400 font-black text-lg">
                                        {p.jersey_number || "?"}
                                    </div>
                                    <div>
                                        <p className="font-black text-white group-hover:text-blue-400 transition-colors uppercase tracking-tight">{p.name}</p>
                                        <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mt-1 flex gap-1 flex-wrap">
                                            {p.position ? p.position.split(",").map(pos => POSITION_OPTIONS.find(o => o.value === pos)?.label || pos).join(" · ") : "Flexible"}
                                        </p>
                                    </div>
                                </div>
                                <button onClick={() => deletePlayer(p.id)} className="p-2 text-slate-600 hover:text-rose-500 transition-colors opacity-0 group-hover:opacity-100">
                                    <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                </button>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </main>
    );
}
