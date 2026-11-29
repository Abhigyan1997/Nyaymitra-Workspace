// lib/contract-lifecycle.ts
//
// Single source of truth for the Contract Lifecycle Management (CLM) model.
// Everything here is derived from fields the API already returns, so no backend
// change is needed to adopt it.

import type { Contract, ContractStatus } from "@/lib/services/contract.service"

/* -------------------------------------------------------------------------- */
/* Stages                                                                      */
/* -------------------------------------------------------------------------- */

export type StageKey =
    | "draft"
    | "review"
    | "negotiation"
    | "approval"
    | "signature"
    | "active"
    | "closed"

export type Stage = {
    key: StageKey
    label: string
    hint: string
    statuses: ContractStatus[]
}

export const STAGES: Stage[] = [
    { key: "draft", label: "Draft", hint: "Prepare the first version", statuses: ["Draft"] },
    { key: "review", label: "Review", hint: "Internal legal and business review", statuses: ["Internal Review"] },
    { key: "negotiation", label: "Negotiation", hint: "Counterparty comments and redlines", statuses: ["Client Review", "Revision Requested"] },
    { key: "approval", label: "Approval", hint: "Final internal sign-off", statuses: ["Approved"] },
    { key: "signature", label: "Signature", hint: "Waiting for all parties to sign", statuses: ["Pending Signature"] },
    { key: "active", label: "Active", hint: "In force: monitor and renew", statuses: ["Executed", "Active"] },
    { key: "closed", label: "Closed", hint: "Expired, terminated or archived", statuses: ["Expired", "Terminated", "Archived"] },
]

export const stageOf = (status?: string | null): StageKey =>
    STAGES.find((s) => (s.statuses as string[]).includes(String(status)))?.key ?? "draft"

export const stageIndex = (status?: string | null) =>
    STAGES.findIndex((s) => s.key === stageOf(status))

export const stageMeta = (key: StageKey) => STAGES.find((s) => s.key === key)!

/** Stages that still need someone to do something. */
export const PRE_ACTIVE: StageKey[] = ["draft", "review", "negotiation", "approval", "signature"]

/* -------------------------------------------------------------------------- */
/* Transitions                                                                 */
/* -------------------------------------------------------------------------- */

export const NEXT_STATUS: Partial<Record<ContractStatus, ContractStatus>> = {
    Draft: "Internal Review",
    "Internal Review": "Client Review",
    "Client Review": "Approved",
    "Revision Requested": "Client Review",
    Approved: "Pending Signature",
    "Pending Signature": "Executed",
    Executed: "Active",
}

export const NEXT_ACTION_LABEL: Partial<Record<ContractStatus, string>> = {
    Draft: "Send for internal review",
    "Internal Review": "Share with counterparty",
    "Client Review": "Mark as approved",
    "Revision Requested": "Resume negotiation",
    Approved: "Send for signature",
    "Pending Signature": "Mark as executed",
    Executed: "Activate contract",
}

export const NEXT_ACTION_WHY: Partial<Record<ContractStatus, string>> = {
    Draft: "Finish the draft, then hand it to your reviewer.",
    "Internal Review": "Once your team is happy, send it to the other side.",
    "Client Review": "Record the counterparty's decision when it comes in.",
    "Revision Requested": "Changes were requested. Update the draft, then resume.",
    Approved: "Everything is agreed. Collect signatures next.",
    "Pending Signature": "Confirm once every party has signed.",
    Executed: "Switch the contract on so renewals and expiries are tracked.",
}

export const isTerminal = (status?: string | null) => stageOf(status) === "closed"

/* -------------------------------------------------------------------------- */
/* Dates                                                                       */
/* -------------------------------------------------------------------------- */

export const daysUntil = (v?: string | null): number | null => {
    if (!v) return null
    const d = new Date(v)
    return Number.isNaN(d.getTime()) ? null : Math.ceil((d.getTime() - Date.now()) / 86_400_000)
}

export const daysSince = (v?: string | null): number | null => {
    const d = daysUntil(v)
    return d === null ? null : -d
}

/* -------------------------------------------------------------------------- */
/* Counterparty                                                                */
/* -------------------------------------------------------------------------- */

export type Counterparty = { name: string; company: string; email: string; phone: string; address: string }

export function counterpartyOf(c: Contract): Counterparty {
    const raw = (c as unknown as Record<string, unknown>).counterparty
    const empty = { name: "", company: "", email: "", phone: "", address: "" }
    if (!raw) return empty
    if (typeof raw === "string") return { ...empty, name: /^(unknown|n\/a|na|none)$/i.test(raw.trim()) ? "" : raw }
    const o = raw as Record<string, unknown>
    const clean = (v: unknown) => {
        const x = String(v ?? "").trim()
        return /^(unknown|n\/a|na|none|null|undefined|-|—)$/i.test(x) ? "" : x
    }
    return {
        name: clean(o.name),
        company: clean(o.company),
        email: clean(o.email),
        phone: clean(o.phone),
        address: clean(o.address),
    }
}

/* -------------------------------------------------------------------------- */
/* Health and risk                                                             */
/* -------------------------------------------------------------------------- */

export type HealthLevel = "healthy" | "watch" | "risk" | "closed"

export type Assessment = {
    score: number
    level: HealthLevel
    reasons: string[]
    daysToExpiry: number | null
    daysToRenewal: number | null
    renewalWindow: boolean // active contract with expiry/renewal inside 90 days
    expiringSoon: boolean // inside 30 days
    overdue: boolean
    stage: StageKey
}

const hasDoc = (c: Contract) => {
    const x = c as unknown as Record<string, unknown>
    const present = (v: unknown) => (typeof v === "string" ? v.length > 0 : !!v)
    return present(x.currentDocument) || present(x.signedDocument) ||
        (Array.isArray(x.supportingDocuments) && x.supportingDocuments.length > 0)
}

export function assess(c: Contract): Assessment {
    const stage = stageOf(c.status)
    const cp = counterpartyOf(c)
    const dExp = daysUntil(c.expiryDate)
    const dRen = daysUntil(c.renewalDate)
    const reasons: string[] = []
    let score = 100

    const minus = (n: number, why: string) => { score -= n; reasons.push(why) }

    if (stage === "closed") {
        return {
            score: 100, level: "closed", reasons: [], daysToExpiry: dExp, daysToRenewal: dRen,
            renewalWindow: false, expiringSoon: false, overdue: false, stage,
        }
    }

    const overdue = stage === "active" && dExp !== null && dExp < 0
    const expiringSoon = stage === "active" && dExp !== null && dExp >= 0 && dExp <= 30
    const renewalWindow =
        stage === "active" &&
        ((dExp !== null && dExp >= 0 && dExp <= 90) || (dRen !== null && dRen >= 0 && dRen <= 90))

    if (overdue) minus(45, `Expired ${Math.abs(dExp!)} days ago but still marked active`)
    else if (expiringSoon) minus(20, `Expires in ${dExp} days`)
    else if (renewalWindow) minus(8, "Renewal window is open")

    if (!cp.name && !cp.company) minus(12, "No counterparty on record")
    else if (!cp.email) minus(4, "Counterparty has no email")

    if (c.contractValue === undefined || c.contractValue === null || Number(c.contractValue) === 0)
        minus(5, "No contract value")

    if (stage === "active" && !c.expiryDate) minus(12, "No expiry date, so it can't be tracked")
    if (stage === "active" && !c.effectiveDate) minus(4, "No effective date")

    if (!hasDoc(c)) minus(10, "No document attached")

    const idle = daysSince(c.updatedAt)
    if (PRE_ACTIVE.includes(stage) && idle !== null && idle > 14)
        minus(idle > 30 ? 18 : 10, `No movement for ${idle} days`)

    if (c.priority === "Urgent" && PRE_ACTIVE.includes(stage)) minus(6, "Urgent and not yet signed")

    score = Math.max(0, Math.min(100, score))
    const level: HealthLevel = score >= 80 ? "healthy" : score >= 55 ? "watch" : "risk"
    return { score, level, reasons, daysToExpiry: dExp, daysToRenewal: dRen, renewalWindow, expiringSoon, overdue, stage }
}

export const HEALTH_STYLE: Record<HealthLevel, { label: string; text: string; bg: string; ring: string; dot: string }> = {
    healthy: { label: "Healthy", text: "text-emerald-300", bg: "bg-emerald-500/10", ring: "#34d399", dot: "bg-emerald-400" },
    watch: { label: "Needs a look", text: "text-amber-300", bg: "bg-amber-500/10", ring: "#fbbf24", dot: "bg-amber-400" },
    risk: { label: "At risk", text: "text-red-300", bg: "bg-red-500/10", ring: "#f87171", dot: "bg-red-400" },
    closed: { label: "Closed", text: "text-zinc-400", bg: "bg-zinc-800/60", ring: "#52525b", dot: "bg-zinc-500" },
}

/* -------------------------------------------------------------------------- */
/* Milestones (key dates)                                                      */
/* -------------------------------------------------------------------------- */

export type Milestone = { key: string; label: string; date: string; days: number }

export function milestonesOf(c: Contract): Milestone[] {
    const out: Milestone[] = []
    const add = (key: string, label: string, v?: string | null) => {
        const d = daysUntil(v)
        if (v && d !== null) out.push({ key, label, date: v, days: d })
    }
    add("effective", "Takes effect", c.effectiveDate)
    add("renewal", "Renewal decision", c.renewalDate)
    add("expiry", "Expires", c.expiryDate)
    return out.sort((a, b) => a.days - b.days)
}

/* -------------------------------------------------------------------------- */
/* Readiness checklist (what a contract needs at each stage)                   */
/* -------------------------------------------------------------------------- */

export type Check = { label: string; done: boolean }

export function readinessFor(c: Contract, stage: StageKey): Check[] {
    const cp = counterpartyOf(c)
    const party = !!(cp.name || cp.company)
    const money = c.contractValue !== undefined && c.contractValue !== null && Number(c.contractValue) > 0
    switch (stage) {
        case "draft":
            return [
                { label: "Counterparty added", done: party },
                { label: "Contract type chosen", done: !!c.contractType },
                { label: "Draft document attached", done: hasDoc(c) },
            ]
        case "review":
            return [
                { label: "Contract value set", done: money },
                { label: "Effective date set", done: !!c.effectiveDate },
                { label: "Expiry date set", done: !!c.expiryDate },
            ]
        case "negotiation":
            return [
                { label: "Counterparty email on file", done: !!cp.email },
                { label: "Latest version attached", done: hasDoc(c) },
            ]
        case "approval":
            return [
                { label: "Value and dates confirmed", done: money && !!c.effectiveDate && !!c.expiryDate },
                { label: "Priority reviewed", done: !!c.priority },
            ]
        case "signature":
            return [
                { label: "Counterparty contact ready", done: !!(cp.email || cp.phone) },
                { label: "Final document attached", done: hasDoc(c) },
            ]
        case "active":
            return [
                { label: "Expiry date tracked", done: !!c.expiryDate },
                { label: "Renewal date set", done: !!c.renewalDate },
            ]
        default:
            return []
    }
}

/* -------------------------------------------------------------------------- */
/* Formatting                                                                  */
/* -------------------------------------------------------------------------- */

export function moneyCompact(
    value?: number | null,
    currency = "INR"
): string {
    if (value === undefined || value === null) return "—"

    const amount = Number(value)

    if (!Number.isFinite(amount)) return "—"

    const code = currency.toUpperCase()

    const symbols: Record<string, string> = {
        INR: "₹",
        USD: "$",
        EUR: "€",
        GBP: "£",
        JPY: "¥",
        AED: "AED ",
    }

    const symbol = symbols[code] ?? `${code} `
    const absolute = Math.abs(amount)
    const sign = amount < 0 ? "-" : ""

    const format = (n: number) =>
        n.toFixed(1).replace(/\.0$/, "")

    const units: [number, string][] = code === "INR"
        ? [[1e7, "Cr"], [1e5, "L"], [1e3, "K"]]
        : [[1e9, "B"], [1e6, "M"], [1e3, "K"]]

    for (const [divisor, suffix] of units) {
        if (absolute >= divisor) {
            return `${sign}${symbol}${format(absolute / divisor)}${suffix}`
        }
    }

    return `${sign}${symbol}${format(absolute)}`
}

export function dueLabel(days: number | null) {
    if (days === null) return ""
    if (days === 0) return "today"
    if (days < 0) return `${Math.abs(days)}d overdue`
    if (days === 1) return "tomorrow"
    return `in ${days}d`
}