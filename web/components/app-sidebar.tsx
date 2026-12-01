"use client"

import Image from "next/image"
import Link from "next/link"
import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import {
  BookOpen, CalendarDays, DatabaseBackup, ChartColumn, CircleHelp, CircleUser, ClipboardList, Contact, LayoutDashboard,
  DoorOpen, PanelLeftClose, PanelLeftOpen, Receipt, ScrollText, Settings, ShieldCheck, UserCog,
  type LucideIcon,
} from "lucide-react"
import { APP_TITLE, LOGO_SRC } from "@/lib/constants"
import { ThemeToggle } from "@/components/theme-toggle"
import { fetchMe, UnauthorizedError, type Me } from "@/components/user-menu"
import { SETUP_KEYS, useHealthProblems } from "@/components/health-banner"

type Role = Me["role"]
interface NavItem { href: string; label: string; icon: LucideIcon; roles?: Role[] }

const OFFICE: Role[] = ["DISPATCHER", "OFFICE_MANAGER", "OWNER"]
const BILLING: Role[] = ["OFFICE_MANAGER", "OWNER"]

const MAIN_NAV: NavItem[] = [
  { href: "/", label: "Dispatch Board", icon: LayoutDashboard, roles: OFFICE },
  { href: "/schedule", label: "Schedule", icon: CalendarDays },
  { href: "/customers", label: "Customers", icon: Contact, roles: OFFICE },
  { href: "/agreements", label: "Agreements", icon: ShieldCheck, roles: BILLING },
  { href: "/work-orders", label: "Work Orders", icon: ClipboardList },
  { href: "/invoices", label: "Invoices", icon: Receipt, roles: BILLING },
  { href: "/pricebook", label: "Price Book", icon: BookOpen },
  { href: "/dashboard", label: "Dashboard", icon: ChartColumn, roles: BILLING },
]

const ADMIN_NAV: NavItem[] = [
  { href: "/users", label: "Users", icon: UserCog, roles: ["OWNER"] },
  { href: "/settings", label: "Settings", icon: Settings, roles: ["OWNER"] },
  { href: "/backups", label: "Backups", icon: DatabaseBackup, roles: ["OWNER"] },
  { href: "/audit", label: "Audit Log", icon: ScrollText, roles: ["OWNER"] },
]

const STORAGE_KEY = "sm_sidebar_expanded"
/** Pages that render without the app chrome. */
const BARE_PATHS = ["/login", "/setup"]

async function logout() {
  await fetch("/api/auth/logout", { method: "POST" })
  window.location.href = "/login"
}

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`)
}

function NavLink({ item, pathname, expanded, dot }: { item: NavItem; pathname: string; expanded: boolean; dot?: string }) {
  const active = isActive(pathname, item.href)
  const Icon = item.icon
  return (
    <Link
      href={item.href}
      title={dot ?? (expanded ? undefined : item.label)}
      aria-label={dot ? `${item.label} (${dot})` : item.label}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-3 rounded-md h-10 px-3 text-sm transition-colors ${
        active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground"
      }`}
    >
      <span className="relative shrink-0">
        <Icon className="h-5 w-5" aria-hidden />
        {dot && <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-background" aria-hidden />}
      </span>
      {expanded && <span className="truncate">{item.label}</span>}
    </Link>
  )
}

/**
 * Left navigation. Collapsed it shows icons only (labels as tooltips); the
 * toggle at the bottom expands it to show labels, remembered per browser.
 * Items are filtered by role. Also bounces stale sessions to /login and
 * pending password changes to /account.
 */
export function AppSidebar({ companyName }: { companyName: string | null }) {
  const pathname = usePathname()
  const bare = BARE_PATHS.includes(pathname)
  const [expanded, setExpanded] = useState(false)
  const { data: me, error } = useQuery({ queryKey: ["me"], queryFn: fetchMe, enabled: !bare, retry: false })
  const problems = useHealthProblems()

  useEffect(() => {
    setExpanded(localStorage.getItem(STORAGE_KEY) === "1")
  }, [])

  useEffect(() => {
    if (bare) return
    if (error instanceof UnauthorizedError) window.location.href = `/login?next=${encodeURIComponent(pathname)}`
    else if (me?.mustChangePassword && pathname !== "/account") window.location.href = "/account?required=1"
  }, [error, me, pathname, bare])

  if (bare) return null

  const toggle = () => {
    setExpanded((e) => {
      localStorage.setItem(STORAGE_KEY, e ? "0" : "1")
      return !e
    })
  }
  const visible = (items: NavItem[]) => items.filter((i) => !i.roles || (me && i.roles.includes(me.role)))
  const admin = visible(ADMIN_NAV)
  const setup = problems.filter((p) => SETUP_KEYS.includes(p.key))
  const setupNote = setup.length ? setup.map((p) => p.title).join("; ") : undefined
  const title = companyName ?? APP_TITLE

  return (
    <aside
      className={`sticky top-0 h-screen shrink-0 border-r border-border bg-background flex flex-col transition-[width] duration-200 print:hidden ${
        expanded ? "w-56" : "w-16"
      }`}
      aria-label="Main navigation"
    >
      <div className={`h-14 flex items-center gap-2 border-b border-border ${expanded ? "px-4" : "justify-center px-2"}`}>
        {expanded && LOGO_SRC && <Image src={LOGO_SRC} alt="" width={28} height={28} className="shrink-0" />}
        {expanded && <span className="flex-1 text-sm font-semibold tracking-tight truncate" title={title}>{title}</span>}
        {/* Up here, away from Sign out: its arrow icon reads like "expand" when the two are stacked. */}
        <button
          type="button"
          onClick={toggle}
          title={expanded ? "Collapse menu" : "Expand menu"}
          aria-label={expanded ? "Collapse menu" : "Expand menu"}
          aria-expanded={expanded}
          className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
        >
          {expanded ? <PanelLeftClose className="h-5 w-5" /> : <PanelLeftOpen className="h-5 w-5" />}
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-2 space-y-1">
        {me && visible(MAIN_NAV).map((item) => <NavLink key={item.href} item={item} pathname={pathname} expanded={expanded} />)}
        {admin.length > 0 && (
          <>
            <div className="my-2 border-t border-border" />
            {expanded && <p className="px-3 pb-1 text-xs uppercase tracking-wide text-muted-foreground">Admin</p>}
            {admin.map((item) => <NavLink key={item.href} item={item} pathname={pathname} expanded={expanded} dot={item.href === "/settings" ? setupNote : undefined} />)}
          </>
        )}
      </nav>

      <div className="p-2 space-y-1 border-t border-border">
        <NavLink item={{ href: "/help", label: "Help", icon: CircleHelp }} pathname={pathname} expanded={expanded} />
        {me && (
          <NavLink item={{ href: "/account", label: me.fullName, icon: CircleUser }} pathname={pathname} expanded={expanded} />
        )}
        <button
          type="button"
          onClick={logout}
          title={expanded ? undefined : "Sign out"}
          aria-label="Sign out"
          className="w-full flex items-center gap-3 rounded-md h-10 px-3 text-sm text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
        >
          <DoorOpen className="h-5 w-5 shrink-0" aria-hidden />
          {expanded && <span>Sign out</span>}
        </button>
        <div className={`flex items-center ${expanded ? "" : "justify-center"} pt-1`}>
          <ThemeToggle />
        </div>
      </div>
    </aside>
  )
}
