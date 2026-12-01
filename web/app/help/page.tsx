"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { useQuery } from "@tanstack/react-query"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { fetchMe } from "@/components/user-menu"
import { articlesForRole, HELP_ARTICLES, HELP_SECTIONS } from "@/lib/help/articles"

export const dynamic = "force-dynamic"

export default function HelpCenterPage() {
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false })
  const [q, setQ] = useState("")
  const [showAll, setShowAll] = useState(false)

  const articles = useMemo(() => {
    const base = showAll || !me ? HELP_ARTICLES : articlesForRole(me.role)
    const needle = q.trim().toLowerCase()
    if (!needle) return base
    return base.filter((a) => `${a.title} ${a.summary} ${a.body}`.toLowerCase().includes(needle))
  }, [me, q, showAll])

  return (
    <main className="p-4 max-w-4xl mx-auto space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Help center</h1>
        <p className="text-sm text-muted-foreground">
          Guides for every part of Services Manager. Look for the <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border text-xs font-semibold">?</span> button on any page to jump straight to its help.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          className="border rounded-md h-10 px-3 text-sm bg-background flex-1 min-w-64"
          placeholder="Search help — e.g. “void payment”, “reset password”, “tailscale”"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
        />
        {me && (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
            Show topics for all roles
          </label>
        )}
      </div>

      {articles.length === 0 && <p className="text-sm text-muted-foreground">No help topics match “{q}”.</p>}

      {HELP_SECTIONS.map((section) => {
        const list = articles.filter((a) => a.section === section)
        if (!list.length) return null
        return (
          <section key={section} className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{section}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {list.map((a) => (
                <Link key={a.slug} href={`/help/${a.slug}`} className="block">
                  <Card className="h-full hover:border-primary transition-colors">
                    <CardHeader>
                      <CardTitle className="text-base">{a.title}</CardTitle>
                      <CardDescription>{a.summary}</CardDescription>
                    </CardHeader>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        )
      })}

      <Card>
        <CardContent className="pt-4 text-sm text-muted-foreground">
          Still stuck? See <Link href="/help/troubleshooting" className="text-primary underline">Troubleshooting and FAQ</Link>, or ask your office manager or the owner.
        </CardContent>
      </Card>
    </main>
  )
}
