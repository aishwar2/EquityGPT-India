"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertCircle, Bot, Send, Sparkles, User } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { marketApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  model?: string;
  engine?: string;
  tickers?: string[];
}

const SUGGESTED_PROMPTS = [
  "Should I buy Tata Motors?",
  "Suggest stocks under ₹500.",
  "Best defence stocks.",
  "Best railway stocks.",
  "Compare TCS vs Infosys.",
];

export default function AIAdvisorPage() {
  const { selectedModel, setSelectedModel } = useAppStore();
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      role: "assistant",
      content:
        "Namaste! I am **MarketMitra AI**, your quantitative Indian equity research assistant. Ask me to analyze NSE stocks, compare peers, screen themes (Defence, Railways, Under ₹500), or evaluate IPOs using live database metrics.\n\nThis is educational analysis and not financial advice.",
      model: selectedModel,
      engine: "grounded-quant-rag",
      tickers: ["RELIANCE", "TCS", "HAL", "TATAMOTORS"],
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  async function sendMessage(text: string) {
    const clean = text.trim();
    if (!clean || loading) return;

    setMessages((prev) => [...prev, { role: "user", content: clean }]);
    setInput("");
    setLoading(true);
    try {
      const res = await marketApi.chatAdvisor(clean, selectedModel);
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
          content: `Unable to reach MarketMitra AI engine: ${err instanceof Error ? err.message : "Unknown error"}.\n\nThis is educational analysis and not financial advice.`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Bot className="h-6 w-6 text-emerald-400" />
            MarketMitra AI Financial Advisor
          </h1>
          <p className="text-sm text-muted-foreground">
            Grounded in NSE/BSE financials, AI factor scores, IPO GMP data, and market news.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex items-center gap-1.5 rounded-xl border border-border bg-card p-1 w-full sm:w-auto">
          {(["llama3.2", "qwen2.5"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setSelectedModel(m)}
              className={cn(
                "rounded-lg px-3 py-2 sm:py-1.5 text-xs font-semibold transition-all",
                selectedModel === m
                  ? "bg-emerald-500 text-slate-950"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {m === "llama3.2" ? "Ollama Llama 3.2" : "Ollama Qwen 2.5"}
            </button>
          ))}
        </div>
      </div>

      {/* Mandatory Educational Disclaimer Banner */}
      <div className="flex items-start sm:items-center gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 sm:px-4 py-2.5 text-xs text-amber-900 dark:text-amber-300">
        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 sm:mt-0" />
        <span>
          <strong>Educational Disclaimer:</strong> This is educational analysis and not financial advice. Always consult a SEBI-registered investment advisor before investing.
        </span>
      </div>

      {/* Quick Prompts */}
      <div className="flex items-center sm:flex-wrap gap-2 overflow-x-auto no-scrollbar pb-1">
        {SUGGESTED_PROMPTS.map((q) => (
          <button
            key={q}
            onClick={() => sendMessage(q)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2 sm:py-1.5 text-xs font-medium hover:border-emerald-500/40 hover:text-emerald-400 transition-colors"
          >
            <Sparkles className="h-3 w-3 text-emerald-400" />
            {q}
          </button>
        ))}
      </div>

      {/* Chat Transcript */}
      <Card className="flex flex-col h-[calc(100dvh-23rem)] min-h-[380px] max-h-[580px] p-0 overflow-hidden">
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4">
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={cn(
                "flex gap-2.5 sm:gap-3",
                msg.role === "user" ? "justify-end" : "justify-start"
              )}
            >
              {msg.role === "assistant" && (
                <div className="hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  <Bot className="h-4 w-4" />
                </div>
              )}

              <div
                className={cn(
                  "max-w-[92%] sm:max-w-[85%] rounded-2xl px-3.5 sm:px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap",
                  msg.role === "user"
                    ? "bg-emerald-500 text-slate-950 font-medium"
                    : "border border-border bg-secondary/50 text-foreground"
                )}
              >
                {msg.content}

                {msg.role === "assistant" && msg.tickers && msg.tickers.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-border/60 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground mr-1">Inspect:</span>
                    {msg.tickers.map((t) => (
                      <Link
                        key={t}
                        href={`/analysis?ticker=${t}`}
                        className="rounded-md border border-border bg-background/60 px-2 py-0.5 text-[11px] font-mono font-semibold hover:border-emerald-500/50"
                      >
                        {t}
                      </Link>
                    ))}
                    {msg.engine && (
                      <Badge className="ml-auto text-[10px] font-mono">
                        {msg.model} · {msg.engine}
                      </Badge>
                    )}
                  </div>
                )}
              </div>

              {msg.role === "user" && (
                <div className="hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400 border border-blue-500/30">
                  <User className="h-4 w-4" />
                </div>
              )}
            </div>
          ))}
          {loading && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Bot className="h-4 w-4 animate-bounce text-emerald-400" />
              Querying stock metrics, financials &amp; Ollama ({selectedModel})...
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage(input);
          }}
          className="border-t border-border bg-card/90 p-2.5 sm:p-3 flex items-center gap-2"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask anything: Compare TCS vs Infosys..."
            className="flex-1 min-w-0 h-11 rounded-xl border border-border bg-background/70 px-3.5 sm:px-4 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          />
          <Button type="submit" disabled={loading || !input.trim()} className="h-11 px-3.5 sm:px-5 shrink-0">
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </Button>
        </form>
      </Card>
    </div>
  );
}
