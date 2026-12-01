/**
 * Built-in help center content. Plain data so it ships with the app, works
 * offline on the LAN, and is searchable client-side.
 *
 * Body syntax (rendered by components/help-markdown.tsx — no raw HTML):
 *   ## Heading        - bullet        1. numbered
 *   **bold**  `code`  [link text](/help/slug or /path)
 *   > Tip text        (rendered as a callout)
 */

export type HelpRole = "TECHNICIAN" | "DISPATCHER" | "OFFICE_MANAGER" | "OWNER"
const ALL: HelpRole[] = ["TECHNICIAN", "DISPATCHER", "OFFICE_MANAGER", "OWNER"]
const OFFICE: HelpRole[] = ["DISPATCHER", "OFFICE_MANAGER", "OWNER"]
const BILLING: HelpRole[] = ["OFFICE_MANAGER", "OWNER"]
const OWNER: HelpRole[] = ["OWNER"]

export interface HelpArticle {
  slug: string
  title: string
  section: "Getting started" | "Daily work" | "Billing" | "Administration" | "Technicians" | "Troubleshooting"
  summary: string
  roles: HelpRole[]
  /** Page this article documents, for the "Open page" button. */
  page?: string
  body: string
}

export const HELP_ARTICLES: HelpArticle[] = [
  {
    slug: "getting-started",
    title: "Getting started checklist",
    section: "Getting started",
    summary: "The first things to set up after installing Services Manager.",
    roles: OWNER,
    body: `Welcome! Work through this list once and your team can start using the system.

## 1. Check your company details
Open [Settings](/settings) and confirm your company name, address, phone and email. These print on every invoice. Set your **sales tax %** and **payment terms** before you create any work orders.

## 2. Build your price book
Your [Price Book](/pricebook) holds the parts, labor and flat-rate services technicians add to work orders. Use **Add item** for each one. Prices are always read from the price book on the server, so a technician can't change a price on their phone. See [Price book](/help/price-book).

## 3. Set up maintenance programs
If you sell maintenance agreements, open [Agreements](/agreements) → **Manage tiers** and add your programs (for example Gold, Silver, Bronze) with the annual price, visits per year and member discount on parts.

## 4. Add your people
Go to [Users](/users) and add everyone who needs to sign in. Pick the right role — see [Roles and permissions](/help/roles). Each new person gets a temporary password that you share with them privately; they choose their own at first sign-in.

## 5. Add customers
Create customers on [Customers](/customers). Each customer needs at least one service location (address). Add their equipment from the customer's page so technicians see model numbers and refrigerant type on site.

## 6. Get technicians on the app
Follow [Setting up a technician's phone](/help/mobile-app) for each technician.

## 7. Make sure backups are running
Backups run every night automatically. See [Backups and restore](/help/backups) to check them.

> Tip: the menu on the left shows icons; click the expand button at its bottom to show the labels. Every page has a **?** button in its top-right corner that opens the help for that page.`,
  },
  {
    slug: "roles",
    title: "Roles and permissions",
    section: "Getting started",
    summary: "What technicians, dispatchers, office managers and owners can each do.",
    roles: ALL,
    body: `Every user has exactly one role. The owner can change roles at any time on [Users](/users).

## Technician
- Sees their jobs and schedule (web or mobile app)
- Moves a job through **Scheduled → En route → In progress → Completed**
- Builds work orders and captures the customer's signature
- Adds job notes and photos

## Dispatcher
Everything a technician can do, plus:
- Creates customers and jobs
- Assigns, reschedules and cancels jobs on the [Dispatch Board](/) and [Schedule](/schedule)
- Views and prints invoices

## Office manager
Everything a dispatcher can do, plus:
- Creates invoices and records or voids payments
- Sells, renews and cancels maintenance agreements
- Sees the [Dashboard](/dashboard) and reports

## Owner
Everything above, plus:
- Manages users: add, change role, deactivate, reset passwords — see [Managing users](/help/users)
- Changes company [Settings](/help/settings)
- Views the [Audit log](/help/audit-log)

> There must always be at least one active owner, and you can't remove your own owner role.`,
  },
  {
    slug: "dispatch-board",
    title: "Dispatch Board",
    section: "Daily work",
    summary: "Log new jobs, assign technicians and track today's work.",
    roles: OFFICE,
    page: "/",
    body: `The [Dispatch Board](/) is the office's home screen. It refreshes on its own, and **emergencies are always listed first**.

## Log a new job
1. Click **New job**.
2. Choose the customer and service location, the job type and a priority: **Emergency**, **Urgent**, **Standard** or **Flexible**.
3. Save. The job appears as **Unscheduled**.

## Assign and schedule
Pick a technician and a start/end time on the job and assign it. The job becomes **Scheduled**.

The system will not let you double-book a technician: if the time overlaps another appointment you'll see *"That technician already has an appointment overlapping this time slot."* Choose another time or technician.

## Reschedule or cancel
Assign the job again with a new time to reschedule. Cancelling is permanent — a cancelled job can't be reopened; log a new one instead.

## Job status
Technicians move jobs forward from their phone: **Scheduled → En route → In progress → Completed**. Steps can't be skipped. A technician who is en route can step back to Scheduled if plans change. Completed jobs are then invoiced from [Invoices](/help/invoices-payments).

Use the status filter to focus on one stage, e.g. everything In progress.`,
  },
  {
    slug: "schedule",
    title: "Schedule (calendar)",
    section: "Daily work",
    summary: "Day, week and month views of every technician's appointments.",
    roles: ALL,
    page: "/schedule",
    body: `[Schedule](/schedule) shows appointments on a calendar.

- Switch between **Day**, **Week** and **Month** with the buttons at the top; use **‹ ›** to move and **Today** to jump back.
- The **Unassigned** panel lists jobs still waiting for a technician.
- **Agreement visits due** lists maintenance visits owed to agreement customers — schedule these like any other job.

Emergency and urgent jobs are highlighted so they stand out on a busy day.`,
  },
  {
    slug: "customers",
    title: "Customers and equipment",
    section: "Daily work",
    summary: "Customer records, service locations, equipment and history.",
    roles: OFFICE,
    page: "/customers",
    body: `## Find a customer
Use the search box on [Customers](/customers) — it matches name, address and phone.

## Add a customer
Click **New customer**, enter their details and their first service location.

## The customer page
Click a customer to see:
- **Equipment** — units at each location (type, make/model, serial, tonnage, refrigerant such as R-410A or R-454B, warranty, condition). Keeping this current saves technicians a trip to the truck.
- **Service history** — past jobs.
- **Agreements** — their maintenance program, if any.

The top of the page shows their job count, total invoiced, total paid and what they still owe.

## Keep the record up to date
- **Edit** next to the name changes the name, type, phone or email.
- **Add service location** adds another address (rentals, a second building). Include access notes like gate codes or pets, and any hazards.
- **Add equipment** on a location records a new unit. Click any unit to edit it — for example to mark its condition as *Watch* or *Poor*, or to **recommend replacement** with a reason.
- **Retire unit** when equipment has been replaced or removed. It disappears from the list; past jobs that mention it are kept.`,
  },
  {
    slug: "agreements",
    title: "Maintenance agreements",
    section: "Daily work",
    summary: "Sell, renew and cancel maintenance programs; member discounts.",
    roles: BILLING,
    page: "/agreements",
    body: `Maintenance agreements are yearly programs (e.g. Gold, Silver, Bronze). Each tier sets:
- how many maintenance visits per year are included,
- the member discount on **parts** (labor and flat-rate services are always list price),
- the annual price.

## Sell an agreement
On [Agreements](/agreements) click **New agreement**, pick the customer, tier and start date. The included visits are generated automatically and show up under **Agreement visits due** on the [Schedule](/schedule).

## Discounts apply automatically
When a technician builds a work order for a customer with an active agreement, the member discount is applied to parts on the server — nobody has to remember.

## Renew or cancel
Use **Renew** near the end date. **Cancel** stops the agreement and skips any visits not yet done.

## Manage the program tiers
Office managers and owners click **Manage tiers** to add a tier, change its price, visits or discount, or **Retire** it. Changes only affect agreements sold afterwards; customers already on a retired tier keep their agreement until it ends.`,
  },
  {
    slug: "work-orders",
    title: "Work orders and signatures",
    section: "Daily work",
    summary: "Itemized, signed customer approval before the work is billed.",
    roles: ALL,
    page: "/work-orders",
    body: `A work order is the itemized quote the customer approves **before** you bill them.

## Build a work order
1. Open the job (on the phone: **Job Detail → Work order**; on the web: [Work Orders](/work-orders) → **Draft a work order**).
2. Add lines from the price book. Prices and member discounts are filled in automatically; tax uses the company rate from [Settings](/help/settings).
3. Remove any draft line you added by mistake.

## Get the customer's approval
Hand the phone to the customer. They draw their signature and type their name. Once signed, the work order is **locked** — lines can't be changed. If the customer declines, record the decline instead.

## Then invoice
A job with a work order can only be invoiced after the work order is approved, and the invoice will match it exactly.

> The signature capture records the terms shown, the signature image, the typed name and the time. It has not been reviewed as a legally compliant e-signature system — check with your attorney if you rely on it for disputes.`,
  },
  {
    slug: "invoices-payments",
    title: "Invoices and payments",
    section: "Billing",
    summary: "Create invoices, print them, record payments and fix mistakes.",
    roles: BILLING,
    page: "/invoices",
    body: `## Create an invoice
On [Invoices](/invoices) pick a **completed** job.
- If it has an approved work order, click **Invoice from WO-…** — the invoice copies the signed lines exactly.
- If it never needed one, add the lines from the price book and click **Create & send invoice**.

Each job can be invoiced once. The job then moves to **Invoiced**.

## Print or email an invoice
Click the invoice number or **View / print**, then **Print / Save PDF**. The invoice shows your company details, payment terms, any payments so far and your invoice footer from [Settings](/settings). Save it as PDF to email it.

## Record a payment
Services Manager does **not** process cards. Take payment however you normally do (cash, check, your card terminal, bank transfer), then record it:
1. Click **Record payment** on the invoice.
2. Enter the amount (partial payments are fine), the method, and a reference — **the check number is required for checks**; for cards use the terminal's approval or receipt number.
3. Set the date you received it if it wasn't today.

The invoice becomes **Partially paid** or **Paid** automatically. You can't record more than the balance due.

## Fix a mistake: void a payment
Bounced check, wrong amount or entered twice? Click **Payments** on the invoice, then **Void** on the wrong entry and give a reason. Voided payments stay visible (struck through) for your records, the balance is recalculated, and the void is written to the [Audit log](/help/audit-log). Then record the correct payment.

## Statuses
- **Sent** — nothing paid yet
- **Partially paid** — some paid, balance remaining
- **Paid** — fully paid
- **Void** — cancelled invoice`,
  },
  {
    slug: "price-book",
    title: "Price book",
    section: "Billing",
    summary: "Parts, labor and flat-rate services with your prices.",
    roles: ALL,
    page: "/pricebook",
    body: `The [Price Book](/pricebook) lists every billable item: **parts**, **labor** and **flat-rate** services, each with a price and whether it is taxable.

- Technicians pick from this list when building work orders; they can't type their own price for a price-book item.
- Member discounts from maintenance agreements apply to **parts** only.

## Add, change or retire items
Office managers and owners see an **Add item** form at the top. Use **Edit** on a row to change its name, type, price or taxable flag, and **Retire** for things you no longer sell (tick **Show retired** to see and restore them). Retired items can't be added to new work orders.

A price change affects new work orders only. Work orders and invoices already created keep the price they were created with.`,
  },
  {
    slug: "dashboard",
    title: "Dashboard and reports",
    section: "Billing",
    summary: "Revenue, open balances, AR aging and technician workload.",
    roles: BILLING,
    page: "/dashboard",
    body: `The [Dashboard](/dashboard) summarizes the business:
- **Revenue** — payments received (voided payments are excluded), with a 6-month trend.
- **Open AR** — what customers still owe.
- **AR aging** — unpaid balances by age: current, 30, 60 and 90+ days. Follow up on the oldest first.
- **Jobs by type**.
- **Maintenance pipeline** — agreement visits coming due.`,
  },
  {
    slug: "users",
    title: "Managing users",
    section: "Administration",
    summary: "Add people, change roles, deactivate accounts and reset passwords.",
    roles: OWNER,
    page: "/users",
    body: `Owners manage sign-ins on [Users](/users) (in the **Admin** section of the menu).

## Add a user
Enter a username, their name, optional email and a role, then **Add user**. Leave the password blank and a temporary one is generated and shown **once** — give it to them in person or by text. They must choose their own password the first time they sign in. Technicians are added to the dispatch roster automatically.

## Change a role
Pick a new role from the dropdown on their row. It takes effect on their next action.

## Someone forgot their password
Click **Reset password**. They're signed out everywhere and get a new temporary password to share with them.

## A phone was lost or stolen
Click **Sign out** on that person's row to end every session on every device immediately. Then reset their password.

## Someone left the company
Click **Deactivate**. They can't sign in, their sessions end immediately, and they're removed from the technician roster. Their history (jobs, notes, signatures) is kept. **Reactivate** brings them back.

> Locked out of the owner account? See [Troubleshooting](/help/troubleshooting) — you can reset it from the server.`,
  },
  {
    slug: "settings",
    title: "Company settings",
    section: "Administration",
    summary: "Company name, address, tax rate, payment terms and invoice footer.",
    roles: OWNER,
    page: "/settings",
    body: `[Settings](/settings) holds your company profile.

- **Company name** — shown at the top of the menu and on the sign-in screen.
- **Legal name, address, phone, email** — printed at the top of invoices.
- **Sales tax %** — applied to new work orders and invoices. Existing ones keep the tax they were created with. Set to 0 if you don't charge sales tax.
- **Payment terms** — days until an invoice is due (0 = due on receipt). Shown on printed invoices.
- **Invoice footer** — printed at the bottom of every invoice: how to pay, license numbers, a thank-you.
- **Time zone** — used for dates.

Every change is recorded in the [Audit log](/help/audit-log) with the old and new values.`,
  },
  {
    slug: "audit-log",
    title: "Audit log",
    section: "Administration",
    summary: "See who signed in, changed settings, took payments and more.",
    roles: OWNER,
    page: "/audit",
    body: `The [Audit log](/audit) records important actions with who did it, when, and from which address:
- sign-ins, sign-outs, **failed sign-ins** and blocked attempts
- password changes and resets
- users created, changed, deactivated or signed out
- settings changes (old → new value)
- invoices created, payments recorded and **voided** (with the reason)
- job status changes and scheduling
- work orders signed or declined

Filter by category or date range. Entries can't be edited or deleted from the app.

> Lots of failed sign-ins for one username? After 5 failures in 15 minutes that username is blocked from that address for 15 minutes. If it keeps happening, reset that user's password.`,
  },
  {
    slug: "account",
    title: "Your account and password",
    section: "Getting started",
    summary: "Change your password and sign out.",
    roles: ALL,
    page: "/account",
    body: `Click your name at the bottom of the left-hand menu to open [Account](/account).

## Change your password
Enter your current password and a new one (at least 10 characters), then **Change password**. Your other devices are signed out for safety.

## Temporary passwords
If the owner created your account or reset your password, you'll be asked to choose a new one right after signing in. You can't use the app until you do.

## Sign out
Use **Sign out** at the bottom of the left-hand menu. You stay signed in for 30 days on a device you use regularly.

Forgot your password? Ask the owner to reset it.`,
  },
  {
    slug: "mobile-app",
    title: "Setting up a technician's phone",
    section: "Technicians",
    summary: "Install the app, connect securely and sign in.",
    roles: ALL,
    body: `Technicians use the Services Manager mobile app in the field. The connection goes through **Tailscale**, a secure private network, so it works from anywhere with cell service — and nobody outside your company can reach the system.

## One-time setup per phone
1. Install **Tailscale** from the App Store or Google Play.
2. Open Tailscale and sign in with the company Tailscale account the owner invited the technician to. Leave it connected (it uses very little battery).
3. Install the **Services Manager** app.
4. Open it. The **Server** field should already show your company address (it looks like \`https://services.your-network.ts.net\`). If not, ask the owner for it.
5. Enter the username and temporary password the owner gave you, then choose your own password.

## Daily use
- **My Day** lists today's jobs. Tap one for details; tap the phone number to call the customer.
- Move the job along: **En route → In progress → Completed**.
- Add notes and photos to the job.
- Build the **work order** and get the customer's signature before you finish.
- **Schedule** shows your upcoming appointments.
- **Account** has change password and sign out.

> If the app says it can't reach the server, check that Tailscale is connected (the toggle in the Tailscale app).`,
  },
  {
    slug: "remote-access",
    title: "Remote access with Tailscale",
    section: "Administration",
    summary: "How phones and laptops reach the server securely from anywhere.",
    roles: OWNER,
    body: `The server lives on a Raspberry Pi in your office. **Tailscale** connects your devices to it over an encrypted private network, with a real HTTPS certificate, without opening any ports on your router.

## Add a device
1. In the Tailscale admin console, invite the person (or sign the device in with a shared company account).
2. On the device, install Tailscale and sign in.
3. Open the server's address — shown at the end of server setup, like \`https://services.your-network.ts.net\` — in the browser or the mobile app.

## Remove a device
When a phone is lost or someone leaves, remove the device in the Tailscale admin console **and** sign the person out on [Users](/users). Either one alone blocks access; doing both is safest.

## Who can reach the system?
Only devices signed in to your Tailscale network. Even then, everyone still needs a Services Manager username and password.`,
  },
  {
    slug: "backups",
    title: "Backups and restore",
    section: "Administration",
    summary: "Nightly backups, checking they ran, and restoring.",
    roles: OWNER,
    body: `The server backs up the whole database every night at 2:30 AM and keeps the last **14 days** in \`/var/backups/services-manager\` on the Pi. A backup is also taken automatically before every software update.

## Check backups are running
On the Pi:
- \`ls -lh /var/backups/services-manager\` — you should see one file per night.
- \`systemctl list-timers services-manager-backup\` — shows the next run.
- \`journalctl -u services-manager-backup -n 20\` — shows the last result.

## Take a backup now
\`sudo systemctl start services-manager-backup\`

## Restore
\`sudo ~/code/services-manager/deploy/restore.sh /var/backups/services-manager/<file>.dump\`

This stops the app, replaces **all** current data with the backup, and starts the app again. Anything entered after that backup is lost.

> Backups stay on the Pi's storage. If the SD card or drive fails, they're lost with it. Copy a recent file somewhere else from time to time (a USB stick or your computer).`,
  },
  {
    slug: "troubleshooting",
    title: "Troubleshooting and FAQ",
    section: "Troubleshooting",
    summary: "Can't sign in, can't connect, double-booking errors and more.",
    roles: ALL,
    body: `## "Invalid username or password"
Check caps lock. Usernames aren't case-sensitive, passwords are. Ask the owner to reset your password.

## "Too many failed attempts"
After 5 wrong passwords in 15 minutes you're blocked for 15 minutes. Wait, or ask the owner to reset your password.

## The owner is locked out
On the Pi, run:
\`cd ~/code/services-manager/web && npm run user -- reset <username>\`
It prints a temporary password. \`npm run user -- list\` shows all usernames.

## "You must change your password before continuing"
You're using a temporary password. Choose a new one on the [Account](/account) page (or the prompt in the mobile app).

## The mobile app can't reach the server
1. Make sure Tailscale is connected on the phone.
2. Check the **Server** address on the sign-in screen.
3. Ask the office to check the server is running (below).

## "That technician already has an appointment overlapping this time slot"
The system prevents double-booking. Pick another time or technician, or move the other appointment first.

## "Cannot move a job from X to Y"
Jobs follow a fixed order and can't skip steps. Completed, cancelled and invoiced jobs can't change.

## Is the server running?
On the Pi: \`sudo systemctl status services-manager\`. To restart: \`sudo systemctl restart services-manager\`. Recent errors: \`journalctl -u services-manager -n 50\`.

## Something else
Write down what you clicked and the exact message, and check the [Audit log](/help/audit-log) for the time it happened.`,
  },
]

export function articlesForRole(role: HelpRole | undefined): HelpArticle[] {
  return role ? HELP_ARTICLES.filter((a) => a.roles.includes(role)) : HELP_ARTICLES
}

export function getArticle(slug: string): HelpArticle | undefined {
  return HELP_ARTICLES.find((a) => a.slug === slug)
}

export const HELP_SECTIONS: HelpArticle["section"][] = [
  "Getting started", "Daily work", "Billing", "Technicians", "Administration", "Troubleshooting",
]
