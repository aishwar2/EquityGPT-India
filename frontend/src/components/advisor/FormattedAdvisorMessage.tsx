"use client";

import React from "react";
import { AlertTriangle, Atom, BarChart3, CheckCircle2, Flame, Rocket, ShieldCheck, Sparkles, TrendingUp } from "lucide-react";

import { cn } from "@/lib/utils";

function renderInline(text: string): React.ReactNode[] {
  const tokens = text.split(
    /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|₹[\d,.]+(?:L Cr| Cr|%|\+)?|[+-]\d+(?:\.\d+)?%)/g
  );
  return tokens.map((tok, i) => {
    if (!tok) return null;

    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      const inner = tok.slice(2, -2);
      const lower = inner.toLowerCase();
      if (
        lower.includes("strong buy") ||
        lower === "buy" ||
        lower.includes("accumulate") ||
        lower.includes("bullish") ||
        lower.includes("apply") ||
        lower.includes("upside")
      ) {
        return (
          <span
            key={i}
            className="inline-flex items-center rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
          >
            {inner}
          </span>
        );
      }
      if (
        lower.includes("sell") ||
        lower.includes("avoid") ||
        lower.includes("reduce") ||
        lower.includes("bearish") ||
        lower.includes("high risk") ||
        lower.includes("risk alert") ||
        lower.includes("downside")
      ) {
        return (
          <span
            key={i}
            className="inline-flex items-center rounded-md bg-rose-500/15 px-1.5 py-0.5 font-bold text-rose-700 dark:text-rose-300 border border-rose-500/30"
          >
            {inner}
          </span>
        );
      }
      if (
        lower === "hold" ||
        lower.includes("neutral") ||
        lower.includes("moderate") ||
        lower.includes("disclaimer")
      ) {
        return (
          <span
            key={i}
            className="inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-800 dark:text-amber-300 border border-amber-500/30"
          >
            {inner}
          </span>
        );
      }
      return (
        <strong key={i} className="font-bold text-foreground">
          {inner}
        </strong>
      );
    }

    if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
      return (
        <em key={i} className="italic text-muted-foreground">
          {tok.slice(1, -1)}
        </em>
      );
    }

    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[12px] font-semibold text-sky-700 dark:text-sky-300"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }

    if (tok.startsWith("₹")) {
      return (
        <span key={i} className="font-mono font-bold text-sky-700 dark:text-sky-300">
          {tok}
        </span>
      );
    }

    if (/^[+-]\d+(?:\.\d+)?%$/.test(tok)) {
      const positive = tok.startsWith("+");
      return (
        <span
          key={i}
          className={cn(
            "inline-flex items-center rounded px-1 py-0.5 font-mono text-[11px] font-bold",
            positive
              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
              : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
          )}
        >
          {tok}
        </span>
      );
    }

    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

function headingStyle(title: string) {
  const lower = title.toLowerCase();
  if (lower.includes("nuclear") || lower.includes("atomic") || lower.includes("energy")) {
    return {
      border: "border-l-amber-500 bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-transparent text-amber-800 dark:text-amber-300",
      icon: <Atom className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />,
    };
  }
  if (lower.includes("risk") || lower.includes("downside") || lower.includes("caution")) {
    return {
      border: "border-l-rose-500 bg-gradient-to-r from-rose-500/15 via-amber-500/10 to-transparent text-rose-800 dark:text-rose-300",
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />,
    };
  }
  if (lower.includes("verdict") || lower.includes("buy") || lower.includes("summary") || lower.includes("takeaway")) {
    return {
      border: "border-l-emerald-500 bg-gradient-to-r from-emerald-500/15 via-teal-500/10 to-transparent text-emerald-800 dark:text-emerald-300",
      icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />,
    };
  }
  if (lower.includes("ipo") || lower.includes("listing")) {
    return {
      border: "border-l-fuchsia-500 bg-gradient-to-r from-fuchsia-500/15 via-purple-500/10 to-transparent text-fuchsia-800 dark:text-fuchsia-300",
      icon: <Rocket className="h-4 w-4 shrink-0 text-fuchsia-600 dark:text-fuchsia-400" />,
    };
  }
  if (lower.includes("technical") || lower.includes("momentum") || lower.includes("portfolio")) {
    return {
      border: "border-l-indigo-500 bg-gradient-to-r from-indigo-500/15 via-violet-500/10 to-transparent text-indigo-800 dark:text-indigo-300",
      icon: <TrendingUp className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />,
    };
  }
  if (lower.includes("valuation") || lower.includes("comparison") || lower.includes("metric") || lower.includes("basket")) {
    return {
      border: "border-l-blue-500 bg-gradient-to-r from-blue-500/15 via-cyan-500/10 to-transparent text-blue-800 dark:text-blue-300",
      icon: <BarChart3 className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />,
    };
  }
  if (lower.includes("insight") || lower.includes("driver") || lower.includes("role")) {
    return {
      border: "border-l-violet-500 bg-gradient-to-r from-violet-500/15 via-purple-500/10 to-transparent text-violet-800 dark:text-violet-300",
      icon: <Flame className="h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />,
    };
  }
  if (lower.includes("safe") || lower.includes("defence") || lower.includes("defense")) {
    return {
      border: "border-l-teal-500 bg-gradient-to-r from-teal-500/15 via-emerald-500/10 to-transparent text-teal-800 dark:text-teal-300",
      icon: <ShieldCheck className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />,
    };
  }
  return {
    border: "border-l-sky-500 bg-gradient-to-r from-sky-500/15 via-blue-500/10 to-transparent text-sky-800 dark:text-sky-300",
    icon: <Sparkles className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />,
  };
}

function isTableSeparator(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]*$/.test(line.trim());
}

export function FormattedAdvisorMessage({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const raw = lines[idx];
    const trimmed = raw.trim();

    if (!trimmed) {
      idx += 1;
      continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(
        <div
          key={`hr-${idx}`}
          className="my-2 h-px w-full bg-gradient-to-r from-sky-500/35 via-blue-500/20 to-transparent"
        />
      );
      idx += 1;
      continue;
    }

    // Headings (#, ##, ###, ####)
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const headingText = hMatch[2].replace(/\*\*/g, "").trim();
      const style = headingStyle(headingText);
      blocks.push(
        <div
          key={`h-${idx}`}
          className={cn(
            "mt-2 first:mt-0 flex items-center gap-2 rounded-lg border-l-4 px-3 py-1.5 text-xs sm:text-sm font-bold",
            style.border
          )}
        >
          {style.icon}
          <span>{headingText}</span>
        </div>
      );
      idx += 1;
      continue;
    }

    // Markdown Table
    if (trimmed.includes("|") && idx + 1 < lines.length && isTableSeparator(lines[idx + 1])) {
      const parseCells = (row: string) =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const headers = parseCells(trimmed);
      idx += 2;
      const rows: string[][] = [];
      while (idx < lines.length && lines[idx].trim().includes("|")) {
        rows.push(parseCells(lines[idx]));
        idx += 1;
      }

      blocks.push(
        <div
          key={`tbl-${idx}`}
          className="my-2 overflow-x-auto rounded-xl border border-sky-500/25 bg-background/80"
        >
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-sky-500/15 text-sky-900 dark:text-sky-200 border-b border-border">
                {headers.map((h, ci) => (
                  <th key={ci} className="px-3 py-2 text-left font-bold whitespace-nowrap">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {rows.map((r, ri) => (
                <tr key={ri} className="hover:bg-sky-500/5 transition-colors">
                  {headers.map((_, ci) => (
                    <td
                      key={ci}
                      className={cn(
                        "px-3 py-2 whitespace-nowrap",
                        ci > 0 && "font-mono"
                      )}
                    >
                      {renderInline(r[ci] || "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Blockquote (> ...)
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (idx < lines.length && lines[idx].trim().startsWith(">")) {
        quoteLines.push(lines[idx].trim().replace(/^>\s?/, ""));
        idx += 1;
      }
      blocks.push(
        <div
          key={`qt-${idx}`}
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 space-y-1"
        >
          {quoteLines.map((ql, qi) => (
            <p key={qi} className="leading-relaxed">
              {renderInline(ql)}
            </p>
          ))}
        </div>
      );
      continue;
    }

    // Bullet / Numbered Lists
    if (/^(?:[-*•]|\d+\.)\s+/.test(trimmed)) {
      const items: string[] = [];
      while (idx < lines.length && /^(?:[-*•]|\d+\.)\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^(?:[-*•]|\d+\.)\s+/, ""));
        idx += 1;
      }
      blocks.push(
        <ul key={`ul-${idx}`} className="space-y-1.5 pl-0.5">
          {items.map((item, li) => (
            <li key={li} className="flex items-start gap-2 text-xs sm:text-sm leading-relaxed">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gradient-to-br from-sky-500 to-blue-600" />
              <span className="min-w-0 flex-1">{renderInline(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Regular paragraph
    const paraLines: string[] = [];
    while (
      idx < lines.length &&
      lines[idx].trim() &&
      !/^#{1,4}\s+/.test(lines[idx].trim()) &&
      !/^[-*_]{3,}$/.test(lines[idx].trim()) &&
      !lines[idx].trim().startsWith(">") &&
      !/^(?:[-*•]|\d+\.)\s+/.test(lines[idx].trim())
    ) {
      paraLines.push(lines[idx].trim());
      idx += 1;
    }
    blocks.push(
      <p key={`p-${idx}`} className="text-xs sm:text-sm leading-relaxed text-foreground">
        {renderInline(paraLines.join(" "))}
      </p>
    );
  }

  return <div className="space-y-2.5">{blocks}</div>;
}
