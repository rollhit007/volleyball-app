import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import Groq from "groq-sdk";

const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

const groqApiKey = process.env.GROQ_API_KEY;

/* ────────────────────────────────────────────
   Types
   ──────────────────────────────────────────── */

type ChartType = "bar" | "pie" | "table" | "number";
type ChartDatum = { label: string; value: number; color?: string };

type ChatResponse = {
    reply: string;
    chartData?: ChartDatum[];
    chartType?: ChartType;
};

type GameEvent = {
    id: string;
    game_id: string;
    set_number: number;
    team: "OUR" | "OPPONENT";
    action_type: string;
    player_id: string | null;
    first_ball_quality: number | null;
    sub_type: string | null;
    video_timestamp: number | null;
    created_at: string;
};

type PlayerRow = { id: string; name: string; jersey_number: string; position?: string };
type GameRow = { id: string; season_id: string; opponent_name: string; match_date: string; game_type?: string };
type SetScoreRow = { id: string; game_id: string; set_number: number; our_score: number; opponent_score: number };

/* ────────────────────────────────────────────
   Stat Computation Helpers
   ──────────────────────────────────────────── */

const COLORS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#ec4899", "#06b6d4", "#84cc16"];

function computePlayerStats(events: GameEvent[], playerId: string) {
    const mine = events.filter((e) => e.player_id === playerId);
    const points = mine.filter((e) => e.team === "OUR" && e.action_type === "POINT").length;
    const kills = mine.filter((e) => e.team === "OUR" && e.sub_type === "KILL").length;
    const aces = mine.filter((e) => e.team === "OUR" && e.sub_type === "ACE").length;
    const blocks = mine.filter((e) => e.team === "OUR" && e.sub_type === "BLOCK").length;
    const errors = mine.filter((e) => e.team === "OUR" && e.action_type === "ERROR").length;
    const serviceErrors = mine.filter((e) => e.team === "OUR" && e.sub_type === "SERVICE_ERROR").length;
    const attackErrors = mine.filter((e) => e.team === "OUR" && e.sub_type === "ATTACK_ERROR").length;
    const firstBalls = mine.filter((e) => e.action_type === "FIRST_BALL").map((e) => (e.first_ball_quality === -1 ? 0 : e.first_ball_quality ?? 0));
    const passingAvg = firstBalls.length > 0 ? firstBalls.reduce((a, b) => a + b, 0) / firstBalls.length : null;
    return { points, kills, aces, blocks, errors, serviceErrors, attackErrors, passingAvg, passingAttempts: firstBalls.length };
}

function computeTeamStats(events: GameEvent[]) {
    const ourPoints = events.filter((e) => e.team === "OUR" && e.action_type === "POINT").length;
    const ourErrors = events.filter((e) => e.team === "OUR" && e.action_type === "ERROR").length;
    const oppPoints = events.filter((e) => e.team === "OPPONENT" && e.action_type === "POINT").length;
    const oppErrors = events.filter((e) => e.team === "OPPONENT" && e.action_type === "ERROR").length;
    const kills = events.filter((e) => e.team === "OUR" && e.sub_type === "KILL").length;
    const aces = events.filter((e) => e.team === "OUR" && e.sub_type === "ACE").length;
    const blocks = events.filter((e) => e.team === "OUR" && e.sub_type === "BLOCK").length;
    const firstBalls = events.filter((e) => e.action_type === "FIRST_BALL").map((e) => (e.first_ball_quality === -1 ? 0 : e.first_ball_quality ?? 0));
    const passingAvg = firstBalls.length > 0 ? firstBalls.reduce((a, b) => a + b, 0) / firstBalls.length : null;
    return { ourPoints, ourErrors, oppPoints, oppErrors, kills, aces, blocks, passingAvg, passingAttempts: firstBalls.length };
}

function computeSideOutRate(events: GameEvent[]): number | null {
    const receiveRallies = events.filter((e) => e.action_type === "FIRST_BALL").length;
    if (receiveRallies === 0) return null;
    const ourPoints = events.filter((e) => e.team === "OUR" && e.action_type === "POINT").length;
    const aces = events.filter((e) => e.team === "OUR" && e.sub_type === "ACE").length;
    const receivePoints = ourPoints - aces;
    return (receivePoints / receiveRallies) * 100;
}

/* ────────────────────────────────────────────
   Data Fetching
   ──────────────────────────────────────────── */

async function fetchAllGames(): Promise<GameRow[]> {
    const { data } = await supabase.from("games").select("id, season_id, opponent_name, match_date, game_type").order("match_date", { ascending: false });
    return (data ?? []) as GameRow[];
}

async function fetchGameEvents(gameId: string): Promise<GameEvent[]> {
    const { data } = await supabase.from("game_events").select("*").eq("game_id", gameId).order("created_at");
    return (data ?? []) as GameEvent[];
}

async function fetchSetScores(gameId: string): Promise<SetScoreRow[]> {
    const { data } = await supabase.from("set_scores").select("*").eq("game_id", gameId).order("set_number");
    return (data ?? []) as SetScoreRow[];
}

async function fetchAllPlayers(): Promise<PlayerRow[]> {
    const { data } = await supabase.from("player_pool").select("*").order("name");
    return (data ?? []) as PlayerRow[];
}

/* ────────────────────────────────────────────
   Build Data Context for LLM
   ──────────────────────────────────────────── */

async function buildDataContext(): Promise<string> {
    const [games, players] = await Promise.all([fetchAllGames(), fetchAllPlayers()]);

    const gameContextParts: string[] = [];
    for (const game of games) {
        const [events, scores] = await Promise.all([fetchGameEvents(game.id), fetchSetScores(game.id)]);
        const ts = computeTeamStats(events);
        const sideOut = computeSideOutRate(events);
        const scoreStr = scores.map((s) => `Set ${s.set_number}: ${s.our_score}-${s.opponent_score}`).join(", ");

        const playerStatsList = players
            .map((p) => {
                const ps = computePlayerStats(events, p.id);
                if (ps.points === 0 && ps.errors === 0 && ps.passingAttempts === 0) return null;
                return `    ${p.name} (#${p.jersey_number}): ${ps.points}pts (${ps.kills}K, ${ps.aces}A, ${ps.blocks}B), ${ps.errors}err (${ps.serviceErrors}SE, ${ps.attackErrors}AE), pass=${ps.passingAvg !== null ? ps.passingAvg.toFixed(2) : "N/A"} (${ps.passingAttempts} attempts)`;
            })
            .filter(Boolean);

        gameContextParts.push(
            `GAME vs ${game.opponent_name} (${game.match_date}, ${game.game_type || "SEASON_MATCH"}):\n` +
            `  Scores: ${scoreStr || "No scores recorded"}\n` +
            `  Team Stats: ${ts.ourPoints}pts, ${ts.ourErrors}err, ${ts.kills}kills, ${ts.aces}aces, ${ts.blocks}blocks, pass=${ts.passingAvg?.toFixed(2) ?? "N/A"}, side-out=${sideOut !== null ? sideOut.toFixed(1) + "%" : "N/A"}\n` +
            `  Opp Stats: ${ts.oppPoints}pts, ${ts.oppErrors}err\n` +
            (playerStatsList.length > 0 ? `  Player Breakdown:\n${playerStatsList.join("\n")}` : "  No player data")
        );
    }

    return `VOLLEYBALL TEAM DATA CONTEXT:

Players in pool: ${players.map((p) => `${p.name} (#${p.jersey_number}${p.position ? ", " + p.position : ""})`).join("; ")}

Total games: ${games.length}

${gameContextParts.join("\n\n")}`;
}

/* ────────────────────────────────────────────
   Groq LLM Chat
   ──────────────────────────────────────────── */

const SYSTEM_PROMPT = `You are a volleyball stats assistant embedded in a team's stats tracking app. You have access to all the team's game data which is provided below.

Your job is to:
1. Answer questions about the game data accurately, using the exact numbers from the context.
2. Compare stats across games or players when asked.
3. Perform calculations (ratios, percentages, differences) when requested.
4. Suggest insights proactively.

RESPONSE FORMAT:
You MUST respond with valid JSON in this exact format, with no extra text or markdown codeblocks outside the JSON:
{
  "reply": "Your natural language response with markdown bold (**text**) for emphasis. Use bullet points and newlines for readability.",
  "chartData": [{"label": "Label", "value": 123, "color": "#hex"}],
  "chartType": "bar" | "pie" | "table" | "number"
}

Chart guidelines:
- Use "bar" for comparisons (players, games, stats side by side)
- Use "pie" for distributions (point types, error types)
- Use "table" for detailed multi-column data
- Use "number" for single highlight values
- Omit chartData/chartType if the response is purely conversational
- Always use these colors in order: #3b82f6, #10b981, #f59e0b, #ef4444, #8b5cf6, #ec4899, #06b6d4, #84cc16
- For comparison charts between two things, use #3b82f6 and #10b981

Keep responses concise but conversational. Use emoji sparingly. Format numbers to 1-2 decimal places.

IMPORTANT: Only use data from the context below. If data is not available, say so clearly. Respond ONLY with raw JSON matching the required schema.`;

async function chatWithGroq(userMessage: string, dataContext: string, history: Array<{ role: string; text: string }>): Promise<ChatResponse> {
    if (!groqApiKey) {
        return { reply: "⚠️ Groq API key not configured. Add `GROQ_API_KEY` to your `.env.local` file.\n\nGet a free key at: **https://console.groq.com/keys**" };
    }

    const groq = new Groq({ apiKey: groqApiKey });

    const messages: any[] = [
        { role: "system", content: `${SYSTEM_PROMPT}\n\n--- DATA CONTEXT ---\n${dataContext}\n--- END DATA CONTEXT ---` }
    ];

    for (const msg of history) {
        messages.push({
            role: msg.role === "user" ? "user" : "assistant",
            content: msg.text
        });
    }

    messages.push({ role: "user", content: userMessage });

    try {
        const chatCompletion = await groq.chat.completions.create({
            messages,
            model: "llama-3.1-8b-instant", // Llama 3.1 8B is blazing fast and easily handles JSON
            temperature: 0.2,
            max_tokens: 1024,
            response_format: { type: "json_object" }
        });

        const textContent = chatCompletion.choices[0]?.message?.content || "{}";

        try {
            const parsed = JSON.parse(textContent);
            return {
                reply: parsed.reply || textContent,
                chartData: parsed.chartData,
                chartType: parsed.chartType,
            };
        } catch {
            return { reply: textContent };
        }
    } catch (error: any) {
        console.error("Groq API error:", error);
        if (error.message?.includes("API key")) {
            return { reply: "⚠️ Invalid Groq API key. Please check your `GROQ_API_KEY` in `.env.local`.\n\nGet a free key at: **https://console.groq.com/keys**" };
        }
        return { reply: `⚠️ AI service error: ${error.message || "Unknown error"}. Trying again might help.` };
    }
}

/* ────────────────────────────────────────────
   Main Handler
   ──────────────────────────────────────────── */

export async function POST(req: NextRequest) {
    try {
        const body = await req.json();
        const message: string = body.message ?? "";
        const history: Array<{ role: string; text: string }> = body.history ?? [];

        if (!message.trim()) {
            return NextResponse.json({
                reply: "👋 Hey! Ask me anything about your game data.\n\nTry: **\"how did Joel do vs SP?\"**, **\"compare our side-out rate across all games\"**, or **\"who was our best scorer?\"**",
            });
        }

        // Build data context from Supabase
        const dataContext = await buildDataContext();

        // Chat with Groq
        const response = await chatWithGroq(message, dataContext, history);

        return NextResponse.json(response);
    } catch (error: any) {
        console.error("Chat API error:", error);
        return NextResponse.json(
            { reply: `⚠️ Something went wrong: ${error.message || "Unknown error"}` },
            { status: 500 }
        );
    }
}
