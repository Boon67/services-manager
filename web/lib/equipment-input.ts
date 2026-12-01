/** Equipment field validation shared by POST /api/equipment and PATCH /api/equipment/:id. */

import { str, num, oneOf, isoDate, bool } from "@/lib/validate"

export const EQUIPMENT_TYPES = ["AC_UNIT", "FURNACE", "HEAT_PUMP", "BOILER", "MINI_SPLIT", "THERMOSTAT", "AIR_HANDLER", "ROOFTOP_UNIT", "IAQ_SYSTEM", "OTHER"] as const
export const REFRIGERANTS = ["R-22", "R-410A", "R-454B", "R-32", "NONE", "OTHER"] as const
export const SITE_LOCATIONS = ["ATTIC", "BASEMENT", "CLOSET", "CRAWLSPACE", "GARAGE", "ROOFTOP", "OUTDOOR", "UTILITY_ROOM", "OTHER"] as const
export const CONDITIONS = ["GREEN", "YELLOW", "RED"] as const

/** [column, value] pairs; fields absent from the body are undefined (left unchanged on PATCH). */
export function equipmentFields(b: Record<string, unknown>, requireType: boolean): [string, unknown][] {
  const u = <T,>(k: string, f: () => T) => (b[k] === undefined ? undefined : f())
  return [
    ["equipment_type", requireType || b.equipmentType !== undefined ? oneOf(b.equipmentType, "Equipment type", EQUIPMENT_TYPES, { required: true }) : undefined],
    ["manufacturer", u("manufacturer", () => str(b.manufacturer, "Manufacturer", { max: 80 }))],
    ["model", u("model", () => str(b.model, "Model", { max: 80 }))],
    ["serial_number", u("serialNumber", () => str(b.serialNumber, "Serial number", { max: 80 }))],
    ["tonnage", u("tonnage", () => num(b.tonnage, "Tonnage", { min: 0, max: 100 }))],
    ["seer_afue_rating", u("seerAfueRating", () => num(b.seerAfueRating, "SEER/AFUE", { min: 0, max: 100 }))],
    ["refrigerant_type", u("refrigerantType", () => oneOf(b.refrigerantType, "Refrigerant", REFRIGERANTS))],
    ["install_date", u("installDate", () => isoDate(b.installDate, "Install date"))],
    ["warranty_expires", u("warrantyExpires", () => isoDate(b.warrantyExpires, "Warranty expires"))],
    ["location_on_site", u("locationOnSite", () => oneOf(b.locationOnSite, "Location on site", SITE_LOCATIONS))],
    ["condition", u("condition", () => oneOf(b.condition, "Condition", CONDITIONS, { required: true }))],
    ["recommend_replacement", u("recommendReplacement", () => bool(b.recommendReplacement))],
    ["replacement_reason", u("replacementReason", () => str(b.replacementReason, "Replacement reason", { max: 300 }))],
    ["notes", u("notes", () => str(b.notes, "Notes", { max: 1000 }))],
    ["is_active", u("isActive", () => bool(b.isActive))],
  ]
}
