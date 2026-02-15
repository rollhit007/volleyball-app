"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";

type PlayerRow = {
  id: string;
  name: string;
  points: number;
  errors: number;
  created_at?: string;
};

type ActionRow = {
  id: string;
  created_at: string;
  player_id: string;
  action_type: "POINT" | "ERROR";
};

export default function Home() {
  const [players, setPlayers] = useState<PlayerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  async function loadPlayers() {
    setLoading(true);
    const { data, error } = await supabase
      .from("players")
      .select("id,name,points,errors,created_at")
      .order("created_at", { ascending: true });

    if (error) {
      console.error("loadPlayers error:", error);
      alert("Failed to load players. Check console.");
      setLoading(false);
      return;
    }

    setPlayers(data ?? []);
    setLoading(false);
  }

  useEffect(() => {
    loadPlayers();
  }, []);

  async function addAction(playerId: string, type: "POINT" | "ERROR") {
    if (busy) return;
    setBusy(true);

    const current = players.find((p) => p.id === playerId);
    if (!current) {
      setBusy(false);
      return;
    }

    const field = type === "POINT" ? "points" : "errors";
    const nextValue = (current[field] ?? 0) + 1;

    // 1) Log the action
    const { error: actionErr } = await supabase
      .from("actions")
      .insert({ player_id: playerId, action_type: type });

    if (actionErr) {
      console.error("insert action error:", actionErr);
      alert("Failed to log action. Check console.");
      setBusy(false);
      return;
    }

    // 2) Update the player counter
    const { error: updErr } = await supabase
      .from("players")
      .update({ [field]: nextValue })
      .eq("id", playerId);

    if (updErr) {
      console.error("update player error:", updErr);
      alert("Failed to update player. Check console.");
      setBusy(false);
      return;
    }

    // Update UI
    setPlayers((prev) =>
      prev.map((p) => (p.id === playerId ? { ...p, [field]: nextValue } : p))
    );

    setBusy(false);
  }

  async function undoLast() {
    if (busy) return;
    setBusy(true);

    // Get most recent action
    const { data: actions, error: fetchErr } = await supabase
      .from("actions")
      .select("id,created_at,player_id,action_type")
      .order("created_at", { ascending: false })
      .limit(1);

    if (fetchErr) {
      console.error("fetch last action error:", fetchErr);
      alert("Failed to fetch last action. Check console.");
      setBusy(false);
      return;
    }

    const last = (actions?.[0] as ActionRow | undefined);
    if (!last) {
      setBusy(false);
      return; // nothing to undo
    }

    const player = players.find((p) => p.id === last.player_id);
    if (!player) {
      // still delete the action if player missing
      await supabase.from("actions").delete().eq("id", last.id);
      setBusy(false);
      return;
    }

    const field = last.action_type === "POINT" ? "points" : "errors";
    const nextValue = Math.max(0, (player[field] ?? 0) - 1);

    // 1) Delete the action row
    const { error: delErr } = await supabase.from("actions").delete().eq("id", last.id);
    if (delErr) {
      console.error("delete action error:", delErr);
      alert("Failed to undo (delete action). Check console.");
      setBusy(false);
      return;
    }

    // 2) Update the player counter
    const { error: updErr } = await supabase
      .from("players")
      .update({ [field]: nextValue })
      .eq("id", last.player_id);

    if (updErr) {
      console.error("update player after undo error:", updErr);
      alert("Failed to undo (update player). Check console.");
      setBusy(false);
      return;
    }

    // Update UI
    setPlayers((prev) =>
      prev.map((p) => (p.id === last.player_id ? { ...p, [field]: nextValue } : p))
    );

    setBusy(false);
  }

  const totals = useMemo(() => {
    const points = players.reduce((s, p) => s + (p.points ?? 0), 0);
    const errors = players.reduce((s, p) => s + (p.errors ?? 0), 0);
    return { points, errors };
  }, [players]);

  return (
    <main className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-4xl font-bold text-slate-900">Volleyball Stats</h1>
            <p className="mt-1 text-slate-600">Saving to Supabase ✅</p>
            <p className="mt-3 text-sm text-slate-500">
              Team totals — Points: <span className="font-semibold">{totals.points}</span> · Errors:{" "}
              <span className="font-semibold">{totals.errors}</span>
            </p>
          </div>

          <div className="flex gap-3">
            <button
              onClick={undoLast}
              disabled={busy}
              className="rounded-2xl bg-slate-900 px-5 py-3 text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
            >
              Undo Last Action
            </button>
            <button
              onClick={loadPlayers}
              disabled={busy}
              className="rounded-2xl border border-slate-300 bg-white px-5 py-3 text-slate-900 shadow-sm hover:bg-slate-100 disabled:opacity-60"
            >
              Refresh from DB
            </button>
          </div>
        </div>

        {loading ? (
          <p className="mt-8 text-slate-600">Loading players...</p>
        ) : (
          <div className="mt-8 space-y-5">
            {players.map((p) => (
              <div
                key={p.id}
                className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="text-xl font-semibold text-slate-900">{p.name}</div>
                    <div className="mt-1 text-slate-600">
                      Points: <span className="font-semibold">{p.points}</span> · Errors:{" "}
                      <span className="font-semibold">{p.errors}</span>
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <button
                      onClick={() => addAction(p.id, "POINT")}
                      disabled={busy}
                      className="rounded-2xl bg-emerald-600 px-5 py-3 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      + Point
                    </button>
                    <button
                      onClick={() => addAction(p.id, "ERROR")}
                      disabled={busy}
                      className="rounded-2xl bg-rose-600 px-5 py-3 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                    >
                      + Error
                    </button>
                  </div>
                </div>
              </div>
            ))}

            {players.length === 0 && (
              <p className="text-slate-600">
                No players found. Add rows in Supabase Table Editor → players.
              </p>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
