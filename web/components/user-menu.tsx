"use client"

/** Signed-in user lookup shared by the sidebar and pages (GET /api/auth/me). */


export interface Me {
  userId: string
  username: string
  fullName: string
  role: "TECHNICIAN" | "DISPATCHER" | "OFFICE_MANAGER" | "OWNER"
  mustChangePassword: boolean
}

export class UnauthorizedError extends Error {}

export async function fetchMe(): Promise<Me> {
  const res = await fetch("/api/auth/me")
  const data = await res.json()
  if (res.status === 401) throw new UnauthorizedError(data.error)
  if (!res.ok) throw new Error(data.error ?? "Failed to load session")
  return data
}
