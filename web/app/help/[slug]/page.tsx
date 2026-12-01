import Link from "next/link"
import { notFound } from "next/navigation"
import { Button } from "@/components/ui/button"
import { HelpMarkdown } from "@/components/help-markdown"
import { getArticle, HELP_ARTICLES } from "@/lib/help/articles"

const ROLE_LABEL: Record<string, string> = {
  TECHNICIAN: "Technicians", DISPATCHER: "Dispatchers", OFFICE_MANAGER: "Office managers", OWNER: "Owners",
}

export default async function HelpArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const article = getArticle(slug)
  if (!article) notFound()

  const related = HELP_ARTICLES.filter((a) => a.section === article.section && a.slug !== article.slug).slice(0, 4)
  const audience = article.roles.length === 4 ? "Everyone" : article.roles.map((r) => ROLE_LABEL[r]).join(", ")

  return (
    <main className="p-4 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link href="/help" className="text-sm text-muted-foreground hover:underline">← Help center</Link>
        {article.page && (
          <Button size="sm" variant="outline" asChild>
            <Link href={article.page}>Open this page</Link>
          </Button>
        )}
      </div>

      <article className="space-y-4">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{article.section} · For {audience}</p>
          <h1 className="text-2xl font-semibold">{article.title}</h1>
          <p className="text-sm text-muted-foreground">{article.summary}</p>
        </div>
        <HelpMarkdown source={article.body} />
      </article>

      {related.length > 0 && (
        <aside className="border-t pt-4 print:hidden">
          <p className="text-sm font-medium mb-2">Related</p>
          <ul className="text-sm space-y-1">
            {related.map((a) => (
              <li key={a.slug}><Link href={`/help/${a.slug}`} className="text-primary underline underline-offset-2">{a.title}</Link></li>
            ))}
          </ul>
        </aside>
      )}
    </main>
  )
}

export function generateStaticParams() {
  return HELP_ARTICLES.map((a) => ({ slug: a.slug }))
}
