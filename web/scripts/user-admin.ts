/**
 * Command-line user administration — for when nobody can sign in (e.g. the owner
 * forgot their password) or for scripted setup. Talks to Postgres directly using
 * web/.env.local.
 *
 *   npm run user -- list
 *   npm run user -- reset <username> [newPassword]     # temp password if omitted
 *   npm run user -- create <username> <ROLE> "<Full Name>" [email] [password]
 *   npm run user -- set-role <username> <ROLE>
 *   npm run user -- deactivate <username>
 *   npm run user -- activate <username>
 *   npm run user -- signout <username>                 # end all sessions
 *
 * ROLE is one of OWNER, OFFICE_MANAGER, DISPATCHER, TECHNICIAN.
 */

import { createRequire } from "module"
import { Client } from "pg"
import { hashPassword, validatePassword, generateTempPassword } from "../lib/password"

const { pgConfig } = createRequire(__filename)("./pg-config.cjs")
const ROLES = ["OWNER", "OFFICE_MANAGER", "DISPATCHER", "TECHNICIAN"]

function die(msg: string): never {
  console.error(msg)
  process.exit(1)
}

async function findUser(c: Client, username: string) {
  const r = await c.query("SELECT user_id, tenant_id, username, role, is_active FROM users WHERE lower(username) = lower($1)", [username])
  if (!r.rows[0]) die(`No user "${username}".`)
  return r.rows[0]
}

async function syncTechnician(c: Client, userId: string, tenantId: string, role: string, active: boolean) {
  const isTech = role === "TECHNICIAN" && active
  const t = await c.query("SELECT 1 FROM technicians WHERE user_id = $1", [userId])
  if (t.rows.length) await c.query("UPDATE technicians SET is_active = $2 WHERE user_id = $1", [userId, isTech])
  else if (isTech) await c.query("INSERT INTO technicians (tenant_id, user_id) VALUES ($1, $2)", [tenantId, userId])
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2)
  if (!cmd) die("Usage: npm run user -- <list|reset|create|set-role|deactivate|activate|signout> ... (see scripts/user-admin.ts)")

  const c = new Client(pgConfig())
  await c.connect()
  try {
    switch (cmd) {
      case "list": {
        const r = await c.query(
          `SELECT username, full_name, role, is_active AS active, must_change_password AS temp_pw,
                  to_char(last_login_at, 'YYYY-MM-DD HH24:MI') AS last_login
             FROM users ORDER BY is_active DESC, role, username`,
        )
        console.table(r.rows)
        break
      }
      case "reset": {
        const [username, given] = args
        if (!username) die("Usage: reset <username> [newPassword]")
        const u = await findUser(c, username)
        const password = given ?? generateTempPassword()
        const invalid = validatePassword(password)
        if (invalid) die(invalid)
        // A password typed on the console is treated as final; a generated one must be changed.
        await c.query(
          `UPDATE users SET password_hash = $2, must_change_password = $3, password_changed_at = now(), is_active = true
            WHERE user_id = $1`,
          [u.user_id, await hashPassword(password), !given],
        )
        await c.query("DELETE FROM sessions WHERE user_id = $1", [u.user_id])
        console.log(`Password for ${u.username} reset${given ? "." : `. Temporary password: ${password}`}`)
        break
      }
      case "create": {
        const [username, role, fullName, email = "", given] = args
        if (!username || !role || !fullName) die('Usage: create <username> <ROLE> "<Full Name>" [email] [password]')
        if (!ROLES.includes(role)) die(`ROLE must be one of ${ROLES.join(", ")}`)
        const tenant = await c.query("SELECT tenant_id FROM tenants WHERE is_primary LIMIT 1")
        if (!tenant.rows[0]) die("Setup has not been completed — open the app in a browser to run the setup wizard first.")
        const password = given ?? generateTempPassword()
        const invalid = validatePassword(password)
        if (invalid) die(invalid)
        await c.query("BEGIN")
        const r = await c.query(
          `INSERT INTO users (tenant_id, username, email, full_name, role, password_hash, must_change_password, password_changed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7, now()) RETURNING user_id`,
          [tenant.rows[0].tenant_id, username, email, fullName, role, await hashPassword(password), !given],
        )
        await syncTechnician(c, r.rows[0].user_id, tenant.rows[0].tenant_id, role, true)
        await c.query("COMMIT")
        console.log(`Created ${username} (${role})${given ? "." : `. Temporary password: ${password}`}`)
        break
      }
      case "set-role": {
        const [username, role] = args
        if (!username || !ROLES.includes(role)) die(`Usage: set-role <username> <${ROLES.join("|")}>`)
        const u = await findUser(c, username)
        await c.query("UPDATE users SET role = $2 WHERE user_id = $1", [u.user_id, role])
        await syncTechnician(c, u.user_id, u.tenant_id, role, u.is_active)
        console.log(`${u.username} is now ${role}.`)
        break
      }
      case "activate":
      case "deactivate": {
        const [username] = args
        if (!username) die(`Usage: ${cmd} <username>`)
        const u = await findUser(c, username)
        const active = cmd === "activate"
        await c.query("UPDATE users SET is_active = $2 WHERE user_id = $1", [u.user_id, active])
        await syncTechnician(c, u.user_id, u.tenant_id, u.role, active)
        if (!active) await c.query("DELETE FROM sessions WHERE user_id = $1", [u.user_id])
        console.log(`${u.username} ${active ? "activated" : "deactivated"}.`)
        break
      }
      case "signout": {
        const [username] = args
        if (!username) die("Usage: signout <username>")
        const u = await findUser(c, username)
        const r = await c.query("DELETE FROM sessions WHERE user_id = $1", [u.user_id])
        console.log(`Ended ${r.rowCount} session(s) for ${u.username}.`)
        break
      }
      default:
        die(`Unknown command "${cmd}".`)
    }
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {})
    die((e as Error).message)
  } finally {
    await c.end()
  }
}

main()
