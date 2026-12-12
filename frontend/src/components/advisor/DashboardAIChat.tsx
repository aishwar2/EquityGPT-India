"use client";

import React, { useEffect, useState } from "react";
import { Bot, Send, X } from "lucide-react";

import { FormattedAdvisorMessage } from "@/components/advisor/FormattedAdvisorMessage";
import { Button } from "@/components/ui/button";
import { marketApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/useAppStore";

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

const STARTERS = ["What should I watch today?", "Review my portfolio risk"];

export function DashboardAIChat({
  open,
  initialPrompt,
  onClose,
}: {
  open: boolean;
  initialPrompt?: string;
  onClose: () => void;
}) {
  const selectedModel = useAppStore((state) => state.selectedModel);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([
    {
      role: "assistant",
      content: "Ask about the market, a stock, or your portfolio. I’ll use the available MarketMitra data.",
    },
  ]);

  useEffect(() => {
    if (initialPrompt) setMessage(initialPrompt);
  }, [initialPrompt]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleEscape);
    };
  }, [open, onClose]);

  async function sendMessage(rawMessage: string) {
    const text = rawMessage.trim();
    if (!text || sending) return;
    const history = turns.slice(-6);
    setTurns((current) => [...current, { role: "user", content: text }]);
    setMessage("");
    setError(null);
    setSending(true);
    try {
      const response = await marketApi.chatAdvisor(
        text,
        selectedModel,
        history
      );
      setTurns((current) => [...current, { role: "assistant", content: response.reply }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not reach the AI advisor.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-50">
          <button type="button" onClick={onClose} aria-label="Close AI advisor" className="absolute inset-0 bg-slate-950/25 backdrop-blur-[2px]" />
          <section
            role="dialog"
            aria-modal="true"
            aria-label="MarketMitra AI advisor"
            className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col overflow-hidden border-l border-[#cbe0ee] bg-[#fafdfe] shadow-2xl"
          >
          <header className="flex items-center justify-between border-b border-[#cbe0ee] bg-[#f3f9fd] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#dceefb] text-sky-700">
                <Bot className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-bold">Ask MarketMitra</p>
                <p className="text-[10px] text-muted-foreground">Market and portfolio assistant</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI chat"
              className="rounded-lg p-2 text-slate-500 hover:bg-[#dceefb] hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {turns.map((turn, index) => (
              <div
                key={`${turn.role}:${index}`}
                className={cn(
                  "max-w-[92%] rounded-xl px-3 py-2 text-xs",
                  turn.role === "user"
                    ? "ml-auto bg-gradient-to-r from-[#0284c7] to-[#2563eb] text-white"
                    : "mr-auto border border-[#cbe0ee] bg-white text-slate-800"
                )}
              >
                {turn.role === "assistant" ? (
                  <FormattedAdvisorMessage content={turn.content} />
                ) : (
                  <p className="whitespace-pre-wrap">{turn.content}</p>
                )}
              </div>
            ))}
            {sending && (
              <p className="text-xs text-slate-500" role="status">
                MarketMitra is thinking…
              </p>
            )}
            {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
          </div>

          {turns.length === 1 && (
            <div className="flex gap-2 overflow-x-auto px-3 pb-2">
              {STARTERS.map((starter) => (
                <button
                  type="button"
                  key={starter}
                  onClick={() => void sendMessage(starter)}
                  className="shrink-0 rounded-full border border-border px-2.5 py-1.5 text-[10px] font-medium text-muted-foreground hover:border-sky-500/40 hover:text-foreground"
                >
                  {starter}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void sendMessage(message);
            }}
            className="flex items-center gap-2 border-t border-[#cbe0ee] bg-[#f3f9fd] p-3"
          >
            <input
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              aria-label="Message MarketMitra AI"
              placeholder="Ask about a stock or the market…"
              className="h-10 min-w-0 flex-1 rounded-xl border border-[#cbe0ee] bg-white px-3 text-xs outline-none focus:ring-2 focus:ring-sky-500/40"
            />
            <Button type="submit" size="icon" aria-label="Send message" disabled={sending || !message.trim()}>
              <Send className="h-4 w-4" />
            </Button>
          </form>
          </section>
        </div>
      )}
    </>
  );
}
