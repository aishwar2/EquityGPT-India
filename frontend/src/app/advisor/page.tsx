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
  Flame,
  GitCompare,
  Landmark,
  Rocket,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Shirt,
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
import type { AIModelOption, ChatQuantAnalysis, PortfolioAnalysis } from "@/lib/types";
import { cn, formatINR } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  model?: string;
  engine?: string;
  tickers?: string[];
  quantAnalysis?: ChatQuantAnalysis;
  deepQuant?: boolean;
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
    "**Developed by Aishwar** · Powered by the selected AI engine and verified NSE/BSE/MCX stock metrics. Portfolio grounding is controlled by the live Portfolio Context toggle.",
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
  { id: "all", label: "All Smart Prompts", dot: "bg-sky-500" },
  { id: "portfolio", label: "Portfolio, Risk & Tax", dot: "bg-emerald-500" },
  { id: "themes", label: "Nuclear, Defence & Themes", dot: "bg-amber-500" },
  { id: "stocks", label: "Stock Picks & Compare", dot: "bg-indigo-500" },
  { id: "ipo", label: "IPOs, Dividends & Scanners", dot: "bg-fuchsia-500" },
];

const QUICK_PROMPTS: SuggestionItem[] = [
  {
    label: "Analyse Nuclear Stocks",
    prompt: "Screen verified Indian nuclear and reactor-equipment stocks, including NTPC, BHEL, MTARTECH, Tata Power, and HCC when present in the dataset. Compare valuation, current holdings overlap, portfolio weight, and risks.",
    category: "themes",
    badge: "HOT",
    icon: Atom,
    tone: "border-amber-500/45 bg-gradient-to-r from-amber-500/20 via-orange-500/15 to-rose-500/10 text-amber-900 dark:text-amber-200 hover:border-amber-500/70 hover:shadow-amber-500/15",
  },
  {
    label: "Review Portfolio P&L & Risk",
    prompt: "Review my live portfolio P&L, exact holding weights, beta, sector exposure, and concentration risks. Clearly separate observed data from suggestions.",
    category: "portfolio",
    badge: "LIVE",
    icon: Briefcase,
    tone: "border-sky-500/40 bg-gradient-to-r from-sky-500/15 to-blue-500/15 text-sky-900 dark:text-sky-200 hover:border-sky-500/70",
  },
  {
    label: "Best Defence Stocks",
    prompt: "Screen HAL, BEL, MAZDOCK, and Astra Microwave when available. Compare verified fundamentals and valuation, audit overlap with my defence holdings, and flag concentration risk.",
    category: "themes",
    badge: "CATALYST",
    icon: ShieldCheck,
    tone: "border-indigo-500/40 bg-gradient-to-r from-indigo-500/15 to-violet-500/15 text-indigo-900 dark:text-indigo-200 hover:border-indigo-500/70",
  },
  {
    label: "Penny Stock Watchlist & Risk Audit",
    prompt: "Screen stocks under ₹50 only when verified market cap is at least ₹1,500 Cr, debt/equity is below 0.6, and EPS is positive. Audit my existing sub-₹50 positions and keep combined exposure within 3% of portfolio value. Explicitly say pledge and ASM/GSM Stage-IV data is unavailable if it cannot be verified; do not claim clearance.",
    category: "stocks",
    badge: "HIGH RISK",
    icon: AlertCircle,
    tone: "border-rose-500/40 bg-gradient-to-r from-rose-500/15 to-orange-500/15 text-rose-900 dark:text-rose-200 hover:border-rose-500/70",
  },
  {
    label: "Textile & Apparel Stocks",
    prompt: "Analyze Indian listed textile, apparel, and fabric stocks using only verified available data; tell me clearly if the dataset has no matches.",
    category: "themes",
    icon: Shirt,
    tone: "border-fuchsia-500/40 bg-gradient-to-r from-fuchsia-500/15 to-pink-500/15 text-fuchsia-900 dark:text-fuchsia-200 hover:border-fuchsia-500/70",
  },
  {
    label: "AI & Cloud Infrastructure Leaders",
    prompt: "Compare verified Indian AI and cloud infrastructure leaders on revenue growth, margins, valuation, and risks. Check overlap with my portfolio.",
    category: "themes",
    icon: Cpu,
    tone: "border-blue-500/40 bg-gradient-to-r from-blue-500/15 to-indigo-500/15 text-blue-900 dark:text-blue-200 hover:border-blue-500/70",
  },
  {
    label: "Semiconductor & Chip Stocks",
    prompt: "Screen Indian semiconductor, chip, and electronics stocks from verified available data; compare actual matches and state clearly when the dataset has no direct matches.",
    category: "themes",
    icon: Cpu,
    tone: "border-cyan-500/40 bg-gradient-to-r from-cyan-500/15 to-sky-500/15 text-cyan-900 dark:text-cyan-200 hover:border-cyan-500/70",
  },
  {
    label: "Hot Stocks & Volume Breakouts",
    prompt: "Show today's hot Indian stocks using price momentum, volume versus average, and trend confirmation. Explain the signal and downside risk.",
    category: "stocks",
    badge: "TODAY",
    icon: Flame,
    tone: "border-orange-500/40 bg-gradient-to-r from-orange-500/15 to-amber-500/15 text-orange-900 dark:text-orange-200 hover:border-orange-500/70",
  },
  {
    label: "Market Movers",
    prompt: "Find recent market movers and relative-strength leaders in today's verified Indian market data, with AI scores, volume context, and risks.",
    category: "stocks",
    badge: "Live data",
    icon: TrendingUp,
    tone: "border-emerald-500/40 bg-gradient-to-r from-emerald-500/15 to-teal-500/15 text-emerald-900 dark:text-emerald-200 hover:border-emerald-500/70",
  },
  {
    label: "Growth Leaders",
    prompt: "Find Indian growth stocks with strong revenue or profit growth, then explain valuation, quality, and downside risks.",
    category: "stocks",
    icon: Sparkles,
    tone: "border-violet-500/40 bg-gradient-to-r from-violet-500/15 to-purple-500/15 text-violet-900 dark:text-violet-200 hover:border-violet-500/70",
  },
  {
    label: "Value Stocks",
    prompt: "Screen Indian value stocks with reasonable positive PE, solid ROE, and a clear explanation of valuation and risks.",
    category: "stocks",
    icon: Coins,
    tone: "border-amber-500/40 bg-gradient-to-r from-amber-500/15 to-yellow-500/15 text-amber-900 dark:text-amber-200 hover:border-amber-500/70",
  },
  {
    label: "Best Railway & Infra Stocks",
    prompt: "Screen verified Indian railway and infrastructure stocks. Compare business quality, order exposure, valuation, and portfolio overlap.",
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
    prompt: "Compare TCS vs INFY using verified valuation, growth, quality, and risk data; include any current portfolio exposure.",
    category: "stocks",
    badge: "HEAD-TO-HEAD",
    icon: GitCompare,
    tone: "border-cyan-500/40 bg-gradient-to-r from-cyan-500/15 to-sky-500/15 text-cyan-900 dark:text-cyan-200 hover:border-cyan-500/70",
  },
  {
    label: "Evaluate Active IPOs",
    prompt: "Evaluate active IPOs using live subscription, GMP, issue valuation, and available QIB/NII/Retail allotment data. Call out missing or stale fields.",
    category: "ipo",
    badge: "Live",
    icon: Rocket,
    tone: "border-fuchsia-500/40 bg-gradient-to-r from-fuchsia-500/15 to-purple-500/15 text-fuchsia-900 dark:text-fuchsia-200 hover:border-fuchsia-500/70",
  },
  {
    label: "Stocks Under ₹500",
    prompt: "Screen verified Indian stocks under ₹500 with high ROE, positive earnings, reasonable debt, valuation context, and portfolio overlap.",
    category: "stocks",
    icon: Sparkles,
    tone: "border-violet-500/40 bg-gradient-to-r from-violet-500/15 to-purple-500/15 text-violet-900 dark:text-violet-200 hover:border-violet-500/70",
  },
  {
    label: "High Dividend Yield Picks",
    prompt: "Find verified high-dividend-yield Indian stocks, compare payout sustainability and risks, and check overlap with my portfolio.",
    category: "ipo",
    icon: Coins,
    tone: "border-rose-500/40 bg-gradient-to-r from-rose-500/15 to-pink-500/15 text-rose-900 dark:text-rose-200 hover:border-rose-500/70",
  },
  {
    label: "Low-Risk Safe Compounders",
    prompt: "Screen lower-risk Indian compounders using verified quality, leverage, growth, and valuation data. Explain the limits of the risk score.",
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
    prompt: "Audit my live holdings for single-stock weights above 25%, sector weights above 35%, and beta concentration. Suggest an educational rebalance plan without trade instructions.",
    category: "portfolio",
    badge: "SMART",
    icon: ShieldAlert,
    tone: "border-orange-500/40 bg-gradient-to-r from-orange-500/15 to-amber-500/15 text-orange-900 dark:text-orange-200 hover:border-orange-500/70",
  },
  {
    label: "Tax-Loss Harvesting & LTCG Audit",
    prompt: "Audit my realized and unrealized portfolio positions for tax-loss harvesting considerations. Explain FY26 LTCG assumptions of 12.5% above ₹1.25L after 12 months and STCG at 20%, caveat eligibility/current rules, and do not infer missing acquisition dates.",
    category: "portfolio",
    badge: "FY26",
    icon: Coins,
    tone: "border-amber-500/40 bg-gradient-to-r from-amber-500/15 to-yellow-500/15 text-amber-900 dark:text-amber-200 hover:border-amber-500/70",
  },
  {
    label: "Large-Cap Hedge for Mid-Caps",
    prompt: "Review my mid-cap exposure and compare possible large-cap diversification options using verified data. Explain correlation and drawdown limitations without presenting a hedge as guaranteed protection.",
    category: "portfolio",
    icon: ShieldCheck,
    tone: "border-sky-500/40 bg-gradient-to-r from-sky-500/15 to-blue-500/15 text-sky-900 dark:text-sky-200 hover:border-sky-500/70",
  },
  {
    label: "Compare MAZDOCK vs BEL vs HAL",
    prompt: "Compare MAZDOCK, BEL, and HAL on verified growth, valuation, execution, and risk data. Cross-reference my defence exposure and flag any concentration limit concerns.",
    category: "stocks",
    badge: "PORTFOLIO",
    icon: GitCompare,
    tone: "border-indigo-500/40 bg-gradient-to-r from-indigo-500/15 to-violet-500/15 text-indigo-900 dark:text-indigo-200 hover:border-indigo-500/70",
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
  const [portfolio, setPortfolio] = useState<PortfolioAnalysis | null>(null);
  const [portfolioLoading, setPortfolioLoading] = useState(true);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);
  const [portfolioContextEnabled, setPortfolioContextEnabled] = useState(true);
  const [deepQuantEnabled, setDeepQuantEnabled] = useState(false);
  const [messages, setMessages] = useState<ChatTurn[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const visiblePrompts = useMemo(() => {
    if (activeCategory === "all") return QUICK_PROMPTS;
    return QUICK_PROMPTS.filter((p) => p.category === activeCategory);
  }, [activeCategory]);

  const holdingActions = useMemo(() => {
    const topHolding = [...(portfolio?.holdings ?? [])].sort((a, b) => b.weight_pct - a.weight_pct)[0];
    const topWinner = [...(portfolio?.holdings ?? [])]
      .filter((holding) => holding.pnl_pct > 0)
      .sort((a, b) => b.pnl_pct - a.pnl_pct)[0];
    const topSector = [...(portfolio?.sector_allocation ?? [])]
      .sort((a, b) => b.weight_pct - a.weight_pct)[0];

    return [
      {
        label: topHolding
          ? `⚠ Audit ${topHolding.ticker} (${topHolding.weight_pct.toFixed(1)}% Wt)`
          : "⚠ Audit portfolio concentration",
        prompt: topHolding
          ? `Audit my current ${topHolding.ticker} position, including quantity, average buy, unrealized P&L, and whether its ${topHolding.weight_pct.toFixed(1)}% weight approaches the 25% stock limit.`
          : "Audit my live portfolio concentration and holdings.",
      },
      {
        label: topWinner
          ? `💰 Book profit on ${topWinner.ticker} (+${topWinner.pnl_pct.toFixed(0)}%)?`
          : "💰 Review top holding returns",
        prompt: topWinner
          ? `Review my ${topWinner.ticker} position at ${topWinner.pnl_pct.toFixed(2)}% unrealized return. Explain educational profit-booking considerations, tax holding-period limits, and portfolio concentration.`
          : "Review my strongest holding by live unrealized return and discuss risk-aware next steps.",
      },
      {
        label: topSector ? `🛡 ${topSector.sector} catalyst check` : "🛡 Sector catalyst check",
        prompt: topSector
          ? `Check current verified catalysts and risks for ${topSector.sector}, and compare them with my ${topSector.weight_pct.toFixed(1)}% portfolio sector exposure.`
          : "Review my portfolio sector exposure and available catalysts.",
      },
      {
        label: "📉 10% crash stress test",
        prompt: "Estimate a simple 10% market drawdown scenario for my live holdings using available position values and betas. State assumptions and missing data; do not present it as a forecast.",
      },
    ];
  }, [portfolio]);

  useEffect(() => {
    setActiveModel(selectedModel);
  }, [selectedModel]);

  useEffect(() => {
    let active = true;
    const refreshPortfolio = () => {
      marketApi.getPortfolio()
        .then((result) => {
          if (active) {
            setPortfolio(result);
            setPortfolioError(null);
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setPortfolioError(error instanceof Error ? error.message : "Unable to load your live portfolio.");
          }
        })
        .finally(() => {
          if (active) setPortfolioLoading(false);
        });
    };
    refreshPortfolio();
    window.addEventListener("focus", refreshPortfolio);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshPortfolio);
    };
  }, []);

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
      const res = await marketApi.chatAdvisor(clean, modelToUse, historyPayload, {
        portfolioContext: portfolioContextEnabled,
        deepQuant: deepQuantEnabled,
      });
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: res.reply,
          model: res.model,
          engine: res.engine,
          tickers: res.referenced_tickers,
          quantAnalysis: res.quant_analysis,
          deepQuant: deepQuantEnabled,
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
    <div className="space-y-3.5 pb-24 sm:space-y-4 md:pb-0 max-w-5xl mx-auto">
      {/* Colorful Interactive Header Hero */}
      <Card className="relative overflow-hidden border-sky-500/35 bg-gradient-to-br from-sky-500/18 via-indigo-500/12 to-fuchsia-500/12 p-4 sm:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                <Sparkles className="h-3 w-3" />
                Developed by Aishwar
              </span>
              <Badge
                title={portfolioError ?? undefined}
                tone={portfolioError
                  ? "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[10px]"
                  : "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px]"}
              >
                {portfolioLoading
                  ? "Portfolio grounding · Syncing"
                  : !portfolioContextEnabled
                    ? "Portfolio Context OFF"
                    : portfolio
                    ? `Real Portfolio Grounded · ${formatINR(portfolio.current_value, 0)}`
                    : portfolioError
                      ? "Portfolio data unavailable"
                      : "No synced portfolio"}
              </Badge>
              <Badge tone="border-amber-500/35 bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10px]">
                Quant RAG · NSE/BSE/IPO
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

          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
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
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                role="switch"
                aria-checked={portfolioContextEnabled}
                onClick={() => setPortfolioContextEnabled((enabled) => !enabled)}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors",
                  portfolioContextEnabled
                    ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    : "border-border bg-background text-muted-foreground"
                )}
              >
                <span>Portfolio Context</span>
                <span className="font-bold">{portfolioContextEnabled ? "ON" : "OFF"}</span>
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={deepQuantEnabled}
                onClick={() => setDeepQuantEnabled((enabled) => !enabled)}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors",
                  deepQuantEnabled
                    ? "border-blue-500/35 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                    : "border-border bg-background text-muted-foreground"
                )}
              >
                <span>Deep Quant Checks</span>
                <span className="font-bold">{deepQuantEnabled ? "ON" : "OFF"}</span>
              </button>
            </div>
          </div>
        </div>
      </Card>

      <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">My Holdings AI</h2>
            <p className="text-xs text-slate-500">Actions use your current portfolio snapshot and refresh when the advisor page loads.</p>
          </div>
          {portfolioLoading && <span className="text-xs text-slate-500">Loading portfolio…</span>}
        </div>
        {portfolioError ? (
          <p role="status" className="text-xs text-rose-700">{portfolioError}</p>
        ) : (
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1 md:flex-wrap">
            {holdingActions.map((action) => (
              <button
                key={action.label}
                type="button"
                disabled={loading}
                onClick={() => sendMessage(action.prompt)}
                className="min-h-10 shrink-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 disabled:opacity-60"
              >
                {action.label}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Interactive Category Tabs + Colorful Suggestion Chips */}
      <div className="space-y-2.5 rounded-2xl border border-border/80 bg-card/60 p-3 sm:p-3.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 md:flex-wrap md:overflow-visible">
            {PROMPT_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={cn(
                  "min-h-10 shrink-0 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all",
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

        <div className="flex flex-nowrap gap-2 overflow-x-auto no-scrollbar pb-1 md:flex-wrap md:overflow-visible">
          {visiblePrompts.map((q) => {
            const Icon = q.icon;
            return (
              <button
                key={q.label}
                type="button"
                disabled={loading}
                onClick={() => sendMessage(q.prompt)}
                className={cn(
                  "min-h-10 shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold shadow-sm transition-all duration-150 hover:-translate-y-0.5 active:scale-95 disabled:opacity-60",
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
            const followUps = msg.role === "assistant" && idx > 0
              ? msg.quantAnalysis?.follow_ups.map((label) => ({ label, prompt: label })) ?? buildFollowUps(msg)
              : [];
            const modelLabel = MODEL_META.find((option) => option.id === msg.model)?.label ?? msg.model;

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
                          {modelLabel && (
                            <Badge className="text-[10px] font-mono border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300">
                              {modelLabel}
                            </Badge>
                          )}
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
                      {msg.quantAnalysis && (
                        <section className="mb-3 space-y-3 rounded-xl border border-slate-200 bg-white p-3 text-slate-900">
                          <div>
                            <h3 className="text-base font-bold">{msg.quantAnalysis.title}</h3>
                            <p className="mt-1 text-sm leading-relaxed text-slate-600">{msg.quantAnalysis.summary}</p>
                          </div>
                          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                            {msg.quantAnalysis.metrics.map((metric) => (
                              <div key={metric.label} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                                <p className="text-xs font-medium text-slate-500">{metric.label}</p>
                                <p className={cn(
                                  "mt-1 font-mono text-base font-bold tabular-nums",
                                  metric.tone === "positive" ? "text-emerald-700" :
                                    metric.tone === "negative" ? "text-rose-700" : "text-slate-900"
                                )}>{metric.value}</p>
                                <p className="mt-0.5 text-xs text-slate-500">{metric.detail}</p>
                              </div>
                            ))}
                          </div>
                          <ul className="space-y-1.5 pl-4 text-sm text-slate-700">
                            {msg.quantAnalysis.insights.map((insight) => <li key={insight} className="list-disc">{insight}</li>)}
                          </ul>
                          {msg.deepQuant && msg.quantAnalysis.quant_checks.length > 0 && (
                            <details className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2">
                              <summary className="cursor-pointer text-sm font-semibold text-blue-800">Quant checks &amp; assumptions</summary>
                              <ul className="mt-2 space-y-1 pl-4 text-xs text-blue-900">
                                {msg.quantAnalysis.quant_checks.map((check) => <li key={check} className="list-disc">{check}</li>)}
                              </ul>
                            </details>
                          )}
                        </section>
                      )}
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
          className="fixed inset-x-0 bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-40 flex items-center gap-2 border-t border-slate-200 bg-white p-2.5 shadow-lg md:static md:z-auto md:border-border md:bg-card/95 md:p-3 md:shadow-none"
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
