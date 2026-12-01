import Link from "next/link"

/** Small "?" button that opens the help article for the current page. */
export function HelpLink({ slug, label = "Help for this page" }: { slug: string; label?: string }) {
  return (
    <Link
      href={`/help/${slug}`}
      title={label}
      aria-label={label}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold text-muted-foreground hover:bg-accent hover:text-foreground transition-colors print:hidden"
    >
      ?
    </Link>
  )
}
