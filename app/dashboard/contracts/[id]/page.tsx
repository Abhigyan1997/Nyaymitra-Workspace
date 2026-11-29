// app/dashboard/contracts/[id]/page.tsx
"use client"

import * as React from "react"
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import {
    ArrowLeft, ArrowRight, CalendarDays, Check, Circle, Download, Eye, FileText, Loader2,
    Pencil, RefreshCw, ShieldCheck, Trash2, Upload, X,
} from "lucide-react"

import {
    CommentComposer,
    ContractActivity,
    ContractDocuments,
    ContractOverview,
    PriorityBadge,
    StatusBadge,
} from "@/components/contracts/contracts"
import { HealthBadge, HealthRing, LifecycleStepper, PriorityPill, StatusPill } from "@/components/contracts/lifecycle"
import { ContractPreview, isPreviewableMime } from "@/components/contracts/preview"
import {
    contractService,
    type Contract,
    type ContractActivity as ApiContractActivity,
    type ContractComment,
    type ContractRequest,
    type ContractType,
    type ContractPriority,
    type ContractStatus,
} from "@/lib/services/contract.service"
import { formatContractDate, getContractVersionLabel } from "@/lib/contracts"
import {
    HEALTH_STYLE, NEXT_ACTION_LABEL, NEXT_ACTION_WHY, NEXT_STATUS, STAGES, assess,
    dueLabel, milestonesOf, readinessFor, stageIndex, stageOf,
} from "@/lib/contract-lifecycle"
import { premiumToast } from "@/lib/premium-toast"

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type PageState = "loading" | "contract" | "request" | "not-found" | "error"
type TabKey = "overview" | "preview" | "lifecycle" | "documents" | "versions" | "activity"

type DetailComment = {
    _id?: string
    id?: string
    message?: string
    comment?: string
    text?: string
    content?: string
    createdAt?: string
    user?: unknown
    createdBy?: unknown
    author?: unknown
    authorRole?: string
    isInternal?: boolean
    attachments?: unknown[]
}

type FinalFileType = "pdf" | "docx" | "signedPdf"

interface EditFormState {
    title: string
    contractType: ContractType | ""
    counterpartyName: string
    counterpartyCompany: string
    counterpartyEmail: string
    counterpartyPhone: string
    counterpartyAddress: string
    description: string
    priority: ContractPriority | ""
    status: ContractStatus | ""
    effectiveDate: string
    expiryDate: string
    renewalDate: string
    contractValue: string
    currency: string
}

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

const CONTRACT_TYPE_OPTIONS: ContractType[] = [
    "NDA", "Employment Agreement", "Vendor Agreement", "Service Agreement",
    "Consulting Agreement", "Partnership Agreement", "Shareholder Agreement",
    "Lease Agreement", "MSA", "SLA", "Privacy Policy", "Terms & Conditions",
    "Website Policy", "Founders Agreement", "Investment Agreement", "Custom Contract", "Other",
]

const PRIORITY_OPTIONS: ContractPriority[] = ["Low", "Medium", "High", "Urgent"]

const STATUS_OPTIONS = STAGES.flatMap((s) => s.statuses) as ContractStatus[]

const LOCKED_STATUSES: ContractStatus[] = ["Executed", "Terminated", "Expired", "Active", "Archived"]

const FINAL_FILE_CANDIDATES: FinalFileType[] = ["signedPdf", "pdf", "docx"]

const TAB_LABELS: Array<{ key: TabKey; label: string }> = [
    { key: "overview", label: "Overview" },
    { key: "preview", label: "Preview" },
    { key: "lifecycle", label: "Lifecycle" },
    { key: "documents", label: "Documents" },
    { key: "versions", label: "Versions" },
    { key: "activity", label: "Activity" },
]

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const isContractLocked = (c: Contract) => LOCKED_STATUSES.includes(c.status)

function isNotFoundError(error: unknown): boolean {
    if (!(error instanceof Error)) return false
    const m = error.message.toLowerCase()
    return m.includes("404") || m.includes("not found")
}

function normalizeComments(comments: ContractComment[]): DetailComment[] {
    if (!Array.isArray(comments)) return []
    return comments.map((c) => {
        const author = c.author
        return {
            _id: c._id, id: c._id,
            message: c.message, comment: c.message, text: c.message, content: c.message,
            createdAt: c.createdAt,
            author, user: author, createdBy: author,
            authorRole: c.authorRole, isInternal: c.isInternal, attachments: c.attachments ?? [],
        }
    })
}

function normalizeActivities(activities: ApiContractActivity[]) {
    return activities as unknown as Array<{
        _id?: string; id?: string; action?: string; event?: string; type?: string
        title?: string; label?: string; description?: string; detail?: string
        createdAt?: string; date?: string; performedBy?: unknown; user?: unknown
    }>
}

function hasAnyFinalDocument(contract: Contract): boolean {
    const isPresent = (v: unknown) => (!v ? false : typeof v === "string" ? v.length > 0 : typeof v === "object")
    return isPresent(contract.currentDocument) || isPresent(contract.signedDocument)
}

const isAbsoluteUrl = (v: string) => /^https?:\/\//i.test(v)

function formatBytes(bytes: number | undefined): string {
    if (!bytes || bytes <= 0) return "—"
    const units = ["B", "KB", "MB", "GB"]
    let value = bytes, unit = 0
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1 }
    return `${value.toFixed(value >= 10 || unit === 0 ? 0 : 1)} ${units[unit]}`
}

const getDocumentDisplayName = (doc: { name?: string; originalName?: string; fileName?: string }) =>
    doc.originalName || doc.fileName || doc.name || "Untitled document"

const getDocumentSize = (doc: { size?: number; fileSize?: number }) => doc.size ?? doc.fileSize

function toDateInputValue(value?: string | null): string {
    if (!value) return ""
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10)
}

function extractCounterparty(raw: unknown) {
    const empty = { name: "", company: "", email: "", phone: "", address: "" }
    if (!raw) return empty
    if (typeof raw === "string") return { ...empty, name: raw }
    const o = raw as Record<string, unknown>
    return {
        name: String(o.name ?? ""), company: String(o.company ?? ""), email: String(o.email ?? ""),
        phone: String(o.phone ?? ""), address: String(o.address ?? ""),
    }
}

function buildEditForm(contract: Contract): EditFormState {
    const cp = extractCounterparty((contract as unknown as Record<string, unknown>).counterparty)
    return {
        title: contract.title ?? "",
        contractType: contract.contractType ?? "",
        counterpartyName: cp.name,
        counterpartyCompany: cp.company,
        counterpartyEmail: cp.email,
        counterpartyPhone: cp.phone,
        counterpartyAddress: cp.address,
        description: contract.description ?? "",
        priority: contract.priority ?? "Medium",
        status: contract.status ?? "Draft",
        effectiveDate: toDateInputValue(contract.effectiveDate),
        expiryDate: toDateInputValue(contract.expiryDate),
        renewalDate: toDateInputValue(contract.renewalDate),
        contractValue:
            contract.contractValue !== undefined && contract.contractValue !== null ? String(contract.contractValue) : "",
        currency: contract.currency ?? "INR",
    }
}

/* -------------------------------------------------------------------------- */
/* Final document download (R2)                                               */
/* -------------------------------------------------------------------------- */

function buildFinalFilename(contractId: string, fileType: FinalFileType): string {
    const ext = fileType === "docx" ? "docx" : "pdf"
    const suffix = fileType === "signedPdf" ? "signed" : fileType === "pdf" ? "final" : "source"
    return `contract-${contractId}-${suffix}.${ext}`
}

async function downloadFromR2(signedUrl: string, filename: string): Promise<void> {
    const response = await fetch(signedUrl, { method: "GET", credentials: "omit", mode: "cors" })
    if (!response.ok) {
        throw new Error(`Failed to fetch file from R2 (${response.status} ${response.statusText})`)
    }
    const blob = await response.blob()
    const blobUrl = URL.createObjectURL(blob)
    try {
        const a = document.createElement("a")
        a.href = blobUrl
        a.download = filename
        a.rel = "noopener noreferrer"
        document.body.appendChild(a)
        a.click()
        a.remove()
    } finally {
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000)
    }
}

function FinalDocumentButton({ contractId, hasDocument }: { contractId: string; hasDocument: boolean }) {
    const [loading, setLoading] = useState(false)

    const download = async () => {
        if (!hasDocument || loading) return
        setLoading(true)
        let lastError: unknown = null

        for (const fileType of FINAL_FILE_CANDIDATES) {
            try {
                const result = await contractService.getFinalFileUrl(contractId, fileType)
                if (!result?.url) continue
                if (!isAbsoluteUrl(result.url)) throw new Error("Backend returned a non-absolute URL for the R2 object.")
                const filename = buildFinalFilename(contractId, fileType)
                await downloadFromR2(result.url, filename)
                setLoading(false)
                premiumToast.success("Download started", { description: filename })
                return
            } catch (err) {
                lastError = err
            }
        }

        setLoading(false)
        premiumToast.error("Download failed", {
            description: lastError instanceof Error ? lastError.message : "No final document is available for this contract.",
        })
    }

    return (
        <button type="button" onClick={download} disabled={!hasDocument || loading}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 px-3 py-2.5 text-sm font-semibold text-zinc-300 transition hover:bg-zinc-900 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            title={hasDocument ? "Download final document" : "No final document available yet"}>
            <Download className="size-4" />
            {loading ? "Preparing…" : "Download"}
        </button>
    )
}

/* -------------------------------------------------------------------------- */
/* Edit modal                                                                 */
/* -------------------------------------------------------------------------- */

function EditField({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <label className="block">
            <span className="mb-1.5 block text-[11px] font-medium text-zinc-400">{label}</span>
            {children}
        </label>
    )
}

function ContractEditModal({ contract, onClose, onSaved }: {
    contract: Contract
    onClose: () => void
    onSaved: (updated: Contract) => void
}) {
    const [form, setForm] = React.useState<EditFormState>(() => buildEditForm(contract))
    const [saving, setSaving] = React.useState(false)
    const [error, setError] = React.useState<string | null>(null)

    const update = <K extends keyof EditFormState>(key: K, value: EditFormState[K]) =>
        setForm((cur) => ({ ...cur, [key]: value }))

    React.useEffect(() => {
        const h = (e: KeyboardEvent) => e.key === "Escape" && !saving && onClose()
        window.addEventListener("keydown", h)
        return () => window.removeEventListener("keydown", h)
    }, [saving, onClose])

    const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()

        if (!form.counterpartyName.trim()) {
            setError("Counterparty name is required.")
            premiumToast.warning("Missing information", { description: "Counterparty name is required." })
            return
        }

        try {
            setSaving(true)
            setError(null)

            const payload = {
                title: form.title.trim() || undefined,
                contractType: form.contractType || undefined,
                description: form.description,
                priority: form.priority || undefined,
                status: form.status || undefined,
                effectiveDate: form.effectiveDate || null,
                expiryDate: form.expiryDate || null,
                renewalDate: form.renewalDate || null,
                contractValue: form.contractValue ? Number(form.contractValue) : undefined,
                currency: form.currency || undefined,
                counterparty: {
                    name: form.counterpartyName.trim(),
                    company: form.counterpartyCompany.trim() || undefined,
                    email: form.counterpartyEmail.trim() || undefined,
                    phone: form.counterpartyPhone.trim() || undefined,
                    address: form.counterpartyAddress.trim() || undefined,
                },
            }

            const updated = await contractService.updateContract(contract._id, payload)
            onSaved(updated)
            onClose()
            premiumToast.success("Contract updated", {
                description: updated?.title ? `Changes saved to "${updated.title}".` : "Your changes have been saved.",
            })
        } catch (err) {
            console.error("Update contract error:", err)
            const message = err instanceof Error ? err.message : "Failed to update contract."
            setError(message)
            premiumToast.error("Update failed", { description: message })
        } finally {
            setSaving(false)
        }
    }

    const input = "h-10 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-sm text-white outline-none focus:border-yellow-400/50"

    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm"
            onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
            <div role="dialog" aria-modal="true" aria-labelledby="edit-title"
                className="my-8 w-full max-w-2xl rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
                <div className="flex items-start justify-between border-b border-zinc-800 px-5 py-5">
                    <div className="min-w-0">
                        <p className="text-xs font-medium text-yellow-400">Edit contract</p>
                        <h2 id="edit-title" className="mt-1.5 truncate text-lg font-semibold text-white">{contract.title}</h2>
                        <p className="mt-1 text-xs text-zinc-500">{contract.contractNumber}</p>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-900 hover:text-white">
                        <X className="size-5" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-5 p-5">
                    <EditField label="Title">
                        <input value={form.title} onChange={(e) => update("title", e.target.value)} className={input} />
                    </EditField>

                    <div className="grid gap-4 sm:grid-cols-2">
                        <EditField label="Contract type">
                            <select value={form.contractType} onChange={(e) => update("contractType", e.target.value as ContractType | "")} className={input}>
                                <option value="">Select type</option>
                                {CONTRACT_TYPE_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
                            </select>
                        </EditField>
                        <EditField label="Priority">
                            <select value={form.priority} onChange={(e) => update("priority", e.target.value as ContractPriority | "")} className={input}>
                                <option value="">Select priority</option>
                                {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                            </select>
                        </EditField>
                        <EditField label="Status">
                            <select value={form.status} onChange={(e) => update("status", e.target.value as ContractStatus | "")} className={input}>
                                <option value="">Select status</option>
                                {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                            </select>
                        </EditField>
                        <EditField label="Contract value">
                            <input type="number" min={0} value={form.contractValue} onChange={(e) => update("contractValue", e.target.value)} className={input} />
                        </EditField>
                        <EditField label="Currency">
                            <input value={form.currency} onChange={(e) => update("currency", e.target.value)} className={input} />
                        </EditField>
                        <EditField label="Effective date">
                            <input type="date" value={form.effectiveDate} onChange={(e) => update("effectiveDate", e.target.value)} className={input} />
                        </EditField>
                        <EditField label="Expiry date">
                            <input type="date" value={form.expiryDate} onChange={(e) => update("expiryDate", e.target.value)} className={input} />
                        </EditField>
                        <EditField label="Renewal date">
                            <input type="date" value={form.renewalDate} onChange={(e) => update("renewalDate", e.target.value)} className={input} />
                        </EditField>
                    </div>

                    <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
                        <p className="text-xs font-semibold text-zinc-400">Counterparty</p>
                        <div className="mt-4 grid gap-4 sm:grid-cols-2">
                            <EditField label="Name *">
                                <input value={form.counterpartyName} onChange={(e) => update("counterpartyName", e.target.value)} required className={input} />
                            </EditField>
                            <EditField label="Company">
                                <input value={form.counterpartyCompany} onChange={(e) => update("counterpartyCompany", e.target.value)} className={input} />
                            </EditField>
                            <EditField label="Email">
                                <input type="email" value={form.counterpartyEmail} onChange={(e) => update("counterpartyEmail", e.target.value)} className={input} />
                            </EditField>
                            <EditField label="Phone">
                                <input value={form.counterpartyPhone} onChange={(e) => update("counterpartyPhone", e.target.value)} className={input} />
                            </EditField>
                            <div className="sm:col-span-2">
                                <EditField label="Address">
                                    <input value={form.counterpartyAddress} onChange={(e) => update("counterpartyAddress", e.target.value)} className={input} />
                                </EditField>
                            </div>
                        </div>
                    </div>

                    <EditField label="Description">
                        <textarea rows={4} value={form.description} onChange={(e) => update("description", e.target.value)}
                            className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm leading-6 text-white outline-none focus:border-yellow-400/50" />
                    </EditField>

                    {error && <div role="alert" className="rounded-xl border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">{error}</div>}

                    <div className="flex justify-end gap-2 pt-2">
                        <button type="button" onClick={onClose} disabled={saving}
                            className="rounded-xl border border-zinc-800 px-4 py-2.5 text-sm font-medium text-zinc-400 hover:bg-zinc-900 hover:text-white disabled:opacity-40">Cancel</button>
                        <button type="submit" disabled={saving}
                            className="inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-4 py-2.5 text-sm font-semibold text-black hover:bg-yellow-300 disabled:cursor-not-allowed disabled:opacity-50">
                            {saving ? (<><Loader2 className="size-4 animate-spin" />Saving…</>) : "Save changes"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}

/* -------------------------------------------------------------------------- */
/* Lifecycle panels                                                           */
/* -------------------------------------------------------------------------- */

/** Health score, the reasons behind it, and the single next step. */
function CommandBar({ contract, advancing, onAdvance, onEdit }: {
    contract: Contract
    advancing: boolean
    onAdvance: () => void
    onEdit: () => void
}) {
    const a = assess(contract)
    const st = HEALTH_STYLE[a.level]
    const next = NEXT_STATUS[contract.status]
    const miles = milestonesOf(contract)

    return (
        <div className="grid gap-4 lg:grid-cols-3">
            <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
                <div className="flex items-center gap-4">
                    <HealthRing assessment={a} />
                    <div>
                        <p className="text-sm font-semibold text-white">Contract health</p>
                        <p className={`mt-0.5 text-sm ${st.text}`}>{st.label}</p>
                    </div>
                </div>
                {a.reasons.length > 0 ? (
                    <ul className="mt-4 space-y-2">
                        {a.reasons.slice(0, 4).map((r) => (
                            <li key={r} className="flex items-start gap-2 text-sm text-zinc-300">
                                <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${st.dot}`} />{r}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="mt-4 text-sm text-zinc-500">{a.level === "closed" ? "This contract is closed." : "Nothing needs your attention."}</p>
                )}
            </section>

            <section className="rounded-2xl border border-yellow-400/20 bg-yellow-400/[0.04] p-5">
                <p className="text-sm font-semibold text-white">Next step</p>
                {next ? (
                    <>
                        <p className="mt-2 text-sm leading-6 text-zinc-300">{NEXT_ACTION_WHY[contract.status]}</p>
                        <button type="button" onClick={onAdvance} disabled={advancing}
                            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-4 py-2.5 text-sm font-semibold text-black hover:bg-yellow-300 disabled:opacity-60">
                            {advancing ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
                            {NEXT_ACTION_LABEL[contract.status]}
                        </button>
                    </>
                ) : stageOf(contract.status) === "active" ? (
                    <>
                        <p className="mt-2 text-sm leading-6 text-zinc-300">
                            {a.renewalWindow || a.overdue
                                ? "This contract is coming up for renewal. Decide whether to renew, renegotiate or let it lapse."
                                : "In force. We'll flag it when the renewal window opens."}
                        </p>
                        <button type="button" onClick={onEdit}
                            className="mt-4 inline-flex items-center gap-2 rounded-xl border border-zinc-700 px-4 py-2.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-900">
                            <Pencil className="size-4" /> Review dates
                        </button>
                    </>
                ) : (
                    <p className="mt-2 text-sm leading-6 text-zinc-400">This contract has reached the end of its lifecycle. Nothing more to do.</p>
                )}
            </section>

            <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
                <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-white">Key dates</p>
                    <CalendarDays className="size-4 text-zinc-500" />
                </div>
                {miles.length === 0 ? (
                    <p className="mt-4 text-sm text-zinc-500">No dates set. Add an effective and expiry date so we can track this contract.</p>
                ) : (
                    <ol className="relative mt-4 space-y-4 border-l border-zinc-800 pl-4">
                        {miles.map((m) => {
                            const tone = m.days < 0 && m.key !== "effective" ? "text-red-300" : m.days >= 0 && m.days <= 30 && m.key !== "effective" ? "text-amber-300" : "text-zinc-100"
                            return (
                                <li key={m.key} className="relative">
                                    <span className={`absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-zinc-950 ${m.days < 0 ? "bg-zinc-600" : "bg-yellow-400"}`} />
                                    <p className="text-xs text-zinc-500">{m.label}</p>
                                    <p className={`text-sm ${tone}`}>{formatContractDate(m.date)} <span className="text-xs opacity-80">{m.days < 0 ? (m.key === "effective" ? "" : dueLabel(m.days)) : dueLabel(m.days)}</span></p>
                                </li>
                            )
                        })}
                    </ol>
                )}
            </section>
        </div>
    )
}

/** Stage-by-stage view with readiness checks for the current stage. */
function LifecycleTab({ contract }: { contract: Contract }) {
    const current = stageIndex(contract.status)
    const stageKey = stageOf(contract.status)
    const checks = readinessFor(contract, stageKey)
    const doneCount = checks.filter((c) => c.done).length

    return (
        <div className="grid gap-4 lg:grid-cols-[1.45fr_1fr]">
            <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
                <h2 className="text-sm font-semibold text-white">Stages</h2>
                <ol className="mt-5 space-y-0">
                    {STAGES.map((s, i) => {
                        const done = i < current
                        const now = i === current
                        return (
                            <li key={s.key} className="relative flex gap-4 pb-6 last:pb-0">
                                {i < STAGES.length - 1 && <span className={`absolute left-[13px] top-7 h-full w-px ${done ? "bg-emerald-500/40" : "bg-zinc-800"}`} />}
                                <span className={`relative z-10 grid size-7 shrink-0 place-items-center rounded-full border text-[11px] font-semibold ${now ? "border-yellow-400 bg-yellow-400 text-black" : done ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300" : "border-zinc-700 bg-zinc-900 text-zinc-500"}`}>
                                    {done ? <Check className="size-3.5" /> : i + 1}
                                </span>
                                <div className="min-w-0 pt-0.5">
                                    <p className={`text-sm font-medium ${now ? "text-white" : done ? "text-zinc-300" : "text-zinc-500"}`}>
                                        {s.label}
                                        {now && <span className="ml-2 rounded-full bg-yellow-400/10 px-2 py-0.5 text-xs font-medium text-yellow-300">{contract.status}</span>}
                                    </p>
                                    <p className="mt-0.5 text-xs text-zinc-500">{s.hint}</p>
                                </div>
                            </li>
                        )
                    })}
                </ol>
            </section>

            <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
                <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Ready for the next stage?</h2>
                    {checks.length > 0 && <span className="text-xs tabular-nums text-zinc-500">{doneCount}/{checks.length}</span>}
                </div>
                {checks.length === 0 ? (
                    <p className="mt-4 text-sm text-zinc-500">Nothing to prepare at this stage.</p>
                ) : (
                    <>
                        <div className="mt-3 h-1 overflow-hidden rounded-full bg-zinc-900">
                            <div className="h-full rounded-full bg-yellow-400 transition-all" style={{ width: `${(doneCount / checks.length) * 100}%` }} />
                        </div>
                        <ul className="mt-4 space-y-3">
                            {checks.map((c) => (
                                <li key={c.label} className="flex items-center gap-3 text-sm">
                                    {c.done
                                        ? <span className="grid size-5 place-items-center rounded-full bg-emerald-500/15 text-emerald-300"><Check className="size-3" /></span>
                                        : <Circle className="size-5 text-zinc-700" />}
                                    <span className={c.done ? "text-zinc-400 line-through decoration-zinc-700" : "text-zinc-100"}>{c.label}</span>
                                </li>
                            ))}
                        </ul>
                        <p className="mt-5 text-xs leading-5 text-zinc-500">These checks come from the details saved on this contract. Use Edit to fill in what&apos;s missing.</p>
                    </>
                )}
            </section>
        </div>
    )
}

function ContractVersionsTab({ contract }: { contract: Contract }) {
    return (
        <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
            <h2 className="text-sm font-semibold text-white">Versions</h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-3">
                <div><dt className="text-xs text-zinc-500">Current version</dt><dd className="mt-1 text-sm font-medium text-zinc-100">{getContractVersionLabel(contract.currentVersion)}</dd></div>
                <div><dt className="text-xs text-zinc-500">Last updated</dt><dd className="mt-1 text-sm font-medium text-zinc-100">{formatContractDate(contract.updatedAt)}</dd></div>
                <div><dt className="text-xs text-zinc-500">Created</dt><dd className="mt-1 text-sm font-medium text-zinc-100">{formatContractDate(contract.createdAt)}</dd></div>
            </dl>
            <p className="mt-5 rounded-xl border border-dashed border-zinc-800 px-4 py-6 text-center text-sm text-zinc-500">
                Full version history and side-by-side comparison will appear here once versions are recorded.
            </p>
        </section>
    )
}

function ContractDocumentsTab({ contract, uploading, error, onUpload, onChanged, onPreview }: {
    onPreview: (docId: string) => void
    contract: Contract
    uploading: boolean
    error: string | null
    onUpload: (file: File) => Promise<void>
    onChanged: () => Promise<void>
}) {
    const inputRef = React.useRef<HTMLInputElement | null>(null)
    const [deletingId, setDeletingId] = React.useState<string | null>(null)
    const [downloadingId, setDownloadingId] = React.useState<string | null>(null)
    const [rowError, setRowError] = React.useState<string | null>(null)

    const documents = Array.isArray(contract.supportingDocuments) ? contract.supportingDocuments : []

    const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        event.target.value = ""
        if (!file) return
        await onUpload(file)
    }

    const handleDelete = async (documentId: string) => {
        if (!documentId || deletingId) return
        if (!window.confirm("Delete this document? This cannot be undone.")) return

        const doc = documents.find((d) => d._id === documentId)
        const displayName = doc ? getDocumentDisplayName(doc) : "Document"

        try {
            setDeletingId(documentId)
            setRowError(null)
            await contractService.deleteSupportingDocument(contract._id, documentId)
            premiumToast.success("Document deleted", { description: displayName })
            await onChanged() // refresh in place instead of reloading the page
        } catch (err) {
            console.error("Failed to delete document:", err)
            const message = err instanceof Error ? err.message : "Failed to delete document."
            setRowError(message)
            premiumToast.error("Delete failed", { description: message })
        } finally {
            setDeletingId(null)
        }
    }

    const handleDownload = async (documentId: string, name: string) => {
        if (!documentId || downloadingId) return
        try {
            setDownloadingId(documentId)
            setRowError(null)
            const result = await contractService.getSupportingDocumentUrl(contract._id, documentId)
            if (!result?.url) throw new Error("Backend did not return a download URL.")
            await downloadFromR2(result.url, name)
            premiumToast.success("Download started", { description: name })
        } catch (err) {
            console.error("Failed to download document:", err)
            const message = err instanceof Error ? err.message : "Failed to download document."
            setRowError(message)
            premiumToast.error("Download failed", { description: message })
        } finally {
            setDownloadingId(null)
        }
    }

    return (
        <div className="flex flex-col gap-4">
            <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-sm font-semibold text-white">Documents</h2>
                        <p className="mt-1 text-xs text-zinc-500">Upload supporting files (PDF, DOC, DOCX, JPG, PNG, WEBP) up to 25 MB.</p>
                    </div>
                    <div>
                        <input ref={inputRef} type="file" className="hidden"
                            accept=".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp"
                            onChange={handleFileChange} disabled={uploading} />
                        <button type="button" onClick={() => !uploading && inputRef.current?.click()} disabled={uploading}
                            className="inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-3 py-2.5 text-sm font-semibold text-black transition hover:bg-yellow-300 disabled:cursor-not-allowed disabled:opacity-50">
                            {uploading ? (<><Loader2 className="size-4 animate-spin" />Uploading…</>) : (<><Upload className="size-4" />Upload document</>)}
                        </button>
                    </div>
                </div>
                {error && <p role="alert" className="mt-3 rounded-xl border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">{error}</p>}
                {rowError && <p role="alert" className="mt-3 rounded-xl border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">{rowError}</p>}
            </section>

            {documents.length === 0 ? (
                <section className="rounded-2xl border border-dashed border-zinc-800 px-5 py-12 text-center">
                    <FileText className="mx-auto size-6 text-zinc-600" />
                    <p className="mt-3 text-sm font-medium text-zinc-300">No supporting documents yet</p>
                    <p className="mt-1 text-sm text-zinc-500">Annexures, signed copies and correspondence you upload will be listed here.</p>
                </section>
            ) : (
                <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
                    <h3 className="text-sm font-semibold text-white">Supporting documents <span className="ml-1 text-xs font-normal text-zinc-500">{documents.length}</span></h3>
                    <ul className="mt-4 flex flex-col divide-y divide-zinc-800">
                        {documents.map((doc) => {
                            const docId = doc._id
                            const displayName = getDocumentDisplayName(doc)
                            const size = getDocumentSize(doc)
                            return (
                                <li key={docId} className="flex items-center justify-between gap-3 py-3">
                                    <div className="flex min-w-0 items-center gap-3">
                                        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-zinc-400"><FileText className="size-4" /></div>
                                        <div className="min-w-0">
                                            <p className="truncate text-sm font-medium text-zinc-100">{displayName}</p>
                                            <p className="mt-0.5 text-xs text-zinc-500">{formatBytes(size)}{doc.mimeType ? ` · ${doc.mimeType}` : ""}</p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {isPreviewableMime(doc.mimeType) && (
                                            <button type="button" onClick={() => onPreview(docId)}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-900 hover:text-white">
                                                <Eye className="size-3.5" />Preview
                                            </button>
                                        )}
                                        <button type="button" onClick={() => void handleDownload(docId, displayName)} disabled={downloadingId === docId}
                                            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-900 hover:text-white disabled:opacity-50">
                                            {downloadingId === docId ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}Download
                                        </button>
                                        <button type="button" onClick={() => void handleDelete(docId)} disabled={deletingId === docId} aria-label={`Delete ${displayName}`}
                                            className="inline-flex items-center justify-center rounded-lg border border-zinc-800 p-1.5 text-zinc-400 transition hover:border-red-900/60 hover:bg-red-950/40 hover:text-red-300 disabled:opacity-50">
                                            {deletingId === docId ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                                        </button>
                                    </div>
                                </li>
                            )
                        })}
                    </ul>
                </section>
            )}
        </div>
    )
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export default function ContractDetailPage({ params }: { params: Promise<{ id: string }> }) {
    const [id, setId] = useState<string | null>(null)
    const [contract, setContract] = useState<Contract | null>(null)
    const [request, setRequest] = useState<ContractRequest | null>(null)
    const [comments, setComments] = useState<DetailComment[]>([])
    const [activities, setActivities] = useState<ReturnType<typeof normalizeActivities>>([])
    const [pageState, setPageState] = useState<PageState>("loading")
    const [error, setError] = useState<string | null>(null)
    const [refreshing, setRefreshing] = useState(false)
    const [commentSubmitting, setCommentSubmitting] = useState(false)
    const [tab, setTab] = useState<TabKey>("overview")
    const [documentUploading, setDocumentUploading] = useState(false)
    const [documentError, setDocumentError] = useState<string | null>(null)
    const [editOpen, setEditOpen] = useState(false)
    const [advancing, setAdvancing] = useState(false)
    const [previewId, setPreviewId] = useState<string | null>(null)

    useEffect(() => {
        let mounted = true
        void params.then((p) => { if (mounted) setId(p.id) })
        return () => { mounted = false }
    }, [params])

    const loadContract = useCallback(async (contractId: string, options?: { silent?: boolean }) => {
        try {
            if (!options?.silent) setPageState("loading")
            setError(null)

            try {
                const actual = await contractService.getContractById(contractId)
                setContract(actual)
                setRequest(null)
                setPageState("contract")

                const [activityResult, commentsResult] = await Promise.allSettled([
                    contractService.getActivities(actual._id),
                    contractService.getComments(actual._id),
                ])

                if (activityResult.status === "fulfilled") setActivities(normalizeActivities(activityResult.value))
                else { console.warn("Failed to load contract activity:", activityResult.reason); setActivities([]) }

                if (commentsResult.status === "fulfilled") setComments(normalizeComments(commentsResult.value))
                else { console.warn("Failed to load contract comments:", commentsResult.reason); setComments([]) }

                return
            } catch (contractError) {
                if (!isNotFoundError(contractError)) throw contractError
            }

            const actualRequest = await contractService.getContractRequestById(contractId)
            setRequest(actualRequest)
            setContract(null)
            setActivities([])
            setComments([])
            setPageState("request")
        } catch (loadError) {
            console.error("Failed to load contract detail:", loadError)
            const message = loadError instanceof Error ? loadError.message : "Failed to load contract."
            setError(message)
            if (!options?.silent) {
                setPageState("error")
                premiumToast.error("Could not load contract", { description: message })
            }
        }
    }, [])

    useEffect(() => {
        if (!id) return
        void loadContract(id)
    }, [id, loadContract])

    const refresh = async () => {
        if (!id || refreshing) return
        try {
            setRefreshing(true)
            await loadContract(id, { silent: true })
            premiumToast.success("Refreshed", { description: "Latest contract data loaded.", duration: 2000 })
        } finally {
            setRefreshing(false)
        }
    }

    const handleAddComment = async (message: string) => {
        if (!contract) return
        try {
            setCommentSubmitting(true)
            const created = await contractService.addComment(contract._id, message)
            setComments((cur) => [...cur, ...normalizeComments([created as unknown as ContractComment])])
            premiumToast.success("Comment posted", { description: "Your comment was added to the thread." })
        } catch (err) {
            premiumToast.error("Comment failed", { description: err instanceof Error ? err.message : "Failed to add comment." })
            throw err
        } finally {
            setCommentSubmitting(false)
        }
    }

    const handleUploadDocument = async (file: File) => {
        if (!contract) return
        try {
            setDocumentUploading(true)
            setDocumentError(null)
            await contractService.uploadSupportingDocument(contract._id, file, "contract")
            await loadContract(contract._id, { silent: true })
            premiumToast.success("Document uploaded", { description: file.name })
        } catch (err) {
            console.error("Failed to upload supporting document:", err)
            const message = err instanceof Error ? err.message : "Failed to upload document."
            setDocumentError(message)
            premiumToast.error("Upload failed", { description: message })
        } finally {
            setDocumentUploading(false)
        }
    }

    const advanceStage = async () => {
        if (!contract || advancing) return
        const next = NEXT_STATUS[contract.status]
        if (!next) return
        if (next === "Executed" && !window.confirm("Confirm that every party has signed this contract?")) return
        try {
            setAdvancing(true)
            const updated = await contractService.updateContract(
                contract._id,
                { status: next } as Parameters<typeof contractService.updateContract>[1],
            )
            setContract({ ...contract, ...(updated ?? {}), status: next } as Contract)
            premiumToast.success(`Moved to ${next}`, { description: contract.title })
            // Pull fresh activity so the move shows up in the timeline.
            void loadContract(contract._id, { silent: true })
        } catch (err) {
            console.error("Failed to advance contract:", err)
            premiumToast.error("Couldn't move contract", { description: err instanceof Error ? err.message : "Please try again." })
        } finally {
            setAdvancing(false)
        }
    }

    /* ----- states ----- */

    if (pageState === "loading" || !id) {
        return (
            <main className="contracts-theme flex min-h-screen items-center justify-center bg-black text-zinc-100">
                <div className="flex items-center gap-3 text-sm text-zinc-400">
                    <span className="size-2 animate-pulse rounded-full bg-yellow-400" />
                    Loading contract…
                </div>
            </main>
        )
    }

    if (pageState === "error") {
        return (
            <main className="contracts-theme flex min-h-screen items-center justify-center bg-black p-6 text-zinc-100">
                <div className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950 p-8 text-center">
                    <h1 className="text-xl font-semibold text-white">Unable to load contract</h1>
                    <p className="mt-2 text-sm leading-6 text-zinc-400">{error ?? "Something went wrong while loading this legal record."}</p>
                    <div className="mt-5 flex justify-center gap-2">
                        <button type="button" onClick={() => id && void loadContract(id)}
                            className="inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-yellow-300">
                            <RefreshCw className="size-4" />Try again
                        </button>
                        <Link href="/dashboard/contracts"
                            className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 px-4 py-2.5 text-sm font-semibold text-zinc-300 transition hover:bg-zinc-900 hover:text-white">Back</Link>
                    </div>
                </div>
            </main>
        )
    }

    if (pageState === "request" && request) {
        return <RequestDetail request={request} onRefresh={refresh} refreshing={refreshing} />
    }

    if (!contract) {
        return (
            <main className="contracts-theme flex min-h-screen items-center justify-center bg-black p-6 text-zinc-100">
                <div className="rounded-2xl border border-zinc-800 bg-zinc-950 p-8 text-center">
                    <h1 className="text-xl font-semibold text-white">Contract not found</h1>
                    <p className="mt-2 text-sm text-zinc-400">This contract may have been archived or removed.</p>
                    <Link href="/dashboard/contracts" className="mt-5 inline-flex rounded-xl bg-yellow-400 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-yellow-300">Back to workspace</Link>
                </div>
            </main>
        )
    }

    /* ----- contract page ----- */

    const locked = isContractLocked(contract)
    const a = assess(contract)

    return (
        <main className="contracts-theme min-h-screen bg-black text-zinc-100">
            <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8">
                <div className="flex items-center justify-between">
                    <Link href="/dashboard/contracts" className="inline-flex items-center gap-2 text-sm font-medium text-zinc-400 transition hover:text-yellow-400">
                        <ArrowLeft className="size-4" />Back to contracts
                    </Link>
                    <button type="button" onClick={refresh} disabled={refreshing} aria-label="Refresh contract"
                        className="rounded-xl border border-zinc-800 bg-zinc-950 p-2 text-zinc-400 transition hover:bg-zinc-900 hover:text-white disabled:opacity-50">
                        <RefreshCw className={`size-5 ${refreshing ? "animate-spin" : ""}`} />
                    </button>
                </div>

                <header className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-7">
                    <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                                <span className="font-mono text-xs tracking-wide text-zinc-500">{contract.contractNumber}</span>
                                <span className="hidden h-4 w-px bg-zinc-800 sm:block" aria-hidden />
                                <div className="flex flex-wrap items-center gap-2">
                                    <StatusPill status={contract.status} />
                                    <PriorityPill priority={contract.priority} />
                                    <HealthBadge assessment={a} />
                                </div>
                            </div>
                            <h1 className="mt-3 text-2xl font-semibold tracking-tight text-white sm:text-3xl">{contract.title}</h1>
                            <p className="mt-2 text-sm text-zinc-400">{contract.contractType} · Last updated {formatContractDate(contract.updatedAt)}</p>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                            {!locked && (
                                <button type="button" onClick={() => setEditOpen(true)}
                                    className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 px-3 py-2.5 text-sm font-semibold text-zinc-300 transition hover:bg-zinc-900 hover:text-white">
                                    <Pencil className="size-4" />Edit
                                </button>
                            )}
                            {hasAnyFinalDocument(contract) && (
                                <button type="button" onClick={() => { setPreviewId(null); setTab("preview") }}
                                    className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 px-3 py-2.5 text-sm font-semibold text-zinc-300 transition hover:bg-zinc-900 hover:text-white">
                                    <Eye className="size-4" />View document
                                </button>
                            )}
                            <FinalDocumentButton contractId={contract._id} hasDocument={hasAnyFinalDocument(contract)} />
                        </div>
                    </div>

                    <div className="mt-7 overflow-x-auto pb-1"><div className="min-w-[560px]"><LifecycleStepper status={contract.status} /></div></div>

                    <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-zinc-800 pt-5 text-xs text-zinc-500">
                        <span className="inline-flex items-center gap-2"><ShieldCheck className="size-4 text-yellow-400" />Access limited to your organization</span>
                        <span>Version <strong className="text-zinc-200">{getContractVersionLabel(contract.currentVersion)}</strong></span>
                        <span>Renewal <strong className="text-zinc-200">{formatContractDate(contract.renewalDate)}</strong></span>
                        <span>Created <strong className="text-zinc-200">{formatContractDate(contract.createdAt)}</strong></span>
                    </div>
                </header>

                <div className="mt-5">
                    <CommandBar contract={contract} advancing={advancing} onAdvance={advanceStage} onEdit={() => setEditOpen(true)} />
                </div>

                <div role="tablist" aria-label="Contract sections" className="mt-6 flex gap-1 overflow-x-auto border-b border-zinc-800">
                    {TAB_LABELS.map(({ key, label }) => {
                        const isActive = tab === key
                        return (
                            <button key={key} type="button" role="tab" aria-selected={isActive} onClick={() => setTab(key)}
                                className={isActive
                                    ? "border-b-2 border-yellow-400 px-4 py-3 text-sm font-semibold text-white"
                                    : "border-b-2 border-transparent px-4 py-3 text-sm font-medium text-zinc-500 transition hover:text-zinc-300"}>
                                {label}
                            </button>
                        )
                    })}
                </div>

                <div className="mt-5 flex flex-col gap-4">
                    {tab === "overview" && (
                        <>
                            <ContractOverview contract={contract} />
                            <div className="grid gap-4 lg:grid-cols-[1.45fr_1fr]">
                                <ContractDocuments contract={contract} />
                                <ContractActivity contract={contract} activities={activities} />
                            </div>
                            <CommentComposer comments={comments} onSubmit={handleAddComment} submitting={commentSubmitting} />
                        </>
                    )}

                    {tab === "preview" && <ContractPreview contract={contract} activeId={previewId} onChange={setPreviewId} />}

                    {tab === "lifecycle" && <LifecycleTab contract={contract} />}

                    {tab === "documents" && (
                        <ContractDocumentsTab contract={contract} uploading={documentUploading} error={documentError}
                            onUpload={handleUploadDocument} onChanged={() => loadContract(contract._id, { silent: true })}
                            onPreview={(docId) => { setPreviewId(`doc-${docId}`); setTab("preview") }} />
                    )}

                    {tab === "versions" && <ContractVersionsTab contract={contract} />}

                    {tab === "activity" && (
                        <div className="flex flex-col gap-4">
                            <ContractActivity contract={contract} activities={activities} />
                        </div>
                    )}
                </div>
            </div>

            {editOpen && !locked && (
                <ContractEditModal contract={contract} onClose={() => setEditOpen(false)} onSaved={setContract} />
            )}
        </main>
    )
}

/* -------------------------------------------------------------------------- */
/* Request detail                                                             */
/* -------------------------------------------------------------------------- */

function RequestDetail({ request, onRefresh, refreshing }: {
    request: ContractRequest
    onRefresh: () => Promise<void>
    refreshing: boolean
}) {
    const nameOf = (v: unknown, fallback: string) =>
        !v ? fallback : typeof v === "string" ? v : ((v as { name?: string; email?: string }).name ?? (v as { email?: string }).email ?? fallback)

    const requestedBy = nameOf(request.requestedBy, "Business user")
    const professional = nameOf(request.assignedProfessional, "Not assigned")

    return (
        <main className="contracts-theme min-h-screen bg-black text-zinc-100">
            <div className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8">
                <div className="flex items-center justify-between">
                    <Link href="/dashboard/contracts" className="inline-flex items-center gap-2 text-sm font-medium text-zinc-400 transition hover:text-yellow-400">
                        <ArrowLeft className="size-4" />Back to contracts
                    </Link>
                    <button type="button" onClick={() => void onRefresh()} disabled={refreshing} aria-label="Refresh request"
                        className="rounded-xl border border-zinc-800 bg-zinc-950 p-2 text-zinc-400 transition hover:bg-zinc-900 hover:text-white disabled:opacity-50">
                        <RefreshCw className={`size-5 ${refreshing ? "animate-spin" : ""}`} />
                    </button>
                </div>

                <header className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-7">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-medium text-zinc-500">{request.requestNumber}</span>
                        <StatusBadge status={request.status} />
                        <PriorityBadge priority={request.priority} />
                    </div>
                    <h1 className="mt-3 text-2xl font-semibold tracking-tight text-white sm:text-3xl">{request.title}</h1>
                    <p className="mt-2 text-sm text-zinc-400">{request.contractType} · Submitted {formatContractDate(request.createdAt)}</p>

                    <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-zinc-800 pt-5 text-xs text-zinc-500">
                        <span className="inline-flex items-center gap-2"><ShieldCheck className="size-4 text-yellow-400" />Request belongs to your organization</span>
                        <span>Expected delivery <strong className="text-zinc-200">{formatContractDate(request.expectedDeliveryDate)}</strong></span>
                    </div>
                </header>

                <div className="mt-5 grid gap-4 lg:grid-cols-[1.45fr_1fr]">
                    <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
                        <h2 className="text-sm font-semibold text-white">Request details</h2>
                        <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-zinc-300">{request.description || "No description provided."}</p>
                        <dl className="mt-6 grid gap-5 sm:grid-cols-2">
                            {[
                                ["Request number", request.requestNumber],
                                ["Contract type", request.contractType],
                                ["Requested by", requestedBy],
                                ["Assigned professional", professional],
                                ["Created", formatContractDate(request.createdAt)],
                                ["Expected delivery", formatContractDate(request.expectedDeliveryDate)],
                            ].map(([k, v]) => (
                                <div key={k}><dt className="text-xs text-zinc-500">{k}</dt><dd className="mt-1 text-sm font-medium text-zinc-100">{v}</dd></div>
                            ))}
                        </dl>
                    </section>

                    <section className="rounded-2xl border border-zinc-800 bg-zinc-950 p-5">
                        <h2 className="text-sm font-semibold text-white">Where this request stands</h2>
                        <div className="mt-5 flex items-center gap-3">
                            <div className="flex size-10 items-center justify-center rounded-xl bg-yellow-400/10 text-yellow-400"><CalendarDays className="size-5" /></div>
                            <div>
                                <p className="text-sm font-semibold text-white">{request.status}</p>
                                <p className="mt-1 text-xs text-zinc-500">Priority: {request.priority}</p>
                            </div>
                        </div>
                        {request.specialInstructions && (
                            <div className="mt-5 rounded-xl border border-zinc-800 bg-zinc-900 p-3">
                                <p className="text-xs font-semibold text-zinc-300">Special instructions</p>
                                <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-zinc-500">{request.specialInstructions}</p>
                            </div>
                        )}
                        <div className="mt-5 rounded-xl border border-zinc-800 bg-zinc-900 p-3 text-xs leading-5 text-zinc-400">
                            Our legal team is working on this request. When it becomes a contract, it will appear in your Contracts workspace and start its lifecycle at Draft.
                        </div>
                    </section>
                </div>
            </div>
        </main>
    )
}