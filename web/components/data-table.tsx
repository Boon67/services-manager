"use client"

/**
 * Client-side sorting, search and filtering for the app's tables. Data sets are
 * small (one company), so everything happens in the browser on the rows the
 * page already loaded.
 *
 *   const t = useTableControls(rows, {
 *     sorters: { name: (r) => r.name, total: (r) => Number(r.total) },
 *     search: (r) => [r.name, r.phone],
 *     initialSort: { key: "name", dir: "asc" },
 *   })
 *   <TableToolbar search={t.search} onSearch={t.setSearch} shown={t.rows.length} total={t.total}>…filters…</TableToolbar>
 *   <SortableHead label="Name" sortKey="name" sort={t.sort} onSort={t.toggleSort} />
 */

import { useMemo, useState, type ReactNode } from "react"
import { ArrowDown, ArrowUp, ArrowUpDown, Search, X } from "lucide-react"
import { TableHead } from "@/components/ui/table"
import { cn } from "@/lib/utils"

export type SortDir = "asc" | "desc"
export interface SortState { key: string; dir: SortDir }
type SortValue = string | number | Date | null | undefined | boolean

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

function compare(a: SortValue, b: SortValue): number {
  // Empty values always sort last, whichever direction.
  const ea = a === null || a === undefined || a === ""
  const eb = b === null || b === undefined || b === ""
  if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1
  if (a instanceof Date || b instanceof Date) return new Date(a as Date).getTime() - new Date(b as Date).getTime()
  if (typeof a === "number" && typeof b === "number") return a - b
  if (typeof a === "boolean" || typeof b === "boolean") return Number(a) - Number(b)
  return collator.compare(String(a), String(b))
}

/** Lower-cased, accent-free text for matching. */
export const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

/** Every whitespace-separated term must appear somewhere in the haystack. */
export function matchesQuery(haystack: string, query: string): boolean {
  const terms = normalize(query).split(/\s+/).filter(Boolean)
  if (!terms.length) return true
  const h = normalize(haystack)
  return terms.every((t) => h.includes(t))
}

export function useTableControls<T>(
  rows: T[] | undefined,
  opts: {
    sorters: Record<string, (r: T) => SortValue>
    search?: (r: T) => (string | null | undefined | number)[]
    filter?: (r: T) => boolean
    initialSort?: SortState
  },
) {
  const [sort, setSort] = useState<SortState | null>(opts.initialSort ?? null)
  const [search, setSearch] = useState("")
  const { sorters, search: searchFields, filter } = opts

  const result = useMemo(() => {
    let out = rows ?? []
    if (filter) out = out.filter(filter)
    if (search.trim() && searchFields) out = out.filter((r) => matchesQuery(searchFields(r).filter((v) => v !== null && v !== undefined).join(" "), search))
    if (sort && sorters[sort.key]) {
      const get = sorters[sort.key]
      const sign = sort.dir === "asc" ? 1 : -1
      // Stable: equal keys keep the server's order.
      out = out.map((r, i) => ({ r, i })).sort((a, b) => {
        const va = get(a.r), vb = get(b.r)
        const empty = (v: SortValue) => v === null || v === undefined || v === ""
        if (empty(va) || empty(vb)) return compare(va, vb) || a.i - b.i
        return sign * compare(va, vb) || a.i - b.i
      }).map((x) => x.r)
    }
    return out
    // sorters/searchFields/filter are recreated each render; their identity doesn't matter, their inputs do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, search, sort, filter])

  const toggleSort = (key: string) =>
    setSort((s) => (s?.key !== key ? { key, dir: "asc" } : s.dir === "asc" ? { key, dir: "desc" } : null))

  return { rows: result, total: rows?.length ?? 0, sort, toggleSort, search, setSearch }
}

export function SortableHead({
  label, sortKey, sort, onSort, className, align,
}: {
  label: string
  sortKey: string
  sort: SortState | null
  onSort: (key: string) => void
  className?: string
  align?: "right"
}) {
  const active = sort?.key === sortKey
  const Icon = !active ? ArrowUpDown : sort!.dir === "asc" ? ArrowUp : ArrowDown
  return (
    <TableHead className={className} aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={cn(
          "inline-flex items-center gap-1 -mx-1 px-1 rounded hover:text-foreground focus-visible:outline focus-visible:outline-2",
          align === "right" && "flex-row-reverse w-full justify-start",
          active && "text-foreground",
        )}
        title={`Sort by ${label.toLowerCase()}`}
      >
        {label}
        <Icon className={cn("size-3.5 shrink-0", !active && "opacity-40")} aria-hidden />
      </button>
    </TableHead>
  )
}

export function TableToolbar({
  search, onSearch, placeholder = "Search…", shown, total, children,
}: {
  search: string
  onSearch: (v: string) => void
  placeholder?: string
  shown: number
  total: number
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 mb-3">
      <div className="relative">
        <Search className="size-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className="border rounded-md h-9 pl-8 pr-7 text-sm bg-background w-64 max-w-full [&::-webkit-search-cancel-button]:hidden"
        />
        {search && (
          <button type="button" onClick={() => onSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label="Clear search">
            <X className="size-4" />
          </button>
        )}
      </div>
      {children}
      <span className="text-xs text-muted-foreground ml-auto">
        {shown === total ? `${total} ${total === 1 ? "row" : "rows"}` : `${shown} of ${total}`}
      </span>
    </div>
  )
}

/** A compact labelled <select> for toolbar filters. "" means "all". */
export function FilterSelect({
  label, value, onChange, options, allLabel = "All",
}: {
  label: string
  value: string
  onChange: (v: string) => void
  options: { value: string; label: string }[]
  allLabel?: string
}) {
  return (
    <select
      aria-label={label}
      title={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn("border rounded-md h-9 px-2 text-sm bg-background", value && "border-primary")}
    >
      <option value="">{`${label}: ${allLabel}`}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  )
}

/** Shown in place of rows when the filters hide everything. */
export function noMatchText(total: number, empty: string) {
  return total === 0 ? empty : "Nothing matches the current search or filters."
}
