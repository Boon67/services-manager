import Link from "next/link"
import type React from "react"

/**
 * Renders the small Markdown subset used by lib/help/articles.ts as React
 * elements (never raw HTML): ## headings, - bullets, 1. numbered lists,
 * > callouts, **bold**, `code`, [links](/path), and paragraphs.
 */

function inline(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const tok = m[0]
    const key = `${keyBase}-${i++}`
    if (tok.startsWith("**")) out.push(<strong key={key}>{tok.slice(2, -2)}</strong>)
    else if (tok.startsWith("`")) out.push(<code key={key} className="px-1 py-0.5 rounded bg-muted font-mono text-[0.85em] break-all">{tok.slice(1, -1)}</code>)
    else {
      const [, label, href] = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/)!
      out.push(href.startsWith("/")
        ? <Link key={key} href={href} className="text-primary underline underline-offset-2">{label}</Link>
        : <a key={key} href={href} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">{label}</a>)
    }
    last = m.index + tok.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function HelpMarkdown({ source }: { source: string }) {
  const blocks = source.trim().split(/\n\s*\n/)
  return (
    <div className="space-y-4 text-sm leading-6">
      {blocks.map((block, bi) => {
        const lines = block.split("\n")
        const key = `b${bi}`
        if (lines[0].startsWith("## ")) {
          const rest = lines.slice(1).join("\n").trim()
          return (
            <div key={key} className="space-y-2">
              <h2 className="text-base font-semibold pt-2">{lines[0].slice(3)}</h2>
              {rest && <HelpMarkdown source={rest} />}
            </div>
          )
        }
        if (lines.every((l) => /^- /.test(l))) {
          return <ul key={key} className="list-disc pl-5 space-y-1">{lines.map((l, i) => <li key={i}>{inline(l.slice(2), `${key}-${i}`)}</li>)}</ul>
        }
        if (lines.every((l) => /^\d+\. /.test(l))) {
          return <ol key={key} className="list-decimal pl-5 space-y-1">{lines.map((l, i) => <li key={i}>{inline(l.replace(/^\d+\. /, ""), `${key}-${i}`)}</li>)}</ol>
        }
        if (lines[0].startsWith("> ")) {
          return (
            <div key={key} className="border-l-4 border-primary/60 bg-muted/50 rounded-r-md px-4 py-2">
              {inline(lines.map((l) => l.replace(/^> ?/, "")).join(" "), key)}
            </div>
          )
        }
        return <p key={key}>{inline(lines.join(" "), key)}</p>
      })}
    </div>
  )
}
