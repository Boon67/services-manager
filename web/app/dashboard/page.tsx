"use client"

import { useQuery } from "@tanstack/react-query"
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid, Legend,
} from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { ChartTooltip, formatTick, getYAxisWidth } from "@/components/chart-utils"
import { HelpLink } from "@/components/help-link"

export const dynamic = "force-dynamic"

interface Kpis {
  revenue: number
  priorRevenue: number
  jobCount: number
  priorJobCount: number
  avgTicket: number
  closeRate: number
}

interface Revenue {
  weekly: { week: string; revenue: number }[]
  byType: { job_type: string; count: number }[]
}

interface ArAging {
  current: number
  days30: number
  days60: number
  days90plus: number
  total: number
}

interface Pipeline {
  dueThisMonth: number
  dueNextMonth: number
  renewalsIn60Days: number
  activeAgreements: number
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  const data = await res.json()
  if (!res.ok) throw new Error(data.error ?? `Failed to load ${url}`)
  return data
}

const COLORS = ["#29B5E8", "#27AE60", "#F39C12", "#E74C3C", "#9B59B6", "#3498DB", "#1ABC9C", "#E67E22"]

const fmtUsd = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n)
const pctChange = (curr: number, prev: number) => (prev > 0 ? Math.round(((curr - prev) / prev) * 100) : 0)

function ErrorText({ error }: { error: unknown }) {
  return <p className="text-sm text-destructive">{(error as Error).message}</p>
}

function Change({ curr, prev }: { curr: number; prev: number }) {
  const pct = pctChange(curr, prev)
  const cls = pct > 0 ? "text-emerald-600" : pct < 0 ? "text-red-600" : "text-muted-foreground"
  return <span className={`text-xs font-medium ${cls}`}>{pct > 0 ? "+" : ""}{pct}% vs last month</span>
}

function KpiCard({ label, value, sub, loading }: { label: string; value?: string; sub?: React.ReactNode; loading: boolean }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1">
        {loading ? (
          <>
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-3 w-20" />
          </>
        ) : (
          <>
            <div className="text-3xl font-semibold tabular-nums">{value}</div>
            <div>{sub}</div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

function RowsSkeleton() {
  return (
    <div className="space-y-3">
      {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-5 w-full" />)}
    </div>
  )
}

function StatRow({ label, value, dot }: { label: string; value: string; dot?: string }) {
  return (
    <div className="flex items-center justify-between py-2 border-b last:border-0 text-sm">
      <span className="flex items-center gap-2">
        {dot && <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />}
        {label}
      </span>
      <span className="font-semibold tabular-nums">{value}</span>
    </div>
  )
}

export default function DashboardPage() {
  const kpis = useQuery({
    queryKey: ["reports", "kpis", "this_month"],
    queryFn: () => fetchJson<Kpis>("/api/reports/kpis?range=this_month&compare=last_month"),
  })
  const revenue = useQuery({
    queryKey: ["reports", "revenue", 6],
    queryFn: () => fetchJson<Revenue>("/api/reports/revenue?months=6"),
  })
  const ar = useQuery({
    queryKey: ["reports", "ar-aging"],
    queryFn: () => fetchJson<ArAging>("/api/reports/ar-aging"),
  })
  const pipeline = useQuery({
    queryKey: ["reports", "pipeline"],
    queryFn: () => fetchJson<Pipeline>("/api/reports/pipeline"),
  })

  // Attention items derived from data already loaded; shown only when non-zero.
  const alerts: { label: string; tone: "destructive" | "secondary" }[] = []
  if (ar.data && ar.data.days90plus > 0) alerts.push({ label: `${fmtUsd(ar.data.days90plus)} AR over 90 days`, tone: "destructive" })
  if (ar.data && ar.data.days60 > 0) alerts.push({ label: `${fmtUsd(ar.data.days60)} AR at 60 days`, tone: "secondary" })
  if (pipeline.data && pipeline.data.renewalsIn60Days > 0)
    alerts.push({ label: `${pipeline.data.renewalsIn60Days} renewals in 60 days`, tone: "secondary" })
  if (pipeline.data && pipeline.data.dueThisMonth > 0)
    alerts.push({ label: `${pipeline.data.dueThisMonth} maintenance visits due this month`, tone: "secondary" })

  const weekly = revenue.data?.weekly ?? []

  return (
    <main className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold">Dashboard</h1><HelpLink slug="dashboard" /></div>
        <p className="text-sm text-muted-foreground">Revenue and performance metrics.</p>
      </div>

      {kpis.error && <ErrorText error={kpis.error} />}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Revenue"
          loading={kpis.isLoading}
          value={kpis.data && fmtUsd(kpis.data.revenue)}
          sub={kpis.data && <Change curr={kpis.data.revenue} prev={kpis.data.priorRevenue} />}
        />
        <KpiCard
          label="Jobs Completed"
          loading={kpis.isLoading}
          value={kpis.data && kpis.data.jobCount.toLocaleString()}
          sub={kpis.data && <Change curr={kpis.data.jobCount} prev={kpis.data.priorJobCount} />}
        />
        <KpiCard
          label="Avg Ticket"
          loading={kpis.isLoading}
          value={kpis.data && fmtUsd(kpis.data.avgTicket)}
          sub={<span className="text-xs text-muted-foreground">This month</span>}
        />
        <KpiCard
          label="Close Rate"
          loading={kpis.isLoading}
          value={kpis.data && `${Math.round(kpis.data.closeRate)}%`}
          sub={<span className="text-xs text-muted-foreground">Work order approval</span>}
        />
      </div>

      {alerts.length > 0 && (
        <Card>
          <CardContent className="pt-6 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium mr-2">Needs attention:</span>
            {alerts.map((a) => <Badge key={a.label} variant={a.tone}>{a.label}</Badge>)}
          </CardContent>
        </Card>
      )}

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Revenue Trend (6 months)</CardTitle></CardHeader>
          <CardContent>
            {revenue.error && <ErrorText error={revenue.error} />}
            {revenue.isLoading && <Skeleton className="h-72 w-full" />}
            {revenue.data && (weekly.length === 0 ? (
              <p className="text-sm text-muted-foreground">No revenue recorded yet.</p>
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={weekly}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="week" tick={{ fontSize: 12 }} />
                    <YAxis width={getYAxisWidth(weekly, "revenue")} tickFormatter={formatTick} tick={{ fontSize: 12 }} />
                    <Tooltip content={<ChartTooltip />} />
                    <Bar dataKey="revenue" name="Revenue" fill="#29B5E8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Jobs by Type</CardTitle></CardHeader>
          <CardContent>
            {revenue.error && <ErrorText error={revenue.error} />}
            {revenue.isLoading && <Skeleton className="h-72 w-full rounded-full" />}
            {revenue.data && (revenue.data.byType.length === 0 ? (
              <p className="text-sm text-muted-foreground">No jobs recorded yet.</p>
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={revenue.data.byType} dataKey="count" nameKey="job_type" innerRadius={50} outerRadius={90}>
                      {revenue.data.byType.map((t, i) => <Cell key={t.job_type} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>AR Aging</CardTitle>
            {ar.data && <span className="text-sm text-muted-foreground">Total {fmtUsd(ar.data.total)}</span>}
          </CardHeader>
          <CardContent>
            {ar.error && <ErrorText error={ar.error} />}
            {ar.isLoading && <RowsSkeleton />}
            {ar.data && (
              <>
                <StatRow label="Current" value={fmtUsd(ar.data.current)} dot="bg-emerald-500" />
                <StatRow label="30 days" value={fmtUsd(ar.data.days30)} dot="bg-amber-500" />
                <StatRow label="60 days" value={fmtUsd(ar.data.days60)} dot="bg-orange-500" />
                <StatRow label="90+ days" value={fmtUsd(ar.data.days90plus)} dot="bg-red-500" />
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Maintenance Pipeline</CardTitle></CardHeader>
          <CardContent>
            {pipeline.error && <ErrorText error={pipeline.error} />}
            {pipeline.isLoading && <RowsSkeleton />}
            {pipeline.data && (
              <>
                <StatRow label="Visits due this month" value={String(pipeline.data.dueThisMonth)} />
                <StatRow label="Visits due next month" value={String(pipeline.data.dueNextMonth)} />
                <StatRow label="Renewals in 60 days" value={String(pipeline.data.renewalsIn60Days)} />
                <StatRow label="Active agreements" value={String(pipeline.data.activeAgreements)} />
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  )
}
