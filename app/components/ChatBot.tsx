"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    Tooltip,
    ResponsiveContainer,
    PieChart,
    Pie,
    Cell,
    Legend,
} from "recharts";

/* ────────────────────────────────────────────
   Types
   ──────────────────────────────────────────── */

type ChartType = "bar" | "pie" | "table" | "number";
type ChartDatum = { label: string; value: number; color?: string };

type ChatMessage = {
    id: string;
    role: "user" | "bot";
    text: string;
    chartData?: ChartDatum[];
    chartType?: ChartType;
};

const DEFAULT_COLORS = [
    "#3b82f6",
    "#10b981",
    "#f59e0b",
    "#ef4444",
    "#8b5cf6",
    "#ec4899",
    "#06b6d4",
    "#84cc16",
];

/* ────────────────────────────────────────────
   Inline Chart renderers
   ──────────────────────────────────────────── */

function MiniBarChart({ data }: { data: ChartDatum[] }) {
    return (
        <div className="w-full h-[180px] mt-3">
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 4, right: 4, bottom: 4, left: -20 }}>
                    <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "#94a3b8", fontSize: 9 }}
                        interval={0}
                        angle={-30}
                        textAnchor="end"
                        height={50}
                    />
                    <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "#64748b", fontSize: 9 }}
                        width={30}
                    />
                    <Tooltip
                        cursor={{ fill: "rgba(30,41,59,0.5)" }}
                        contentStyle={{
                            backgroundColor: "#0f172a",
                            border: "1px solid #1e293b",
                            borderRadius: "8px",
                            fontSize: "11px",
                        }}
                    />
                    <Bar dataKey="value" radius={[3, 3, 0, 0]}>
                        {data.map((entry, i) => (
                            <Cell
                                key={i}
                                fill={entry.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length]}
                            />
                        ))}
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
        </div>
    );
}

function MiniPieChart({ data }: { data: ChartDatum[] }) {
    return (
        <div className="w-full h-[180px] mt-3">
            <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                    <Pie
                        data={data}
                        dataKey="value"
                        nameKey="label"
                        innerRadius={40}
                        outerRadius={60}
                        paddingAngle={4}
                    >
                        {data.map((entry, i) => (
                            <Cell
                                key={i}
                                fill={entry.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length]}
                            />
                        ))}
                    </Pie>
                    <Tooltip
                        contentStyle={{
                            backgroundColor: "#0f172a",
                            border: "1px solid #1e293b",
                            borderRadius: "8px",
                            fontSize: "11px",
                        }}
                    />
                    <Legend
                        verticalAlign="bottom"
                        height={28}
                        iconSize={8}
                        wrapperStyle={{ fontSize: "9px" }}
                    />
                </PieChart>
            </ResponsiveContainer>
        </div>
    );
}

function MiniTable({ data }: { data: ChartDatum[] }) {
    return (
        <div className="mt-3 overflow-x-auto">
            <table className="w-full text-xs">
                <thead>
                    <tr className="border-b border-slate-700">
                        <th className="py-1.5 px-2 text-left text-slate-400 font-bold uppercase tracking-wider text-[9px]">
                            Label
                        </th>
                        <th className="py-1.5 px-2 text-right text-slate-400 font-bold uppercase tracking-wider text-[9px]">
                            Value
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {data.map((d, i) => (
                        <tr key={i} className="border-b border-slate-800/50">
                            <td className="py-1.5 px-2 text-slate-300">{d.label}</td>
                            <td className="py-1.5 px-2 text-right font-mono font-bold text-white">
                                {typeof d.value === "number" && d.value % 1 !== 0
                                    ? d.value.toFixed(2)
                                    : d.value}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function BigNumber({ data }: { data: ChartDatum[] }) {
    const d = data[0];
    if (!d) return null;
    return (
        <div className="mt-3 text-center">
            <p className="text-3xl font-black text-white">
                {typeof d.value === "number" && d.value % 1 !== 0
                    ? d.value.toFixed(2)
                    : d.value}
            </p>
            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-1">
                {d.label}
            </p>
        </div>
    );
}

function InlineChart({
    chartData,
    chartType,
}: {
    chartData: ChartDatum[];
    chartType: ChartType;
}) {
    if (!chartData || chartData.length === 0) return null;
    switch (chartType) {
        case "bar":
            return <MiniBarChart data={chartData} />;
        case "pie":
            return <MiniPieChart data={chartData} />;
        case "table":
            return <MiniTable data={chartData} />;
        case "number":
            return <BigNumber data={chartData} />;
        default:
            return <MiniBarChart data={chartData} />;
    }
}

/* ────────────────────────────────────────────
   Markdown-light renderer (bold only)
   ──────────────────────────────────────────── */

function renderMarkdown(text: string) {
    return text.split("\n").map((line, i) => {
        // Replace **bold** with <strong>
        const parts = line.split(/(\*\*[^*]+\*\*)/g).map((chunk, j) => {
            if (chunk.startsWith("**") && chunk.endsWith("**")) {
                return (
                    <strong key={j} className="font-bold text-white">
                        {chunk.slice(2, -2)}
                    </strong>
                );
            }
            return <span key={j}>{chunk}</span>;
        });
        return (
            <span key={i}>
                {parts}
                {i < text.split("\n").length - 1 && <br />}
            </span>
        );
    });
}

/* ────────────────────────────────────────────
   ChatBot Component
   ──────────────────────────────────────────── */

export default function ChatBot() {
    const [isOpen, setIsOpen] = useState(false);
    const [messages, setMessages] = useState<ChatMessage[]>([
        {
            id: "welcome",
            role: "bot",
            text: '👋 Hey! I\'m your AI stats assistant (powered by Groq 🚀). Ask me anything about your game data!\n\nTry: **"how did we do vs SP?"**, **"compare passing across games"**, or **"who scored the most?"**',
        },
    ]);
    const [input, setInput] = useState("");
    const [isLoading, setIsLoading] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);

    const scrollToBottom = useCallback(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, []);

    useEffect(() => {
        scrollToBottom();
    }, [messages, scrollToBottom]);

    useEffect(() => {
        if (isOpen) {
            setTimeout(() => inputRef.current?.focus(), 100);
        }
    }, [isOpen]);

    const sendMessage = async () => {
        const text = input.trim();
        if (!text || isLoading) return;

        const userMsg: ChatMessage = {
            id: Date.now().toString(),
            role: "user",
            text,
        };
        setMessages((prev) => [...prev, userMsg]);
        setInput("");
        setIsLoading(true);

        try {
            // Build conversation history for multi-turn context (last 10 messages)
            const currentMessages = [...messages, userMsg];
            const history = currentMessages
                .filter((m) => m.id !== "welcome")
                .slice(-10)
                .map((m) => ({ role: m.role === "user" ? "user" : "bot", text: m.text }));

            const res = await fetch("/api/chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ message: text, history: history.slice(0, -1) }),
            });
            const data = await res.json();
            const botMsg: ChatMessage = {
                id: (Date.now() + 1).toString(),
                role: "bot",
                text: data.reply || "Sorry, I couldn't process that.",
                chartData: data.chartData,
                chartType: data.chartType,
            };
            setMessages((prev) => [...prev, botMsg]);
        } catch {
            setMessages((prev) => [
                ...prev,
                {
                    id: (Date.now() + 1).toString(),
                    role: "bot",
                    text: "⚠️ Failed to reach the server. Please try again.",
                },
            ]);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <>
            {/* ── Floating Button ── */}
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="fixed bottom-6 right-6 z-[9999] w-12 h-12 rounded-full bg-gradient-to-br from-blue-600 to-blue-700 text-white shadow-xl shadow-blue-900/40 hover:shadow-blue-800/60 hover:scale-105 active:scale-95 transition-all duration-300 flex items-center justify-center group"
                aria-label="Toggle chat"
                id="chatbot-toggle"
            >
                {isOpen ? (
                    /* X icon */
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="w-5 h-5 transition-transform duration-200"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M6 18L18 6M6 6l12 12"
                        />
                    </svg>
                ) : (
                    /* Chat icon */
                    <svg
                        xmlns="http://www.w3.org/2000/svg"
                        className="w-6 h-6 transition-transform duration-200 group-hover:scale-110"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                        />
                    </svg>
                )}
                {/* Pulse ring */}
                {!isOpen && (
                    <span className="absolute inline-flex h-full w-full rounded-full bg-blue-500 opacity-20 animate-ping" />
                )}
            </button>

            {/* ── Chat Panel ── */}
            <div
                className={`fixed bottom-28 right-6 z-[9998] w-[440px] max-w-[calc(100vw-3rem)] flex flex-col rounded-3xl border border-slate-800 bg-slate-900/95 backdrop-blur-2xl shadow-2xl shadow-black/60 transition-all duration-300 origin-bottom-right ${isOpen
                    ? "scale-100 opacity-100 pointer-events-auto translate-y-0"
                    : "scale-90 opacity-0 pointer-events-none translate-y-4"
                    }`}
                style={{ maxHeight: "min(75vh, 650px)" }}
                id="chatbot-panel"
            >
                {/* Header */}
                <div className="flex items-center gap-4 px-6 py-5 border-b border-slate-800/80 flex-shrink-0 bg-slate-900/50 rounded-t-3xl">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-emerald-500 flex items-center justify-center shadow-lg shadow-blue-900/40">
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            className="w-5 h-5 text-white"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2.5}
                                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                            />
                        </svg>
                    </div>
                    <div>
                        <h3 className="text-base font-black text-white tracking-tight">
                            AI Stats Assistant
                        </h3>
                        <p className="text-[11px] text-emerald-400 font-bold uppercase tracking-widest mt-0.5">
                            Powered by Groq
                        </p>
                    </div>
                </div>

                {/* Messages */}
                <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6 min-h-0 custom-scrollbar">
                    {messages.map((msg) => (
                        <div
                            key={msg.id}
                            className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"
                                }`}
                        >
                            <div
                                className={`max-w-[85%] rounded-2xl px-4 py-3 ${msg.role === "user"
                                    ? "bg-blue-600 text-white rounded-br-md"
                                    : "bg-slate-800/80 text-slate-300 rounded-bl-md border border-slate-700/50"
                                    }`}
                            >
                                <div className="text-[14px] leading-relaxed whitespace-pre-wrap">
                                    {msg.role === "bot" ? renderMarkdown(msg.text) : msg.text}
                                </div>
                                {msg.chartData && msg.chartType && (
                                    <InlineChart
                                        chartData={msg.chartData}
                                        chartType={msg.chartType}
                                    />
                                )}
                            </div>
                        </div>
                    ))}

                    {/* Loading indicator */}
                    {isLoading && (
                        <div className="flex justify-start">
                            <div className="bg-slate-800/80 rounded-2xl rounded-bl-md px-4 py-3 border border-slate-700/50">
                                <div className="flex items-center gap-1.5">
                                    <span className="w-2 h-2 rounded-full bg-blue-500 animate-bounce" style={{ animationDelay: "0ms" }} />
                                    <span className="w-2 h-2 rounded-full bg-blue-500 animate-bounce" style={{ animationDelay: "150ms" }} />
                                    <span className="w-2 h-2 rounded-full bg-blue-500 animate-bounce" style={{ animationDelay: "300ms" }} />
                                </div>
                            </div>
                        </div>
                    )}
                    <div ref={messagesEndRef} />
                </div>

                {/* Input */}
                <div className="flex-shrink-0 px-5 py-4 border-t border-slate-800/80 bg-slate-900/50 rounded-b-3xl">
                    <div className="flex gap-3">
                        <input
                            ref={inputRef}
                            type="text"
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey) {
                                    e.preventDefault();
                                    sendMessage();
                                }
                            }}
                            placeholder="Ask me anything..."
                            className="flex-1 rounded-2xl border border-slate-700 bg-slate-800/80 px-5 py-3.5 text-[15px] text-white placeholder-slate-400 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all shadow-inner"
                            disabled={isLoading}
                            id="chatbot-input"
                        />
                        <button
                            onClick={sendMessage}
                            disabled={isLoading || !input.trim()}
                            className="w-14 h-14 rounded-2xl bg-blue-600 text-white flex items-center justify-center hover:bg-blue-500 disabled:opacity-50 disabled:hover:bg-blue-600 transition-all active:scale-95 flex-shrink-0 shadow-lg shadow-blue-900/30"
                            id="chatbot-send"
                        >
                            <svg
                                xmlns="http://www.w3.org/2000/svg"
                                className="w-6 h-6 ml-1"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2.5}
                                    d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                                />
                            </svg>
                        </button>
                    </div>
                </div>
            </div>
        </>
    );
}
