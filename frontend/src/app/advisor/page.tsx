"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Atom,
  Bot,
  Briefcase,
  Check,
  Coins,
  Copy,
  Cpu,
  GitCompare,
  Landmark,
  Rocket,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Train,
  TrendingUp,
  User,
  Zap,
} from "lucide-react";

import { FormattedAdvisorMessage } from "@/components/advisor/FormattedAdvisorMessage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { marketApi } from "@/lib/api";
import type { AIModelOption } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  model?: string;
  engine?: string;
  tickers?: string[];
}

type PromptCategory = "all" | "themes" | "portfolio" | "stocks" | "ipo";

interface SuggestionItem {
  label: string;
  prompt: string;
  category: Exclude<PromptCategory, "all">;
  badge?: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}

const WELCOME_MESSAGE: ChatTurn = {
  role: "assistant",
  content: [
    "### Namaste! Welcome to MarketMitra AI Financial Advisor",
    "**Developed by Aishwar** · Powered by **Google Gemini** & grounded in your **real portfolio holdings**, live NSE/BSE/MCX stock metrics, and active IPO GMP data.",
    "- **Nuclear, Defence & Theme Baskets:** Tap **Analyse Nuclear Stocks** below to evaluate NTPC, BHEL, MTARTECH, L&T, Tata Power & HCC with AI scores and risk levels.",
    "- **Portfolio P&L & Risk Diagnostics:** Ask me to review your live holdings, today's gain/loss, sector concentration, and rebalancing ideas.",
    "- **IPO & Peer Comparison:** Compare peers side-by-side (`TCS vs INFY`), screen stocks under `₹500`, or check IPO allotment odds.",
    "> **Note:** Educational analysis developed by Aishwar — grounded in your real portfolio holdings & live market metrics (not SEBI-registered financial advice).",
  ].join("\n\n"),
  model: "gemini",
  engine: "gemini-portfolio-rag",
  tickers: ["NTPC", "BHEL", "MTARTECH", "LT", "RELIANCE", "TCS"],
};

const PROMPT_CATEGORIES: ReadonlyArray<{ id: PromptCategory; label: string; dot: string }> = [
  { id: "all", label: "All Prompts", dot: "bg-sky-500" },
  { id: "themes", label: "Nuclear & Themes", dot: "bg-amber-500" },
  { id: "portfolio", label: "Portfolio & Risk", dot: "bg-emerald-500" },
  { id: "stocks", label: "Stock Picks & Compare", dot: "bg-indigo-500" },
  { id: "ipo", label: "IPOs & Dividends", dot: "bg-fuchsia-500" },
];

const QUICK_PROMPTS: SuggestionItem[] = [
  {
    label: "Analyse Nuclear Stocks",
    prompt: "Analyse Indian nuclear energy and reactor equipment stocks like NTPC, BHEL, MTARTECH, L&T, Tata Power, and HCC with AI scores, valuations, and risks.",
    category: "themes",
    badge: "Hot",
    icon: Atom,
    tone: "border-amber-500/45 bg-gradient-to-r from-amber-500/20 via-orange-500/15 to-rose-500/10 text-amber-900 dark:text-amber-200 hover:border-amber-500/70 hover:shadow-amber-500/15",
  },
  {
    label: "Review Portfolio P&L & Risk",
    prompt: "Review my portfolio holdings, today gain/loss, sector risk and suggest improvements.",
    category: "portfolio",
    icon: Briefcase,
    tone: "border-sky-500/40 bg-gradient-to-r from-sky-500/15 to-blue-500/15 text-sky-900 dark:text-sky-200 hover:border-sky-500/70",
  },
  {
    label: "Best Defence Stocks",
    prompt: "Best defence and aerospace stocks in India to track with AI scores.",
    category: "themes",
    icon: ShieldCheck,
    tone: "border-indigo-500/40 bg-gradient-to-r from-indigo-500/15 to-violet-500/15 text-indigo-900 dark:text-indigo-200 hover:border-indigo-500/70",
  },
  {
    label: "Best Railway Stocks",
    prompt: "Analyse top Indian railway stocks like RVNL, IRCTC, and IRFC.",
    category: "themes",
    icon: Train,
    tone: "border-teal-500/40 bg-gradient-to-r from-teal-500/15 to-emerald-500/15 text-teal-900 dark:text-teal-200 hover:border-teal-500/70",
  },
  {
    label: "Analyze Tata Motors",
    prompt: "Should I buy Tata Motors?",
    category: "stocks",
    icon: TrendingUp,
    tone: "border-emerald-500/40 bg-gradient-to-r from-emerald-500/15 to-green-500/15 text-emerald-900 dark:text-emerald-200 hover:border-emerald-500/70",
  },
  {
    label: "Compare TCS vs INFY",
    prompt: "Compare TCS vs Infosys.",
    category: "stocks",
    icon: GitCompare,
    tone: "border-cyan-500/40 bg-gradient-to-r from-cyan-500/15 to-sky-500/15 text-cyan-900 dark:text-cyan-200 hover:border-cyan-500/70",
  },
  {
    label: "Evaluate Active IPOs",
    prompt: "Which active or upcoming IPO should I apply for and what is the allotment chance?",
    category: "ipo",
    badge: "Live",
    icon: Rocket,
    tone: "border-fuchsia-500/40 bg-gradient-to-r from-fuchsia-500/15 to-purple-500/15 text-fuchsia-900 dark:text-fuchsia-200 hover:border-fuchsia-500/70",
  },
  {
    label: "Stocks Under ₹500",
    prompt: "Suggest top quality NSE stocks under ₹500.",
    category: "stocks",
    icon: Sparkles,
    tone: "border-violet-500/40 bg-gradient-to-r from-violet-500/15 to-purple-500/15 text-violet-900 dark:text-violet-200 hover:border-violet-500/70",
  },
  {
    label: "High Dividend Yield Picks",
    prompt: "Suggest top high dividend yield PSU and large-cap NSE stocks.",
    category: "ipo",
    icon: Coins,
    tone: "border-rose-500/40 bg-gradient-to-r from-rose-500/15 to-pink-500/15 text-rose-900 dark:text-rose-200 hover:border-rose-500/70",
  },
  {
    label: "Low-Risk Safe Compounders",
    prompt: "Suggest low risk conservative defensive stocks for long-term stability.",
    category: "portfolio",
    icon: Landmark,
    tone: "border-lime-500/40 bg-gradient-to-r from-lime-500/15 to-emerald-500/15 text-lime-900 dark:text-lime-200 hover:border-lime-500/70",
  },
  {
    label: "IT & AI Cloud Leaders",
    prompt: "Analyse top Indian IT and AI cloud stocks for long term growth.",
    category: "themes",
    icon: Cpu,
    tone: "border-blue-500/40 bg-gradient-to-r from-blue-500/15 to-indigo-500/15 text-blue-900 dark:text-blue-200 hover:border-blue-500/70",
  },
  {
    label: "Rebalance & Overexposure",
    prompt: "Check my portfolio for overexposure risks and tell me how to rebalance across sectors.",
    category: "portfolio",
    icon: ShieldAlert,
    tone: "border-orange-500/40 bg-gradient-to-r from-orange-500/15 to-amber-500/15 text-orange-900 dark:text-orange-200 hover:border-orange-500/70",
  },
];

const MODEL_META: ReadonlyArray<{
  id: AIModelOption;
  label: string;
  activeClass: string;
}> = [
  {
    id: "gemini",
    label: "Gemini AI",
    activeClass: "bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 text-white shadow-sm",
  },
  {
    id: "llama3.2",
    label: "Llama 3.2",
    activeClass: "bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm",
  },
  {
    id: "qwen2.5",
    label: "Qwen 2.5",
    activeClass: "bg-gradient-to-r from-violet-500 to-fuchsia-600 text-white shadow-sm",
  },
];

const TICKER_PILL_TONES = [
  "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20",
  "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20",
  "border-violet-500/35 bg-violet-500/12 text-violet-700 dark:text-violet-300 hover:bg-violet-500/20",
  "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20",
];

function buildFollowUps(msg: ChatTurn): Array<{ label: string; prompt: string }> {
  const tickers = msg.tickers || [];
  const followUps: Array<{ label: string; prompt: string }> = [];

  if (tickers.length >= 2) {
    followUps.push({
      label: `Compare ${tickers[0]} vs ${tickers[1]}`,
      prompt: `Compare ${tickers[0]} vs ${tickers[1]} side-by-side on valuation, ROE, and growth.`,
    });
  }
  if (tickers.length >= 1) {
    followUps.push({
      label: `${tickers[0]} Risks & Entry`,
      prompt: `What are the downside risks and 50-DMA / 200-DMA entry levels for ${tickers[0]}?`,
    });
  }
  followUps.push({
    label: "Fit for My Portfolio?",
    prompt: "How do these fit into my current portfolio holdings and sector allocation?",
  });

  if (!msg.content.toLowerCase().includes("nuclear")) {
    followUps.push({
      label: "Analyse Nuclear Stocks",
      prompt: "Analyse Indian nuclear energy stocks like NTPC, BHEL, MTARTECH, and L&T.",
    });
  }
  return followUps.slice(0, 3);
}

export default function AIAdvisorPage() {
  const { selectedModel, setSelectedModel } = useAppStore();
  const [activeModel, setActiveModel] = useState<AIModelOption>("gemini");
  const [activeCategory, setActiveCategory] = useState<PromptCategory>("all");
  const [messages, setMessages] = useState<ChatTurn[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const visiblePrompts = useMemo(() => {
    if (activeCategory === "all") return QUICK_PROMPTS;
    return QUICK_PROMPTS.filter((p) => p.category === activeCategory);
  }, [activeCategory]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function sendMessage(text: string) {
    const clean = text.trim();
    if (!clean || loading) return;

    const historyPayload = messages
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));
    const modelToUse = activeModel || selectedModel || "gemini";

    setMessages((prev) => [...prev, { role: "user", content: clean }]);
    setInput("");
    setLoading(true);
    try {
      const res = await marketApi.chatAdvisor(clean, modelToUse, historyPayload);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: res.reply,
          model: res.model,
          engine: res.engine,
          tickers: res.referenced_tickers,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `### Connection Issue\nUnable to reach MarketMitra AI engine: ${err instanceof Error ? err.message : "Unknown error"}.\n\n> Please retry in a moment. Educational analysis developed by Aishwar.`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  async function handleCopyReply(idx: number, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx((curr) => (curr === idx ? null : curr)), 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }

  return (
    <div className="space-y-3.5 sm:space-y-4 max-w-5xl mx-auto">
      {/* Colorful Interactive Header Hero */}
      <Card className="relative overflow-hidden border-sky-500/35 bg-gradient-to-br from-sky-500/18 via-indigo-500/12 to-fuchsia-500/12 p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                <Sparkles className="h-3 w-3" />
                Developed by Aishwar
              </span>
              <Badge tone="border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px]">
                Real Portfolio Grounded
              </Badge>
              <Badge tone="border-amber-500/35 bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10px]">
                Nuclear · Defence · IPO RAG
              </Badge>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight flex items-center gap-2.5 text-foreground">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 via-blue-600 to-violet-600 text-white shadow-md shadow-sky-500/25">
                <Bot className="h-5 w-5" />
              </span>
              <span>MarketMitra AI Financial Advisor</span>
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Interactive Indian market assistant — analyze nuclear &amp; defence themes, audit portfolio P&amp;L, evaluate IPOs, or compare NSE/BSE stocks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="grid grid-cols-3 sm:flex items-center gap-1 rounded-xl border border-border/80 bg-card/90 p-1 flex-1 sm:flex-initial shadow-sm">
              {MODEL_META.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setActiveModel(m.id);
                    setSelectedModel(m.id);
                  }}
                  className={cn(
                    "rounded-lg px-2.5 sm:px-3 py-2 sm:py-1.5 text-xs font-semibold transition-all whitespace-nowrap",
                    activeModel === m.id
                      ? m.activeClass
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {messages.length > 1 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setMessages([WELCOME_MESSAGE])}
                className="bg-background/85 hover:border-rose-500/40"
                title="Reset conversation"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New Chat</span>
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Interactive Category Tabs + Colorful Suggestion Chips */}
      <div className="space-y-2.5 rounded-2xl border border-border/80 bg-card/60 p-3 sm:p-3.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {PROMPT_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={cn(
                  "shrink-0 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all border",
                  activeCategory === cat.id
                    ? "border-sky-500/45 bg-sky-500/15 text-sky-800 dark:text-sky-200 shadow-sm"
                    : "border-transparent bg-secondary/50 text-muted-foreground hover:text-foreground"
                )}
              >
                <span className={cn("h-1.5 w-1.5 rounded-full", cat.dot)} />
                {cat.label}
              </button>
            ))}
          </div>
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground shrink-0">
            <Zap className="h-3 w-3 text-amber-500" />
            Tap any prompt to ask
          </span>
        </div>

        <div className="flex items-center sm:flex-wrap gap-2 overflow-x-auto no-scrollbar pb-1">
          {visiblePrompts.map((q) => {
            const Icon = q.icon;
            return (
              <button
                key={q.label}
                type="button"
                disabled={loading}
                onClick={() => sendMessage(q.prompt)}
                className={cn(
                  "shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 sm:py-1.5 text-xs font-semibold shadow-sm transition-all duration-150 hover:-translate-y-0.5 active:scale-95 disabled:opacity-60",
                  q.tone
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{q.label}</span>
                {q.badge && (
                  <span className="ml-0.5 rounded-full bg-background/70 px-1.5 py-0.2 text-[9px] font-extrabold uppercase tracking-wider">
                    {q.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Chat Transcript */}
      <Card className="flex flex-col h-[calc(100dvh-23rem)] min-h-[420px] max-h-[650px] p-0 overflow-hidden border-sky-500/35 shadow-lg shadow-sky-500/5">
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4">
          {messages.map((msg, idx) => {
            const isLastAssistant = msg.role === "assistant" && idx === messages.length - 1;
            const followUps = msg.role === "assistant" && idx > 0 ? buildFollowUps(msg) : [];

            return (
              <div
                key={idx}
                className={cn(
                  "flex gap-2.5 sm:gap-3",
                  msg.role === "user" ? "justify-end" : "justify-start"
                )}
              >
                {msg.role === "assistant" && (
                  <div className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 via-blue-600 to-violet-600 text-white shadow-md shadow-sky-500/20">
                    <Bot className="h-5 w-5" />
                  </div>
                )}

                <div
                  className={cn(
                    "max-w-[96%] sm:max-w-[86%] rounded-2xl px-3.5 sm:px-4 py-3.5 shadow-sm transition-all",
                    msg.role === "user"
                      ? "bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 text-white font-medium text-sm shadow-sky-500/20"
                      : "border border-sky-500/25 bg-gradient-to-br from-card via-card to-indigo-500/[0.04] text-foreground"
                  )}
                >
                  {msg.role === "assistant" ? (
                    <>
                      <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-border/50">
                        <div className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-emerald-500" />
                          <span className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
                            MarketMitra AI
                          </span>
                          {msg.engine && (
                            <Badge className="text-[10px] font-mono bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25">
                              {msg.engine}
                            </Badge>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyReply(idx, msg.content)}
                          className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/70 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground hover:text-foreground hover:border-sky-500/40 transition-colors"
                          title="Copy response"
                        >
                          {copiedIdx === idx ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-500" />
                              <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                      <FormattedAdvisorMessage content={msg.content} />
                    </>
                  ) : (
                    <p className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                  )}

                  {msg.role === "assistant" && msg.tickers && msg.tickers.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-border/60 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-muted-foreground mr-1">
                        Inspect:
                      </span>
                      {msg.tickers.map((t, tIdx) => (
                        <Link
                          key={t}
                          href={`/analysis?ticker=${encodeURIComponent(t)}`}
                          className={cn(
                            "rounded-md border px-2 py-0.5 text-[11px] font-mono font-bold transition-colors",
                            TICKER_PILL_TONES[tIdx % TICKER_PILL_TONES.length]
                          )}
                        >
                          {t} ↗
                        </Link>
                      ))}
                    </div>
                  )}

                  {isLastAssistant && followUps.length > 0 && !loading && (
                    <div className="mt-2.5 pt-2 border-t border-dashed border-border/60 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mr-1">
                        Next:
                      </span>
                      {followUps.map((f) => (
                        <button
                          key={f.label}
                          type="button"
                          onClick={() => sendMessage(f.prompt)}
                          className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 transition-colors"
                        >
                          + {f.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {msg.role === "user" && (
                  <div className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/20 to-indigo-500/20 text-blue-600 dark:text-blue-300 border border-blue-500/30">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
            );
          })}

          {loading && (
            <div className="flex items-center gap-3 rounded-2xl border border-sky-500/30 bg-gradient-to-r from-sky-500/15 via-indigo-500/10 to-purple-500/15 px-4 py-3 text-xs font-medium text-sky-900 dark:text-sky-200 max-w-md shadow-sm">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/20">
                <Bot className="h-4 w-4 animate-bounce text-sky-600 dark:text-sky-400" />
              </div>
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Querying {activeModel === "gemini" ? "Google Gemini" : `Ollama (${activeModel})`}...
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Grounding in your portfolio holdings &amp; live NSE/BSE quant scores
                </p>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="border-t border-border bg-card/95 p-2.5 sm:p-3 flex items-center gap-2"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about nuclear stocks, portfolio P&L, IPOs, TCS vs INFY..."
            className="flex-1 min-w-0 h-11 rounded-xl border border-border bg-background/80 px-3.5 sm:px-4 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-sky-500/50"
          />
          <Button
            type="submit"
            disabled={loading || !input.trim()}
            className="h-11 px-4 sm:px-5 shrink-0 bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white shadow-md shadow-sky-500/20"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Ask AI</span>
          </Button>
        </form>
      </Card>

      {/* Compact Educational Footer Disclaimer */}
      <div className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3.5 py-2 text-[11px] text-amber-800 dark:text-amber-300">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        <span>
          <strong>Educational Analysis:</strong> Developed by Aishwar · Data grounded in real portfolio holdings &amp; live NSE/BSE/MCX feeds (not SEBI investment advice).
        </span>
      </div>
    </div>
  );
}
