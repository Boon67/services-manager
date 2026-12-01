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

Each job shows when it reached its current step (e.g. *En route since 8:52 AM*) and the earlier steps under the technician. **Active jobs** lists work still to do; choose **COMPLETED** or **All jobs** in the status filter to see finished ones. On the [Schedule](/schedule), completed jobs stay on the calendar, dimmed with a ✓, and hovering an appointment shows its times.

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

- It opens on **Week**. Switch between **Day**, **Week** and **Month** with the buttons at the top; use **‹ ›** to move and **Today** to jump back. Click a day in Week or Month to open it in Day view.
- The **Unassigned** panel lists jobs still waiting for a technician.
- **Agreement visits due** lists maintenance visits owed to agreement customers — schedule these like any other job.

## Scheduling by drag and drop (office)
Dispatchers, office managers and the owner can book and move jobs right on the calendar (on a computer; on a phone or tablet use **Assign** on the [Dispatch Board](/)):

- **Book a job:** drag it from **Unassigned** onto a technician's day in **Week** view — it goes in the first free 2-hour slot from 8 AM — or onto a time in their column in **Day** view.
- **Move an appointment:** drag it to another day or technician in Week view (it keeps its time), or to a new time or technician in Day view. Times snap to 15 minutes.
- Only jobs that haven't started can be moved. If the technician is already booked then, you'll see a message and nothing changes.
- To change how long an appointment is, use **Reschedule** on the Dispatch Board.

Emergency and urgent jobs are highlighted so they stand out on a busy day.`,
  },
  {
    slug: "photos",
    title: "Photos of equipment and sites",
    section: "Daily work",
    summary: "Take photos of equipment, model/serial plates and addresses, and review them with date and technician.",
    roles: ALL,
    page: "/customers",
    body: `## Taking photos on a job (app)
Open the job and scroll to **Photos**. Tap **Add**, then take a photo or choose several from the gallery. Pick what it is — **Equipment**, **Model / serial plate**, **Site / address**, **Problem found**, **Completed work** — and, if it shows a unit, pick the **equipment**. Add a caption if it helps, then **Upload**.

The photos list shows everything taken at that address before, so you can see last visit's photos; tap **This job** to see only today's.

> Get the whole data plate in frame and in focus — the office uses it to fill in model and serial numbers.

## Uploading in the browser
On a customer's page open the **Photos** tab (or click the camera button on an equipment row) and click **Add photos**. Choose the address, optionally the equipment, the type and a caption, then select one or more photos. On a phone browser this can open the camera directly.

## Reviewing photos
The **Photos** tab shows every photo for the customer, newest first. Filter by address, equipment, type, who took it, or a date range, or search captions, models and names. Click a photo to open it full size with its details:
- **Taken** — the date and time from the camera, when the photo has it.
- **Uploaded** — when it was added and by whom.
- **Equipment**, **Job** and **Address** it belongs to.
- **Camera** and **Location** (GPS, links to a map) when the phone recorded them.

Use the arrow keys or the side arrows to move between photos, and **Download** to save the original.

## Changing or deleting
The office can change a photo's type, caption or equipment, or delete it. Technicians can change or delete their own photos for 24 hours after uploading. Every upload, change and deletion is in the [Audit log](/help/audit-log).

Photos are included in [backups](/help/backups): deleting a photo removes it from the app but not from earlier backups.`,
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
A job with a work order can only be invoiced after the work order is approved, and the invoice will match it exactly. When the job is completed **and** the work order is signed (in either order), a **draft invoice is created automatically** and waits in **Invoices → Ready to send**.

> The signature capture records the terms shown, the signature image, the typed name and the time. It has not been reviewed as a legally compliant e-signature system — check with your attorney if you rely on it for disputes.`,
  },
  {
    slug: "invoices-payments",
    title: "Invoices and payments",
    section: "Billing",
    summary: "Draft invoices, email them to customers, record payments and fix mistakes.",
    roles: BILLING,
    page: "/invoices",
    body: `## From finished job to customer
1. The technician marks the job **Completed** on the phone.
2. If the customer signed the work order, a **draft invoice** is created automatically. It appears at the top of [Invoices](/invoices) under **Ready to send**.
3. Click **Review** to check it, then **Email PDF**. The customer's email address is filled in from their record — you can change it for this send.
4. The invoice becomes **Sent**. Every attempt (including failures, like a mistyped address) is listed under **Delivery history** on the invoice.

If the customer paid on the spot or you handed them a printed copy, use **Mark sent without email** instead. You can **Email again** any sent invoice.

> Text messages (SMS) aren't supported yet — email only. Email must be set up by the owner first in [Settings](/help/settings).

## Create an invoice by hand
Jobs with no work order aren't drafted automatically. On [Invoices](/invoices) type part of the customer's name or the job type under **Build an invoice**, pick the job, add lines from the price book and click **Create draft invoice**.
- A job with an approved work order that wasn't drafted for some reason can be invoiced here too — **Draft invoice from WO-…** copies the signed lines exactly.

Each job can be invoiced once. The job then moves to **Invoiced**.

## Print or email an invoice
Click the invoice number or **View / print**, then **Print** or **Download PDF** (the same PDF that is emailed). The invoice shows your company details, payment terms, any payments so far and your invoice footer from [Settings](/settings).

## Find an invoice
Type in the search box above the table (invoice number, customer, job type or email) and use the **Status** filter — e.g. **Not sent yet**, **Balance due** or **Void**. Click any column heading to sort; click again to reverse.

## Record a payment
Services Manager does **not** process cards. Take payment however you normally do (cash, check, your card terminal, bank transfer), then record it:
1. Click **Record payment** on the invoice.
2. Enter the amount (partial payments are fine), the method, and a reference — **the check number is required for checks**; for cards use the terminal's approval or receipt number.
3. Set the date you received it if it wasn't today.

The invoice becomes **Partially paid** or **Paid** automatically. You can't record more than the balance due.

You can record a payment on a draft too (the customer paid the technician on site). The invoice shows **Paid** but stays in **Ready to send** until you send it or mark it sent, so the customer still gets their copy.

## Fix a mistake: void a payment
Bounced check, wrong amount or entered twice? Click **Payments** on the invoice, then **Void** on the wrong entry and give a reason. Voided payments stay visible (struck through) for your records, the balance is recalculated, and the void is written to the [Audit log](/help/audit-log). Then record the correct payment.

## Fix a mistake: void an invoice
Wrong lines, wrong customer or a duplicate? Open the invoice and click **Void invoice**, then give a reason. An invoice with payments can't be voided — void the payments first. The voided invoice keeps its number (marked VOID, ignored by reports), and the job goes back to **Ready to invoice** so you can create a corrected one. Office managers and owners can void; it's recorded in the [Audit log](/help/audit-log).

## Tax
Sales tax is charged only on items marked **Taxable** in the [Price book](/help/price-book). Lines typed by hand are taxable. Non-taxable lines show "(not taxed)" on the invoice when an invoice mixes both.

## Statuses
- **Draft** — not sent, nothing paid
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
    summary: "Company name, address, tax rate, payment terms, invoice footer and invoice email.",
    roles: OWNER,
    page: "/settings",
    body: `[Settings](/settings) holds your company profile.

- **Company name** — shown at the top of the menu and on the sign-in screen.
- **Legal name, address, phone, email** — printed at the top of invoices.
- **Sales tax %** — applied to new work orders and invoices. Existing ones keep the tax they were created with. Set to 0 if you don't charge sales tax.
- **Payment terms** — days until an invoice is due (0 = due on receipt). Shown on printed invoices.
- **Invoice footer** — printed at the bottom of every invoice: how to pay, license numbers, a thank-you.
- **Time zone** — used for dates.

## Email (for sending invoices)
Invoices are emailed through your own mailbox's outgoing (SMTP) server.
1. Click a **Quick fill** button for your provider, or enter the host, port and security from your provider's help pages.
2. Enter the username and password. For Gmail/Google Workspace and Fastmail use an **app password**, not your normal one. The password is never shown again after saving.
3. Enter the **From address** (e.g. billing@yourcompany.com) and, optionally, a **Reply-to** address.
4. Tick **Send invoices by email**, click **Save email settings**, then **Send test** to yourself.

If a test fails, the message says why (wrong password, can't connect, etc.). The password is stored encrypted with a key kept on the Pi, not in backups — after restoring onto a new Pi you may need to type it in again.

## Alerts
The server checks itself every 15 minutes. Under **Alerts** choose who gets an email when backups or offsite copies stop, the disk is nearly full, or the app crashes. You get at most one email a day per problem, plus a note when it's fixed. Email (above) must be set up for alerts to send. Click **Send test alert** to check.

**Heartbeat URL (recommended):** the server can't email you if it has no power or its disk died. Create a free check at a monitoring service such as healthchecks.io with a 15-minute period, paste its ping URL here, and that service emails you when the Pi goes quiet.

Problems also show as a banner at the top of every page for owners and office managers.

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
    title: "Backups: schedule, download and restore",
    section: "Administration",
    summary: "Automatic backups, offsite copies, downloading, restoring and recovering after losing the Pi.",
    roles: OWNER,
    page: "/backups",
    body: `Owners manage backups on [Backups](/backups) (in the **Admin** section of the menu). A backup is a complete copy of the database — customers, equipment, jobs, work orders, invoices, payments, settings and users.

## Automatic backups
The **Schedule** card controls them:
- **How often** — every day, every week (pick the day), every 12 hours or every 6 hours.
- **At / Starting at** — the time, in your company time zone (from [Settings](/settings)). For every 6 or 12 hours, backups run at that time and every 6 or 12 hours after it.
- **Keep the newest** — how many automatic backups to keep. Older automatic backups are deleted as new ones are made. Lowering this deletes the extras when you save.

The card shows when the next backup will run and how the last one went. If an automatic backup fails it's retried an hour later, and the error is shown in red. Backups run on the server even when nobody has the app open.

## Offsite copy (do this first)
Backups on the Pi don't survive a fire, theft or a dead disk. The **Offsite copy** card sends an encrypted copy of each backup — database and photos — somewhere else:
- **Cloud storage:** any S3-compatible service. Backblaze B2 is inexpensive and simple: create a bucket and an application key limited to that bucket, click **Quick fill → Backblaze B2**, and fix the endpoint/region to match your bucket. Amazon S3, Wasabi and Cloudflare R2 work too.
- **USB drive:** a drive mounted under \`/media\` or \`/mnt\` (e.g. \`/media/usb/backups\`). Better than nothing, but only if the drive usually lives somewhere other than next to the Pi.

Then:
1. Choose an **encryption passphrase** (12+ characters; a few random words is ideal). **Write it down and keep it away from the Pi.** Without it, offsite copies can't be read — by anyone.
2. Click **Save**, then **Test connection**.
3. Tick **Offsite copies on**, choose how often to send (after every backup, daily or weekly) and how many to keep, and **Save**. **Upload now** sends one immediately.

Only new photos are uploaded each time, so copies after the first are small. Backups that have been copied show an **Offsite** badge. If copies stop, you get an alert (see [Settings → Alerts](/help/settings)).

## Back up now
Click **Back up now** before anything risky — a big price change, cleaning up old customers — so you can go back if needed. Manual backups are never deleted automatically. A backup is also made automatically before every software update.

## Download a copy
Each backup has two parts: **Database** (a \`.dump\` file with all records) and **Photos** (a \`.tar\` file with every photo at that moment). Download both to keep a complete copy. Do this regularly and keep the file somewhere other than the server — a USB drive, another computer or your cloud storage — so a failed SD card or a stolen Pi doesn't take your records with it.

> Backup files contain everything, including customer details and password hashes. Store them as securely as the server itself. Every download is recorded in the [Audit log](/help/audit-log).

## Delete a backup
Use the bin icon. This can't be undone.

## Restore
Restoring replaces **all** current data with the backup, so it's done on the server, not from the web page:
1. If the files were downloaded, copy them back onto the Pi.
2. On the Pi run \`sudo ~/code/services-manager/deploy/restore.sh <backup-folder>/<file>.dump\` and type **RESTORE** to confirm. Backups still on the Pi restore their photos automatically. For downloaded files, add the photos file: \`… restore.sh <file>.dump <file>_photos.tar\`.

A safety backup of the current data and photos is taken first. The backup is loaded into a separate database and only swapped in once it has fully loaded, so a damaged file leaves your current data untouched. Then the app restarts. Anything entered after that backup was made is lost.

## If the Pi is lost or dead
You need: a new Pi, your offsite storage login (or the USB drive), and the passphrase.
1. Set up the new Pi with \`./deploy/setup-pi.sh\` (see the README) — don't run the setup wizard.
2. Download and decrypt the newest offsite copy:
   - Cloud: \`cd ~/code/services-manager/web && OFFSITE_ACCESS_KEY_ID=… OFFSITE_SECRET_ACCESS_KEY=… npm run offsite -- fetch latest --bucket <bucket> --endpoint <endpoint> --prefix services-manager\`
   - USB: \`npm run offsite -- fetch latest --folder /media/usb/backups\`
   It asks for the passphrase and prints the restore command.
3. Run the printed \`sudo ./deploy/restore.sh …\` command.
4. Re-enter the email password and offsite secret in Settings and Backups (they're encrypted with a key that stayed on the old Pi).

Practise this once on a spare Pi or SD card so you know it works.

## From the command line
- \`npm run backup\` (in \`~/code/services-manager/web\`) makes a backup now.
- \`npm run backup -- --list\` lists them.
- \`npm run offsite -- status | test | run | list | fetch latest\` manages offsite copies.
- \`npm run alert -- --status\` shows anything that needs attention.`,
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

## A red or yellow banner at the top of the page
The server found a problem that puts your records at risk (backups stopped, no offsite copy, disk nearly full) or a missing setup (email). The banner says what's wrong; owners can click **Fix this**. Yellow warnings can be hidden until you next sign in; red ones stay until fixed.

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
