"use client"

/**
 * Type-to-filter picker (combobox). Replaces long <select>s such as the
 * customer list: type a few characters of the name, phone, email or address
 * and the matches narrow as you type. Arrow keys + Enter to pick, Esc to close.
 */

import { useEffect, useId, useMemo, useRef, useState } from "react"
import { Check, ChevronsUpDown, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { matchesQuery } from "@/components/data-table"

export interface SearchOption {
  value: string
  label: string
  /** Secondary text shown under the label and included in matching (phone, address…). */
  hint?: string | null
  /** Extra text that is searched but not shown. */
  keywords?: string | null
}

const MAX_SHOWN = 50

export function SearchSelect({
  options, value, onChange, placeholder = "Search…", emptyText = "No matches", className, disabled, id, required, ariaLabel,
}: {
  options: SearchOption[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
  emptyText?: string
  className?: string
  disabled?: boolean
  id?: string
  required?: boolean
  ariaLabel?: string
}) {
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const selected = options.find((o) => o.value === value) ?? null

  const matches = useMemo(
    () => options.filter((o) => matchesQuery([o.label, o.hint, o.keywords].filter(Boolean).join(" "), query)),
    [options, query],
  )
  const shown = matches.slice(0, MAX_SHOWN)

  useEffect(() => setActive(0), [query, open])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close()
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [open])
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" })
  }, [active])

  function close() {
    setOpen(false)
    setQuery("")
  }
  function pick(o: SearchOption) {
    onChange(o.value)
    close()
    inputRef.current?.blur()
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      if (!open) setOpen(true)
      else setActive((i) => Math.min(i + 1, shown.length - 1))
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActive((i) => Math.max(i - 1, 0))
    } else if (e.key === "Enter") {
      if (open && shown[active]) {
        e.preventDefault()
        pick(shown[active])
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault()
        close()
      }
    } else if (e.key === "Tab") {
      close()
    }
  }

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={ariaLabel}
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        disabled={disabled}
        required={required && !value}
        className="border rounded-md h-9 pl-2 pr-14 text-sm bg-background w-full disabled:opacity-50"
        placeholder={selected ? selected.label : placeholder}
        value={open ? query : selected?.label ?? ""}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
        }}
        onKeyDown={onKeyDown}
      />
      <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center text-muted-foreground">
        {value && !disabled && (
          <button type="button" className="p-1 hover:text-foreground" aria-label="Clear selection" onClick={() => { onChange(""); inputRef.current?.focus() }}>
            <X className="size-3.5" />
          </button>
        )}
        <ChevronsUpDown className="size-4 mr-1" aria-hidden />
      </div>
      {open && !disabled && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 w-full max-h-72 overflow-auto rounded-md border bg-popover text-popover-foreground shadow-md py-1 text-sm"
        >
          {shown.length === 0 && <li className="px-3 py-2 text-muted-foreground">{emptyText}</li>}
          {shown.map((o, i) => (
            <li
              key={o.value}
              id={`${listId}-${i}`}
              data-index={i}
              role="option"
              aria-selected={o.value === value}
              className={cn("px-3 py-1.5 cursor-pointer flex items-start gap-2", i === active && "bg-accent text-accent-foreground")}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(o)
              }}
            >
              <Check className={cn("size-4 mt-0.5 shrink-0", o.value === value ? "opacity-100" : "opacity-0")} aria-hidden />
              <span className="min-w-0">
                <span className="block truncate">{o.label}</span>
                {o.hint && <span className="block truncate text-xs text-muted-foreground">{o.hint}</span>}
              </span>
            </li>
          ))}
          {matches.length > MAX_SHOWN && (
            <li className="px-3 py-1.5 text-xs text-muted-foreground">{matches.length - MAX_SHOWN} more — keep typing to narrow down</li>
          )}
        </ul>
      )}
    </div>
  )
}
