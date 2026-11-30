"use client";

import React, { useState, useMemo, useEffect } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { AlertTriangle, ShieldAlert, CheckCircle2 } from "lucide-react";

export interface TimelineItem {
  month?: string;
  label?: string;
  fullMonth?: string;
  dateKey?: string;
  units?: number;
  expiredUnits?: number;
  nearExpiryUnits?: number;
  validUnits?: number;
  batchCount?: number;
  expiredBatches?: number;
  medicines?: string[];
  expiredMedicines?: string[];
  hasExpiry?: boolean;
  hasExpired?: boolean;
}

interface DashboardTrendCardProps {
  timelineData?: TimelineItem[];
  monthlyTimeline?: TimelineItem[];
}

export function DashboardTrendCard({
  timelineData = [],
  monthlyTimeline = [],
}: DashboardTrendCardProps) {
  const [isMounted, setIsMounted] = useState(false);
  const [viewFilter, setViewFilter] = useState<"All" | "Expired" | "NearExpiry" | "Upcoming">("All");

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Format data for continuous smooth curve with expired vs near expiry vs valid units
  const chartData = useMemo(() => {
    const rawSource =
      Array.isArray(monthlyTimeline) && monthlyTimeline.length > 0
        ? monthlyTimeline
        : Array.isArray(timelineData) && timelineData.length > 0
        ? timelineData
        : [];

    if (rawSource.length === 0) {
      // Fallback sample points including historical expired months
      return [
        {
          label: "Dec '20",
          fullMonth: "December 2020",
          dateKey: "2020-12",
          units: 30,
          expiredUnits: 30,
          nearExpiryUnits: 0,
          validUnits: 0,
          batchCount: 1,
          expiredBatches: 1,
          expiredMedicines: ["Doxofylline Tablets IP 400 mg [Lot I900139]"],
        },
        {
          label: "Oct '26",
          fullMonth: "October 2026",
          dateKey: "2026-10",
          units: 15,
          expiredUnits: 15,
          nearExpiryUnits: 0,
          validUnits: 0,
          batchCount: 1,
          expiredBatches: 1,
          expiredMedicines: ["Pan 40 [Lot PAN-3329]"],
        },
        {
          label: "Nov '26",
          fullMonth: "November 2026",
          dateKey: "2026-11",
          units: 48,
          expiredUnits: 0,
          nearExpiryUnits: 48,
          validUnits: 0,
          batchCount: 1,
          expiredBatches: 0,
        },
        {
          label: "Dec '26",
          fullMonth: "December 2026",
          dateKey: "2026-12",
          units: 90,
          expiredUnits: 0,
          nearExpiryUnits: 90,
          validUnits: 0,
          batchCount: 2,
          expiredBatches: 0,
        },
        {
          label: "Feb '27",
          fullMonth: "February 2027",
          dateKey: "2027-02",
          units: 150,
          expiredUnits: 0,
          nearExpiryUnits: 0,
          validUnits: 150,
          batchCount: 2,
          expiredBatches: 0,
        },
        {
          label: "Jun '27",
          fullMonth: "June 2027",
          dateKey: "2027-06",
          units: 465,
          expiredUnits: 0,
          nearExpiryUnits: 0,
          validUnits: 465,
          batchCount: 3,
          expiredBatches: 0,
        },
        {
          label: "Dec '27",
          fullMonth: "December 2027",
          dateKey: "2027-12",
          units: 99,
          expiredUnits: 0,
          nearExpiryUnits: 0,
          validUnits: 99,
          batchCount: 1,
          expiredBatches: 0,
        },
      ];
    }

    const normalized = rawSource.map((d: any) => {
      const expUnits = Number(d?.expiredUnits ?? 0);
      const nearUnits = Number(d?.nearExpiryUnits ?? 0);
      const totalUnits = Number(d?.units ?? d?.count ?? 0);
      const valUnits = Number(d?.validUnits ?? Math.max(totalUnits - expUnits - nearUnits, 0));

      return {
        ...d,
        label: d?.month || d?.label || d?.date || "Horizon",
        fullMonth: d?.fullMonth || d?.month || "Clinical Month",
        units: totalUnits,
        expiredUnits: expUnits,
        nearExpiryUnits: nearUnits,
        validUnits: valUnits,
        batchCount: Number(d?.batchCount ?? d?.batches ?? 0),
        expiredBatches: Number(d?.expiredBatches ?? 0),
        expiredMedicines: Array.isArray(d?.expiredMedicines) ? d.expiredMedicines : [],
        medicines: Array.isArray(d?.medicines) ? d.medicines : [],
      };
    });

    if (viewFilter === "Expired") {
      // Show only months with expired medicine units
      const onlyExpired = normalized.filter((d: any) => (d.expiredUnits || 0) > 0);
      return onlyExpired.length > 0 ? onlyExpired : normalized;
    }
    if (viewFilter === "NearExpiry") {
      // Show near expiry horizons
      const nearExp = normalized.filter((d: any) => (d.nearExpiryUnits || 0) > 0);
      return nearExp.length > 0 ? nearExp : normalized;
    }
    if (viewFilter === "Upcoming") {
      // Show future horizons (valid stock)
      const upcoming = normalized.filter((d: any) => (d.validUnits || 0) > 0);
      return upcoming.length > 0 ? upcoming : normalized;
    }

    return normalized;
  }, [monthlyTimeline, timelineData, viewFilter]);

  // Aggregated totals across displayed points
  const totalUnits = useMemo(() => {
    return chartData.reduce((acc, d) => acc + (d.units || 0), 0);
  }, [chartData]);

  const totalExpiredUnits = useMemo(() => {
    return chartData.reduce((acc, d) => acc + (d.expiredUnits || 0), 0);
  }, [chartData]);

  const totalNearExpiryUnits = useMemo(() => {
    return chartData.reduce((acc, d) => acc + (d.nearExpiryUnits || 0), 0);
  }, [chartData]);

  const totalValidUnits = useMemo(() => {
    return chartData.reduce((acc, d) => acc + (d.validUnits || 0), 0);
  }, [chartData]);

  return (
    <Card className="h-full flex flex-col justify-between">
      <CardHeader className="pb-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CardTitle className="text-sm font-bold text-stone-900">
                Month-by-Month Expiry & Inventory Tracker
              </CardTitle>
              {totalExpiredUnits > 0 && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                  <ShieldAlert className="h-3 w-3 text-rose-700" />
                  {totalExpiredUnits} units expired
                </span>
              )}
            </div>
            <CardDescription className="text-xs font-medium text-stone-600 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                Total tracked: <strong className="text-stone-900 font-bold">{totalUnits.toLocaleString()} units</strong>
              </span>
              <span className="text-rose-700 font-semibold flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-rose-600 inline-block" />
                {totalExpiredUnits.toLocaleString()} expired
              </span>
              <span className="text-amber-700 font-semibold flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500 inline-block" />
                {totalNearExpiryUnits.toLocaleString()} near exp (≤6m)
              </span>
              <span className="text-[#00594C] font-semibold flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-[#00594C] inline-block" />
                {totalValidUnits.toLocaleString()} safe shelf
              </span>
            </CardDescription>
          </div>

          {/* View Filter Pills (MedCounter Style) */}
          <div className="inline-flex rounded-xl bg-[#F6F4EE] border border-[#EDE8DF] p-0.5 text-xs self-start sm:self-auto shrink-0">
            {(
              [
                { key: "All", label: "All Months" },
                { key: "Expired", label: "Expired Only" },
                { key: "NearExpiry", label: "≤6m Near Exp" },
                { key: "Upcoming", label: "Safe Shelf" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setViewFilter(tab.key)}
                className={cn(
                  "rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer",
                  viewFilter === tab.key
                    ? "bg-white text-stone-900 shadow-2xs font-bold"
                    : "text-stone-600 hover:text-stone-900"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-2 pb-4 flex-1">
        <div className="h-56 sm:h-64 w-full">
          {isMounted ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 15, right: 10, left: -25, bottom: 0 }}>
                <defs>
                  {/* 1. Expired Units Gradient (Red) */}
                  <linearGradient id="expiredRedGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#DC2626" stopOpacity={0.35} />
                    <stop offset="85%" stopColor="#DC2626" stopOpacity={0.06} />
                    <stop offset="100%" stopColor="#DC2626" stopOpacity={0.0} />
                  </linearGradient>

                  {/* 2. Near Expiry Gradient (Yellow/Amber) */}
                  <linearGradient id="nearExpiryAmberGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F59E0B" stopOpacity={0.3} />
                    <stop offset="85%" stopColor="#F59E0B" stopOpacity={0.05} />
                    <stop offset="100%" stopColor="#F59E0B" stopOpacity={0.0} />
                  </linearGradient>

                  {/* 3. Valid Safe Units Gradient (Teal) */}
                  <linearGradient id="validTealGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#00594C" stopOpacity={0.25} />
                    <stop offset="85%" stopColor="#00594C" stopOpacity={0.03} />
                    <stop offset="100%" stopColor="#00594C" stopOpacity={0.0} />
                  </linearGradient>
                </defs>

                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={{ stroke: "#EDE8DF" }}
                  tick={{ fontSize: 11, fill: "#44403C", fontWeight: 600 }}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 10, fill: "#78716C", fontWeight: 500 }}
                  tickFormatter={(v) => `${v}`}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload;
                      const expUnits = Number(data.expiredUnits || 0);
                      const nearUnits = Number(data.nearExpiryUnits || 0);
                      const valUnits = Number(data.validUnits || 0);

                      return (
                        <div className="rounded-xl border border-[#EDE8DF] bg-white p-3.5 shadow-xl text-xs space-y-1.5 max-w-xs">
                          <div className="flex items-center justify-between border-b border-[#EDE8DF] pb-1.5">
                            <p className="font-bold text-stone-900 text-xs">{data.fullMonth || data.label}</p>
                            <span className="text-[10px] text-stone-600 font-medium">
                              {data.batchCount} batch{data.batchCount > 1 ? "es" : ""}
                            </span>
                          </div>

                          {/* Expired Units Highlight */}
                          {expUnits > 0 && (
                            <div className="bg-rose-50 border border-rose-200 rounded-lg p-2 text-rose-900 space-y-1">
                              <div className="flex items-center justify-between">
                                <span className="font-bold flex items-center gap-1 text-[11px] text-rose-800">
                                  <AlertTriangle className="h-3 w-3 text-rose-700 shrink-0" />
                                  Expired Units:
                                </span>
                                <strong className="text-xs text-rose-900">{expUnits.toLocaleString()} units</strong>
                              </div>
                              {data.expiredMedicines && data.expiredMedicines.length > 0 && (
                                <ul className="text-[10px] text-rose-800 list-disc list-inside space-y-0.5 pl-1">
                                  {data.expiredMedicines.slice(0, 3).map((m: string, i: number) => (
                                    <li key={i} className="truncate">{m}</li>
                                  ))}
                                </ul>
                              )}
                              <p className="text-[9px] text-rose-700 font-semibold tracking-tight">
                                Statutory Quarantine: Do not dispense.
                              </p>
                            </div>
                          )}

                          {/* Near Expiry Units */}
                          {nearUnits > 0 && (
                            <div className="flex items-center justify-between text-amber-900 text-xs">
                              <span className="flex items-center gap-1 font-medium">
                                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                Near Expiry (≤6m):
                              </span>
                              <span className="font-bold">{nearUnits.toLocaleString()} units</span>
                            </div>
                          )}

                          {/* Valid Stock */}
                          {valUnits > 0 && (
                            <div className="flex items-center justify-between text-[#00594C] text-xs">
                              <span className="flex items-center gap-1 font-medium">
                                <span className="h-1.5 w-1.5 rounded-full bg-[#00594C]" />
                                Safe Shelf Stock:
                              </span>
                              <span className="font-bold">{valUnits.toLocaleString()} units</span>
                            </div>
                          )}

                          {/* Month Total */}
                          <div className="border-t border-[#EDE8DF] pt-1 flex items-center justify-between text-[11px] text-stone-700 font-medium">
                            <span>Total scheduled in month:</span>
                            <span className="font-bold text-stone-900">{Number(data.units || 0).toLocaleString()} units</span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />

                {/* 1. Expired Units Area (Red - Highest Attention) */}
                <Area
                  type="monotone"
                  dataKey="expiredUnits"
                  stroke="#DC2626"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#expiredRedGrad)"
                  activeDot={{ r: 5, fill: "#DC2626", stroke: "#FFFFFF", strokeWidth: 2 }}
                />

                {/* 2. Near Expiry Units Area (Amber Yellow) */}
                <Area
                  type="monotone"
                  dataKey="nearExpiryUnits"
                  stroke="#F59E0B"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#nearExpiryAmberGrad)"
                  activeDot={{ r: 4, fill: "#F59E0B", stroke: "#FFFFFF", strokeWidth: 2 }}
                />

                {/* 3. Valid Stock Units Area (Forest Teal) */}
                <Area
                  type="monotone"
                  dataKey="validUnits"
                  stroke="#00594C"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#validTealGrad)"
                  activeDot={{ r: 4, fill: "#00594C", stroke: "#FFFFFF", strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-full w-full flex items-center justify-center text-xs text-stone-500 animate-pulse">
              Loading expiry timeline...
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
