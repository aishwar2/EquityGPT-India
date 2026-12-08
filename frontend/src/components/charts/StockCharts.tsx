"use client";

import React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FinancialRow, RecommendationScore } from "@/lib/types";
import { formatINR } from "@/lib/utils";

const CHART_COLORS = [
  "#10b981",
  "#3b82f6",
  "#8b5cf6",
  "#f59e0b",
  "#ec4899",
  "#06b6d4",
  "#84cc16",
];

export function PriceTrendChart({
  data,
}: {
  data: Array<{ month: string; price: number; dma_50: number; dma_200: number }>;
}) {
  return (
    <div className="h-[240px] sm:h-[290px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 8, left: -10, bottom: 0 }}>
          <defs>
            <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#10b981" stopOpacity={0.38} />
              <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
          <XAxis dataKey="month" stroke="#94a3b8" fontSize={12} />
          <YAxis
            stroke="#94a3b8"
            fontSize={12}
            domain={["auto", "auto"]}
            tickFormatter={(v) => `₹${v}`}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "rgba(15, 23, 42, 0.94)",
              borderColor: "rgba(148, 163, 184, 0.25)",
              borderRadius: "12px",
              color: "#f8fafc",
              fontSize: "12px",
            }}
            formatter={(val: number, name: string) => [formatINR(val), name]}
          />
          <Legend />
          <Area
            type="monotone"
            dataKey="price"
            name="Price (CMP)"
            stroke="#10b981"
            strokeWidth={2.5}
            fill="url(#priceFill)"
          />
          <Area
            type="monotone"
            dataKey="dma_50"
            name="50-DMA"
            stroke="#3b82f6"
            strokeWidth={1.6}
            fill="none"
            strokeDasharray="4 4"
          />
          <Area
            type="monotone"
            dataKey="dma_200"
            name="200-DMA"
            stroke="#f59e0b"
            strokeWidth={1.6}
            fill="none"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FinancialsBarChart({ data }: { data: FinancialRow[] }) {
  return (
    <div className="h-[230px] sm:h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 8, left: -10, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
          <XAxis dataKey="fiscal_year" stroke="#94a3b8" fontSize={12} />
          <YAxis stroke="#94a3b8" fontSize={12} />
          <Tooltip
            contentStyle={{
              backgroundColor: "rgba(15, 23, 42, 0.94)",
              borderColor: "rgba(148, 163, 184, 0.25)",
              borderRadius: "12px",
              color: "#f8fafc",
              fontSize: "12px",
            }}
            formatter={(val: number, name: string) => [`₹${val.toLocaleString("en-IN")} Cr`, name]}
          />
          <Legend />
          <Bar dataKey="revenue_cr" name="Revenue (₹ Cr)" fill="#3b82f6" radius={[6, 6, 0, 0]} />
          <Bar dataKey="ebitda_cr" name="EBITDA (₹ Cr)" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
          <Bar dataKey="net_profit_cr" name="Net Profit (₹ Cr)" fill="#10b981" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FactorRadarChart({ score }: { score: RecommendationScore }) {
  const radarData = [
    { factor: "Fundamental", value: score.fundamental_score },
    { factor: "Growth", value: score.growth_score },
    { factor: "Technical", value: score.technical_score },
    { factor: "Safety", value: Math.max(0, 100 - score.risk_score) },
  ];
  return (
    <div className="h-[240px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={radarData}>
          <PolarGrid stroke="rgba(148,163,184,0.22)" />
          <PolarAngleAxis dataKey="factor" tick={{ fill: "#94a3b8", fontSize: 12 }} />
          <Radar
            name="AI Factor Score"
            dataKey="value"
            stroke="#10b981"
            fill="#10b981"
            fillOpacity={0.32}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SectorAllocationChart({
  data,
}: {
  data: Array<{ sector: string; weight_pct: number; value: number }>;
}) {
  return (
    <div className="h-[270px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="weight_pct"
            nameKey="sector"
            cx="50%"
            cy="50%"
            innerRadius={58}
            outerRadius={92}
            paddingAngle={3}
          >
            {data.map((entry, idx) => (
              <Cell key={entry.sector} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: "rgba(15, 23, 42, 0.94)",
              borderColor: "rgba(148, 163, 184, 0.25)",
              borderRadius: "12px",
              color: "#f8fafc",
              fontSize: "12px",
            }}
            formatter={(val: number) => [`${val.toFixed(1)}%`, "Allocation"]}
          />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
