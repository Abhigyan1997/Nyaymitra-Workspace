// app/dashboard/contracts/page.tsx
"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import {
    AlertTriangle, ArrowRight, ArrowUpRight, Building2, CalendarClock, ChevronDown, ChevronUp,
    ClipboardList, FileText, FileUp, LayoutGrid, List, Mail, MapPin, Phone, Plus,
    RefreshCw, Scale, Search, ShieldCheck, Trash2, Upload, User, X,
} from "lucide-react"

import { NewRequestModal, PriorityBadge, StatusBadge } from "@/components/contracts/contracts"
import { HealthBadge, LifecycleStepper } from "@/components/contracts/lifecycle"
import {
    contractService,
    type Contract,
    type ContractRequest,
    type ContractRequestFormData,
    type ContractStatus,
    type ContractType,
} from "@/lib/services/contract.service"
import { formatContractDate, getContractVersionLabel } from "@/lib/contracts"
import {
    HEALTH_STYLE, NEXT_ACTION_LABEL, NEXT_ACTION_WHY, NEXT_STATUS, STAGES, assess, counterpartyOf,
    dueLabel, milestonesOf, moneyCompact, stageMeta, stageOf,
    type Assessment, type StageKey,
} from "@/lib/contract-lifecycle"
import { premiumToast } from "@/lib/premium-toast"

/* -------------------------------------------------------------------------- */
/* Constants + helpers                                                         */
/* -------------------------------------------------------------------------- */

const CONTRACT_TYPES = [
    "NDA", "Employment Agreement", "Vendor Agreement", "Service Agreement",
    "Consulting Agreement", "Partnership Agreement", "Shareholder Agreement",
    "Lease Agreement", "MSA", "SLA", "Privacy Policy", "Terms & Conditions",
    "Website Policy", "Founders Agreement", "Investment Agreement", "Custom Contract", "Other",
]

const STATUSES = STAGES.flatMap((s) => s.statuses as string[])
const PRIORITIES = ["Low", "Medium", "High", "Urgent"]

const ALLOWED_MIME = [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]

const ALL = { status: "All statuses", type: "All types", priority: "All priorities" }

type SmartView = "all" | "attention" | "renewals" | "signature" | "stalled"

const SMART_VIEWS: { key: SmartView; label: string; match: (c: Contract, a: Assessment) => boolean }[] = [
    { key: "all", label: "Everything", match: () => true },
    { key: "attention", label: "Needs attention", match: (_c, a) => a.level === "risk" || a.level === "watch" },
    { key: "renewals", label: "Renewals due", match: (_c, a) => a.renewalWindow || a.overdue },
    { key: "signature", label: "Awaiting signature", match: (_c, a) => a.stage === "signature" },
    { key: "stalled", label: "Stalled", match: (_c, a) => a.reasons.some((r) => r.startsWith("No movement")) },
]

const personName = (v: unknown, fallback = "—") =>
    !v ? fallback : typeof v === "string" ? v : ((v as { name?: string; email?: string }).name ?? (v as { email?: string }).email ?? fallback)

function money(value?: number | null, currency?: string) {
    if (value === undefined || value === null || Number.isNaN(Number(value))) return "—"
    try {
        return new Intl.NumberFormat("en-IN", {
            style: "currency", currency: currency || "INR", maximumFractionDigits: 0,
        }).format(Number(value))
    } catch {
        return `${currency ?? ""} ${value}`
    }
}

function DateCell({ days, value, label }: { days: number | null; value?: string | null; label?: string }) {
    if (!value || days === null) return <span className="text-zinc-600">—</span>
    const tone = days < 0 ? "text-red-300" : days <= 30 ? "text-amber-300" : "text-zinc-200"
    const hint = days < 0 || days <= 30 ? dueLabel(days) : label
    return (
        <div className="leading-tight">
            <div className={`text-sm ${tone}`}>{formatContractDate(value)}</div>
            {hint && <div className={`text-xs ${days <= 30 ? tone : "text-zinc-500"} opacity-90`}>{hint}</div>}
        </div>
    )
}

/* -------------------------------------------------------------------------- */
/* Delete-confirm modal                                                        */
/* -------------------------------------------------------------------------- */

function DeleteContractModal({ contract, busy, onCancel, onConfirm }: {
    contract: Contract | null
    busy: boolean
    onCancel: () => void
    onConfirm: () => void
}) {
    const [typed, setTyped] = useState("")

    useEffect(() => { setTyped("") }, [contract])

    useEffect(() => {
        if (!contract) return
        const h = (e: KeyboardEvent) => e.key === "Escape" && !busy && onCancel()
        window.addEventListener("keydown", h)
        return () => window.removeEventListener("keydown", h)
    }, [contract, busy, onCancel])

    if (!contract) return null

    const confirmPhrase = contract.title || contract.contractNumber || ""
    const canDelete = typed.trim() === confirmPhrase.trim()

    return (
        <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
            onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}
        >
            <div role="dialog" aria-modal="true" aria-labelledby="delete-title"
                className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-red-900/40 bg-zinc-950 shadow-2xl">
                <div className="flex items-start gap-3 border-b border-zinc-800 p-5">
                    <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-2 text-red-400">
                        <Trash2 className="size-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <h2 id="delete-title" className="text-base font-semibold text-white">Delete this contract?</h2>
                        <p className="mt-1 text-sm text-zinc-400">
                            This will permanently remove <span className="font-medium text-white">{confirmPhrase}</span> and its versions, comments and analysis. This cannot be undone.
                        </p>
                    </div>
                    <button type="button" onClick={onCancel} disabled={busy} aria-label="Close"
                        className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-900 hover:text-white disabled:opacity-50"><X className="size-4" /></button>
                </div>
                <div className="space-y-3 p-5">
                    <label className="block text-sm text-zinc-300">
                        Type <span className="font-mono text-xs text-white">{confirmPhrase}</span> to confirm
                        <input
                            value={typed}
                            onChange={(e) => setTyped(e.target.value)}
                            disabled={busy}
                            autoFocus
                            className="mt-1.5 h-10 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100 outline-none focus:border-red-500/60 disabled:opacity-60"
                            placeholder={confirmPhrase}
                        />
                    </label>
                </div>
                <div className="flex items-center justify-end gap-2 border-t border-zinc-800 p-4">
                    <button type="button" onClick={onCancel} disabled={busy}
                        className="rounded-xl px-4 py-2 text-sm font-medium text-zinc-400 hover:bg-zinc-900 hover:text-white disabled:opacity-50">
                        Cancel
                    </button>
                    <button type="button" onClick={onConfirm} disabled={busy || !canDelete}
                        className="inline-flex items-center gap-2 rounded-xl bg-red-500 px-4 py-2 text-sm font-semibold text-white hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-50">
                        {busy ? <RefreshCw className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                        {busy ? "Deleting…" : "Delete contract"}
                    </button>
                </div>
            </div>
        </div>
    )
}

/* -------------------------------------------------------------------------- */
/* Upload modal                                                                */
/* -------------------------------------------------------------------------- */

function UploadContractModal({ open, onClose, onUploaded }: {
    open: boolean; onClose: () => void; onUploaded: (c: Contract) => void
}) {
    const inputRef = useRef<HTMLInputElement | null>(null)
    const [title, setTitle] = useState("")
    const [contractType, setContractType] = useState<ContractType>("NDA")
    const [file, setFile] = useState<File | null>(null)
    const [saving, setSaving] = useState(false)
    const [dragging, setDragging] = useState(false)
    const [error, setError] = useState("")

    const reset = () => {
        setTitle(""); setContractType("NDA"); setFile(null); setError(""); setDragging(false)
        if (inputRef.current) inputRef.current.value = ""
    }
    const close = () => { if (!saving) { reset(); onClose() } }

    const choose = (f: File | null) => {
        if (!f) return
        if (!ALLOWED_MIME.includes(f.type) && !f.type.startsWith("image/")) {
            return setError("Please upload a PDF, DOC, DOCX, or image file.")
        }
        setFile(f); setError("")
        if (!title.trim()) setTitle(f.name.replace(/\.[^.]+$/, ""))
    }

    useEffect(() => {
        if (!open) return
        const h = (e: KeyboardEvent) => e.key === "Escape" && close()
        window.addEventListener("keydown", h)
        return () => window.removeEventListener("keydown", h)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, saving])

    if (!open) return null

    const submit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault()
        if (saving) return
        if (!title.trim()) return setError("Contract title is required.")
        if (!file) return setError("Please choose a file to upload.")
        try {
            setSaving(true); setError("")
            const fd = new FormData()
            fd.append("title", title.trim())
            fd.append("contractType", contractType)
            fd.append("file", file)
            const created = await contractService.uploadContract(fd)
            if (!created?._id) throw new Error("Upload completed but no contract was returned.")
            onUploaded(created)
            premiumToast.success("Contract uploaded", { description: `${created.title || title.trim()} added to your workspace.` })
            reset(); onClose()
        } catch (err) {
            console.error("Contract upload failed:", err)
            const message = err instanceof Error ? err.message : "Unable to upload contract."
            setError(message)
            premiumToast.error("Upload failed", { description: message })
        } finally { setSaving(false) }
    }

    const field = "h-11 rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-yellow-400 disabled:opacity-60"

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onMouseDown={(e) => e.target === e.currentTarget && close()}>
            <div role="dialog" aria-modal="true" aria-labelledby="upload-title"
                className="w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
                <div className="flex items-start justify-between border-b border-zinc-800 p-6">
                    <div>
                        <h2 id="upload-title" className="text-lg font-semibold text-white">Upload a contract</h2>
                        <p className="mt-1 text-sm text-zinc-400">Add an existing agreement for review and record-keeping.</p>
                    </div>
                    <button type="button" onClick={close} disabled={saving} aria-label="Close"
                        className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-900 hover:text-white disabled:opacity-50"><X className="size-5" /></button>
                </div>
                <form onSubmit={submit} className="flex flex-col gap-5 p-6">
                    {error && <div role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 px-3 py-2.5 text-sm text-red-300">{error}</div>}
                    <div role="button" tabIndex={0}
                        onClick={() => !saving && inputRef.current?.click()}
                        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), inputRef.current?.click())}
                        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={(e) => { e.preventDefault(); setDragging(false); if (!saving) choose(e.dataTransfer.files?.[0] ?? null) }}
                        className={`flex cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed px-4 py-8 text-center transition ${dragging ? "border-yellow-400 bg-yellow-400/5" : "border-zinc-700 bg-zinc-900/40 hover:border-yellow-400/50"}`}>
                        {file ? (<>
                            <FileText className="size-8 text-yellow-400" />
                            <p className="max-w-full truncate text-sm font-medium text-white">{file.name}</p>
                            <p className="text-xs text-zinc-500">{(file.size / 1048576).toFixed(2)} MB. Click to replace.</p>
                        </>) : (<>
                            <Upload className="size-8 text-zinc-500" />
                            <p className="text-sm font-medium text-zinc-200">Drop a file here, or click to browse</p>
                            <p className="text-xs text-zinc-500">PDF, DOC, DOCX or image</p>
                        </>)}
                        <input ref={inputRef} type="file" accept=".pdf,.doc,.docx,image/*" className="hidden" disabled={saving}
                            onChange={(e) => choose(e.target.files?.[0] ?? null)} />
                    </div>
                    <label className="flex flex-col gap-1.5 text-sm font-medium text-zinc-300">Contract title
                        <input value={title} disabled={saving} placeholder="e.g. Vendor agreement with Acme"
                            onChange={(e) => { setTitle(e.target.value); setError("") }} className={field} />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm font-medium text-zinc-300">Contract type
                        <select value={contractType} disabled={saving} className={field}
                            onChange={(e) => setContractType(e.target.value as ContractType)}>
                            {CONTRACT_TYPES.map((o) => <option key={o} value={o} className="bg-zinc-950">{o}</option>)}
                        </select>
                    </label>
                    <div className="flex justify-end gap-2 pt-1">
                        <button type="button" onClick={close} disabled={saving} className="rounded-xl px-4 py-2.5 text-sm font-medium text-zinc-400 hover:bg-zinc-900 hover:text-white disabled:opacity-50">Cancel</button>
                        <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-4 py-2.5 text-sm font-semibold text-black hover:bg-yellow-300 disabled:opacity-60">
                            <FileUp className="size-4" />{saving ? "Uploading…" : "Upload contract"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    )
}

/* -------------------------------------------------------------------------- */
/* Quick-view drawer                                                           */
/* -------------------------------------------------------------------------- */

type Selected = { kind: "contract"; item: Contract } | { kind: "request"; item: ContractRequest } | null

function Row({ k, children }: { k: string; children: React.ReactNode }) {
    return (
        <div className="flex items-start justify-between gap-4 px-4 py-3 text-sm">
            <dt className="shrink-0 text-zinc-500">{k}</dt>
            <dd className="text-right text-zinc-100">{children}</dd>
        </div>
    )
}

function ContactLine({ icon: Icon, children }: { icon: typeof Mail; children: React.ReactNode }) {
    return <div className="flex items-start gap-2.5 text-sm text-zinc-300"><Icon className="mt-0.5 size-4 shrink-0 text-zinc-500" /><span className="min-w-0 break-words">{children}</span></div>
}

function DetailDrawer({ selected, onClose, onRequestDelete, onAdvance, advancingId }: {
    selected: Selected
    onClose: () => void
    onRequestDelete: (c: Contract) => void
    onAdvance: (c: Contract) => void
    advancingId: string | null
}) {
    useEffect(() => {
        if (!selected) return
        const h = (e: KeyboardEvent) => e.key === "Escape" && onClose()
        window.addEventListener("keydown", h)
        return () => window.removeEventListener("keydown", h)
    }, [selected, onClose])

    if (!selected) return null

    const box = "divide-y divide-zinc-900 rounded-xl border border-zinc-800 bg-zinc-900/30"

    return (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
            <aside role="dialog" aria-modal="true" className="flex h-full min-w-0 w-full max-w-md flex-col overflow-y-auto overscroll-contain border-l border-zinc-800 bg-zinc-950">
                {selected.kind === "contract" ? (() => {
                    const c = selected.item
                    const cp = counterpartyOf(c)
                    const a = assess(c)
                    const next = NEXT_STATUS[c.status]
                    const miles = milestonesOf(c).filter((m) => m.days >= -30).slice(0, 3)
                    return (<>
                        <div className="border-b border-zinc-800 p-6">
                            <div className="flex items-start justify-between gap-4">
                                <div className="min-w-0">
                                    <p className="text-xs text-zinc-500">{c.contractNumber}</p>
                                    <h2 className="mt-1 text-xl font-semibold text-white">{c.title}</h2>
                                    <p className="mt-1 text-sm text-zinc-400">{c.contractType}</p>
                                </div>
                                <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-900 hover:text-white"><X className="size-5" /></button>
                            </div>
                            <div className="mt-4 flex flex-wrap gap-2"><StatusBadge status={c.status} /><PriorityBadge priority={c.priority} /><HealthBadge assessment={a} /></div>
                            <div className="mt-6"><LifecycleStepper status={c.status} compact /></div>
                        </div>

                        <div className="flex flex-col gap-6 p-6">
                            {next && (
                                <section className="rounded-xl border border-yellow-400/20 bg-yellow-400/5 p-4">
                                    <p className="text-sm font-semibold text-white">Next step</p>
                                    <p className="mt-1 text-sm text-zinc-400">{NEXT_ACTION_WHY[c.status]}</p>
                                    <button onClick={() => onAdvance(c)} disabled={advancingId === c._id}
                                        className="mt-3 inline-flex items-center gap-2 rounded-lg bg-yellow-400 px-3 py-2 text-sm font-semibold text-black hover:bg-yellow-300 disabled:opacity-60">
                                        {advancingId === c._id ? <RefreshCw className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
                                        {NEXT_ACTION_LABEL[c.status]}
                                    </button>
                                </section>
                            )}

                            {a.reasons.length > 0 && (
                                <section>
                                    <h3 className="text-sm font-semibold text-white">Worth a look</h3>
                                    <ul className="mt-3 space-y-2">
                                        {a.reasons.map((r) => (
                                            <li key={r} className="flex items-start gap-2 text-sm text-zinc-300">
                                                <span className={`mt-1.5 size-1.5 shrink-0 rounded-full ${HEALTH_STYLE[a.level].dot}`} />{r}
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            )}

                            {miles.length > 0 && (
                                <section>
                                    <h3 className="text-sm font-semibold text-white">Key dates</h3>
                                    <ul className={`mt-3 ${box}`}>
                                        {miles.map((m) => (
                                            <li key={m.key} className="flex items-center justify-between px-4 py-3 text-sm">
                                                <span className="text-zinc-400">{m.label}</span>
                                                <span className={m.days < 0 ? "text-red-300" : m.days <= 30 ? "text-amber-300" : "text-zinc-100"}>
                                                    {formatContractDate(m.date)} <span className="text-xs opacity-80">{dueLabel(m.days)}</span>
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                </section>
                            )}

                            <section>
                                <h3 className="text-sm font-semibold text-white">Counterparty</h3>
                                <div className="mt-3 space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-900/30 p-4">
                                    {!cp.name && !cp.company && !cp.email && !cp.phone && !cp.address && (
                                        <p className="text-sm text-zinc-500">No counterparty details yet. Add them from the full contract.</p>
                                    )}
                                    {cp.name && <ContactLine icon={User}><span className="font-medium text-white">{cp.name}</span></ContactLine>}
                                    {cp.company && <ContactLine icon={Building2}>{cp.company}</ContactLine>}
                                    {cp.email && <ContactLine icon={Mail}><a href={`mailto:${cp.email}`} className="text-yellow-400 hover:underline">{cp.email}</a></ContactLine>}
                                    {cp.phone && <ContactLine icon={Phone}><a href={`tel:${cp.phone}`} className="hover:text-white">{cp.phone}</a></ContactLine>}
                                    {cp.address && <ContactLine icon={MapPin}>{cp.address}</ContactLine>}
                                </div>
                            </section>

                            <section>
                                <h3 className="text-sm font-semibold text-white">Terms</h3>
                                <dl className={`mt-3 ${box}`}>
                                    <Row k="Contract value">{money(c.contractValue, c.currency)}</Row>
                                    <Row k="Effective date">{formatContractDate(c.effectiveDate)}</Row>
                                    <Row k="Version">{getContractVersionLabel(c.currentVersion)}</Row>
                                    <Row k="Last updated">{formatContractDate(c.updatedAt)}</Row>
                                </dl>
                            </section>

                            {c.description && (
                                <section>
                                    <h3 className="text-sm font-semibold text-white">Description</h3>
                                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-zinc-400">{c.description}</p>
                                </section>
                            )}
                        </div>

                        <div className="mt-auto flex flex-col gap-2 border-t border-zinc-800 p-6">
                            <Link href={`/dashboard/contracts/${c._id}`}
                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-yellow-400 px-4 py-3 text-sm font-semibold text-black hover:bg-yellow-300">
                                Open full contract <ArrowUpRight className="size-4" />
                            </Link>
                            <button
                                type="button"
                                onClick={() => onRequestDelete(c)}
                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-red-500/30 px-4 py-3 text-sm font-semibold text-red-300 hover:bg-red-500/10"
                            >
                                <Trash2 className="size-4" /> Delete contract
                            </button>
                        </div>
                    </>)
                })() : (() => {
                    const r = selected.item
                    return (<>
                        <div className="border-b border-zinc-800 p-6">
                            <div className="flex items-start justify-between gap-4">
                                <div className="min-w-0">
                                    <p className="text-xs text-zinc-500">{r.requestNumber}</p>
                                    <h2 className="mt-1 text-xl font-semibold text-white">{r.title}</h2>
                                    <p className="mt-1 text-sm text-zinc-400">{r.contractType}</p>
                                </div>
                                <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-900 hover:text-white"><X className="size-5" /></button>
                            </div>
                            <div className="mt-4 flex flex-wrap gap-2"><RequestStatusBadge status={String(r.status)} /><RequestPriorityBadge priority={String(r.priority)} /></div>
                        </div>
                        <div className="flex flex-col gap-6 p-6">
                            <dl className={box}>
                                <Row k="Requested by">{personName(r.requestedBy, "Business user")}</Row>
                                <Row k="Assigned professional">{personName(r.assignedProfessional, "Not assigned")}</Row>
                                <Row k="Submitted">{formatContractDate(r.createdAt)}</Row>
                                <Row k="Expected delivery">{formatContractDate(r.expectedDeliveryDate)}</Row>
                            </dl>
                            {r.description && (
                                <section><h3 className="text-sm font-semibold text-white">Description</h3>
                                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-zinc-400">{r.description}</p></section>
                            )}
                            {r.specialInstructions && (
                                <section><h3 className="text-sm font-semibold text-white">Special instructions</h3>
                                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-zinc-400">{r.specialInstructions}</p></section>
                            )}
                        </div>
                        <div className="mt-auto border-t border-zinc-800 p-6">
                            <Link href={`/dashboard/contracts/${r._id}`}
                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-yellow-400 px-4 py-3 text-sm font-semibold text-black hover:bg-yellow-300">
                                Open full request <ArrowUpRight className="size-4" />
                            </Link>
                        </div>
                    </>)
                })()}
            </aside>
        </div>
    )
}

/* -------------------------------------------------------------------------- */
/* Small UI pieces                                                             */
/* -------------------------------------------------------------------------- */

function EmptyState({ icon: Icon, title, body, action }: { icon: typeof FileText; title: string; body: string; action?: React.ReactNode }) {
    return (
        <div className="flex flex-col items-center px-6 py-16 text-center">
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-3"><Icon className="size-6 text-yellow-400" /></div>
            <h3 className="mt-4 text-base font-semibold text-white">{title}</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-400">{body}</p>
            {action && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div>}
        </div>
    )
}

type SortKey = "title" | "status" | "expiryDate" | "createdAt" | "value" | "health"
type Sort = { key: SortKey; dir: 1 | -1 }

function ColHead({ label, k, sort, setSort }: { label: string; k?: SortKey; sort: Sort; setSort: (s: Sort) => void }) {
    if (!k) return <div>{label}</div>
    const active = sort.key === k
    return (
        <button onClick={() => setSort({ key: k, dir: active ? (sort.dir === 1 ? -1 : 1) : 1 })}
            className={`inline-flex items-center gap-1 text-left hover:text-zinc-200 ${active ? "text-zinc-200" : ""}`}>
            {label}{active && (sort.dir === 1 ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />)}
        </button>
    )
}

function Initial({ text }: { text: string }) {
    const t = text.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("")
    return <span className="grid size-7 shrink-0 place-items-center rounded-full bg-zinc-800 text-[11px] font-semibold text-zinc-300">{t || "?"}</span>
}

/** Current status plus a six-step track showing how far along the contract is. */
function StageTrack({ status, stage }: { status: string; stage: StageKey }) {
    const idx = STAGES.findIndex((s) => s.key === stage)
    const closed = stage === "closed"
    const live = stage === "active"
    return (
        <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm text-zinc-100">
                <span className={`size-1.5 shrink-0 rounded-full ${closed ? "bg-zinc-500" : live ? "bg-emerald-400" : "bg-yellow-400"}`} />
                <span className="truncate">{status}</span>
            </div>
            <div className="mt-2 flex gap-1" aria-hidden>
                {STAGES.slice(0, 6).map((s, i) => (
                    <span key={s.key} className={`h-1 flex-1 rounded-full ${closed ? "bg-zinc-700" : i < idx ? "bg-emerald-500/60" : i === idx ? (live ? "bg-emerald-400" : "bg-yellow-400") : "bg-zinc-800"}`} />
                ))}
            </div>
        </div>
    )
}

const PILL = "inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset"

/** Request statuses are free text from the legal team, so match on keywords rather than exact values. */
function RequestStatusBadge({ status }: { status?: string | null }) {
    const raw = String(status ?? "").trim()
    const k = raw.toLowerCase()
    const tone =
        /complete|deliver|done|closed|approved/.test(k) ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/25 [--d:#34d399]"
            : /reject|cancel|declin/.test(k) ? "bg-red-500/10 text-red-300 ring-red-500/25 [--d:#f87171]"
                : /progress|draft|work|assign|review|revision|await/.test(k) ? "bg-amber-500/10 text-amber-300 ring-amber-500/25 [--d:#fbbf24]"
                    : /pend|submit|new|receiv|open|queue/.test(k) ? "bg-sky-500/10 text-sky-300 ring-sky-500/25 [--d:#38bdf8]"
                        : "bg-zinc-800/60 text-zinc-300 ring-zinc-700 [--d:#a1a1aa]"
    return (
        <span className={`${PILL} ${tone}`}>
            <span className="size-1.5 rounded-full" style={{ background: "var(--d)" }} />
            {raw || "Unknown"}
        </span>
    )
}

function RequestPriorityBadge({ priority }: { priority?: string | null }) {
    const raw = String(priority ?? "").trim()
    const k = raw.toLowerCase()
    const level = k === "urgent" ? 4 : k === "high" ? 3 : k === "medium" ? 2 : k === "low" ? 1 : 0
    const tone =
        level === 4 ? "bg-red-500/10 text-red-300 ring-red-500/25"
            : level === 3 ? "bg-orange-500/10 text-orange-300 ring-orange-500/25"
                : level === 2 ? "bg-zinc-800/60 text-zinc-200 ring-zinc-700"
                    : "bg-zinc-900 text-zinc-400 ring-zinc-800"
    const bars = Math.min(level, 3)
    return (
        <span className={`${PILL} ${tone}`}>
            <span className="flex items-end gap-px" aria-hidden>
                {[1, 2, 3].map((i) => (
                    <span key={i} className={`w-[3px] rounded-sm ${i <= bars ? "bg-current" : "bg-current opacity-20"}`} style={{ height: 4 + i * 2 }} />
                ))}
            </span>
            {raw || "—"}
        </span>
    )
}

const LEDGER = "grid-cols-[minmax(260px,2.3fr)_minmax(160px,1.1fr)_minmax(190px,1.3fr)_130px_120px_120px_130px]"
const REQ_LEDGER = "grid-cols-[minmax(280px,2.3fr)_minmax(150px,1fr)_minmax(150px,1fr)_170px_110px_130px_120px]"

/** One continuous overview: headline value, key counts, lifecycle rail, and what's coming up. */
function PortfolioOverview({ stats, pipeline, stage, onStage, upcoming, onOpen, go }: {
    stats: { inrActive: number; active: number; inFlight: number; needsLook: number; atRisk: number; avg: number | null; renewals: number; open: number }
    pipeline: Record<StageKey, { count: number; value: string }>
    stage: StageKey | null
    onStage: (k: StageKey | null) => void
    upcoming: { contract: Contract; label: string; days: number; date: string }[]
    onOpen: (c: Contract) => void
    go: { inProgress: () => void; attention: () => void; renewals: () => void; requests: () => void }
}) {
    const figures = [
        { label: "In progress", n: stats.inFlight, dot: "bg-sky-400", onClick: go.inProgress, note: "" },
        { label: "Needs attention", n: stats.needsLook, dot: stats.atRisk ? "bg-red-400" : "bg-amber-400", onClick: stats.needsLook ? go.attention : undefined, note: stats.atRisk ? `${stats.atRisk} at risk` : "" },
        { label: "Renewals due", n: stats.renewals, dot: "bg-amber-400", onClick: stats.renewals ? go.renewals : undefined, note: "" },
        { label: "With our legal team", n: stats.open, dot: "bg-emerald-400", onClick: go.requests, note: "" },
    ]
    return (
        <section aria-label="Portfolio overview"
            className="min-w-0 overflow-hidden rounded-3xl border border-zinc-800 bg-[radial-gradient(900px_300px_at_0%_0%,rgba(250,204,21,0.07),transparent_60%)] bg-zinc-950">
            <div className="grid min-w-0 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px]">
                <div className="min-w-0 p-4 sm:p-6 xl:p-8">
                    <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
                        <div>
                            <p className="text-sm text-zinc-400">Value under contract</p>
                            <p className="mt-1 text-5xl font-semibold tracking-tight text-white tabular-nums">{moneyCompact(stats.inrActive, "INR")}</p>
                            <p className="mt-2 text-sm text-zinc-500">
                                {stats.active} active {stats.active === 1 ? "contract" : "contracts"}
                                {stats.avg !== null && <> · portfolio health <span className="text-zinc-300">{stats.avg}/100</span></>}
                            </p>
                        </div>
                        <dl className="grid w-full min-w-0 grid-cols-2 gap-4 sm:grid-cols-4">
                            {figures.map((f) => (
                                <div key={f.label} className="min-w-0">
                                    <dt className="flex items-center gap-1.5 text-xs text-zinc-500"><span className={`size-1.5 rounded-full ${f.dot}`} />{f.label}</dt>
                                    <dd className="mt-1">
                                        {f.onClick ? (
                                            <button onClick={f.onClick} className="text-3xl font-semibold tabular-nums text-white decoration-zinc-600 underline-offset-4 hover:underline">{f.n}</button>
                                        ) : <span className="text-3xl font-semibold tabular-nums text-white">{f.n}</span>}
                                        {f.note && <span className="ml-2 text-xs text-red-300">{f.note}</span>}
                                    </dd>
                                </div>
                            ))}
                        </dl>
                    </div>

                    {/* Lifecycle rail */}
                    <div className="mt-10">
                        <div className="flex items-center justify-between">
                            <h2 className="text-sm font-medium text-zinc-300">Where every contract sits</h2>
                            {stage && <button onClick={() => onStage(null)} className="text-xs text-zinc-400 hover:text-white">Show all stages</button>}
                        </div>
                        <div className="mt-5 w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain pb-2">
                            <div className="relative grid min-w-[640px] grid-cols-7">
                                <span className="absolute left-[7%] right-[7%] top-[7px] h-px bg-gradient-to-r from-yellow-400/50 via-zinc-700 to-zinc-800" aria-hidden />
                                {STAGES.map((s) => {
                                    const d = pipeline[s.key]
                                    const on = stage === s.key
                                    const dim = stage && !on
                                    return (
                                        <button key={s.key} onClick={() => onStage(on ? null : s.key)} aria-pressed={on} title={s.hint}
                                            className={`group relative flex flex-col items-center px-1 text-center transition ${dim ? "opacity-40" : ""}`}>
                                            <span className={`relative z-10 size-[15px] rounded-full border-2 transition ${on ? "scale-125 border-yellow-300 bg-yellow-400 shadow-[0_0_0_5px_rgba(250,204,21,0.15)]" : d.count ? "border-zinc-950 bg-yellow-400/80 group-hover:bg-yellow-300" : "border-zinc-950 bg-zinc-700"}`} />
                                            <span className={`mt-3 text-3xl font-semibold tabular-nums ${d.count ? "text-white" : "text-zinc-700"}`}>{d.count}</span>
                                            <span className={`mt-0.5 text-xs ${on ? "text-yellow-300" : "text-zinc-400 group-hover:text-zinc-200"}`}>{s.label}</span>
                                            <span className="mt-0.5 text-[11px] text-zinc-600">{d.count ? d.value : "—"}</span>
                                        </button>
                                    )
                                })}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Coming up */}
                <aside className="min-w-0 border-t border-zinc-800 bg-black/20 p-4 sm:p-8 xl:border-l xl:border-t-0">
                    <div className="flex items-center justify-between">
                        <h2 className="text-sm font-medium text-zinc-300">Coming up</h2>
                        <CalendarClock className="size-4 text-zinc-600" />
                    </div>
                    {upcoming.length === 0 ? (
                        <p className="mt-6 text-sm leading-6 text-zinc-500">No renewals or expiries in the next 90 days.</p>
                    ) : (
                        <ol className="mt-4 divide-y divide-zinc-800/80">
                            {upcoming.map((it) => {
                                const d = new Date(it.date)
                                const tone = it.days < 0 ? "text-red-300" : it.days <= 30 ? "text-amber-300" : "text-zinc-400"
                                return (
                                    <li key={`${it.contract._id}-${it.label}`}>
                                        <button onClick={() => onOpen(it.contract)} className="group flex w-full items-center gap-4 py-3 text-left">
                                            <span className="w-9 shrink-0 text-center leading-none">
                                                <span className="block text-lg font-semibold tabular-nums text-white">{d.getDate()}</span>
                                                <span className="mt-1 block text-[11px] text-zinc-500">{d.toLocaleString("en-IN", { month: "short" })}</span>
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-sm text-zinc-100 group-hover:text-yellow-300">{it.contract.title}</span>
                                                <span className={`block truncate text-xs ${tone}`}>{it.label} · {dueLabel(it.days)}</span>
                                            </span>
                                        </button>
                                    </li>
                                )
                            })}
                        </ol>
                    )}
                </aside>
            </div>
        </section>
    )
}

/** Kanban: one column per lifecycle stage. */
function BoardView({ contracts, assessments, onOpen, onAdvance, advancingId }: {
    contracts: Contract[]
    assessments: Map<string, Assessment>
    onOpen: (c: Contract) => void
    onAdvance: (c: Contract) => void
    advancingId: string | null
}) {
    return (
        <div className="w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
            <div className="flex min-w-max gap-3 p-4">
                {STAGES.map((s) => {
                    const items = contracts.filter((c) => stageOf(c.status) === s.key)
                    return (
                        <div key={s.key} className="flex w-[272px] shrink-0 flex-col rounded-2xl border border-zinc-800 bg-zinc-900/30">
                            <div className="flex items-center justify-between px-3.5 pb-2 pt-3">
                                <div>
                                    <p className="text-sm font-semibold text-white">{s.label}</p>
                                    <p className="text-[11px] text-zinc-500">{s.hint}</p>
                                </div>
                                <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs tabular-nums text-zinc-300">{items.length}</span>
                            </div>
                            <div className="flex flex-col gap-2 p-2.5 pt-1 lg:max-h-[62dvh] lg:overflow-y-auto lg:overscroll-y-contain">
                                {items.length === 0 && <p className="rounded-xl border border-dashed border-zinc-800 px-3 py-6 text-center text-xs text-zinc-600">Nothing in {s.label.toLowerCase()}</p>}
                                {items.map((c) => {
                                    const a = assessments.get(c._id)!
                                    const cp = counterpartyOf(c)
                                    const next = NEXT_STATUS[c.status]
                                    return (
                                        <div key={c._id} className="group rounded-xl border border-zinc-800 bg-zinc-950 p-3 transition hover:border-yellow-400/40">
                                            <button onClick={() => onOpen(c)} className="block w-full text-left">
                                                <div className="flex items-start justify-between gap-2">
                                                    <h3 className="line-clamp-2 text-sm font-medium text-white">{c.title}</h3>
                                                    <span className={`mt-1 size-2 shrink-0 rounded-full ${HEALTH_STYLE[a.level].dot}`} title={HEALTH_STYLE[a.level].label} />
                                                </div>
                                                <p className="mt-1 truncate text-xs text-zinc-500">{cp.company || cp.name || "No counterparty"} · {c.contractType}</p>
                                                <div className="mt-3 flex items-center justify-between text-xs">
                                                    <span className="font-medium text-zinc-200">{moneyCompact(c.contractValue, c.currency || "INR")}</span>
                                                    {a.daysToExpiry !== null && s.key === "active"
                                                        ? <span className={a.daysToExpiry <= 30 ? "text-amber-300" : "text-zinc-500"}>Expires {dueLabel(a.daysToExpiry)}</span>
                                                        : <PriorityBadge priority={c.priority} />}
                                                </div>
                                            </button>
                                            {next && (
                                                <button onClick={() => onAdvance(c)} disabled={advancingId === c._id}
                                                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-800 py-1.5 text-xs font-medium text-zinc-300 hover:border-yellow-400/50 hover:text-yellow-300 disabled:opacity-50">
                                                    {advancingId === c._id ? <RefreshCw className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
                                                    {NEXT_ACTION_LABEL[c.status]}
                                                </button>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

/* -------------------------------------------------------------------------- */
/* Page                                                                        */
/* -------------------------------------------------------------------------- */

/** Primary entry points for self-service and assisted contract workflows. */
function ContractQuickActions({ onUpload, onRequest, creatingRequest }: {
    onUpload: () => void
    onRequest: () => void
    creatingRequest: boolean
}) {
    return (
        <div className="grid w-full min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:w-[510px] xl:shrink-0">
            <button type="button" onClick={onUpload}
                className="group flex min-w-0 flex-col rounded-2xl border border-zinc-800 bg-zinc-950 p-4 text-left transition-colors hover:border-zinc-600 hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400">
                <span className="flex w-full items-center justify-between">
                    <span className="grid size-10 place-items-center rounded-xl border border-zinc-700 bg-zinc-800 text-zinc-200 transition-colors group-hover:text-yellow-400">
                        <FileUp className="size-5" strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    <ArrowUpRight className="size-4 text-zinc-500 transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5 group-hover:text-yellow-400" aria-hidden="true" />
                </span>
                <span className="mt-3 block text-sm font-semibold text-white">Import contract</span>
                <span className="mt-1 block text-xs leading-relaxed text-zinc-400">Upload an existing agreement</span>
                <span className="mt-3 flex w-full items-center gap-2 border-t border-zinc-800 pt-3 text-[11px] text-zinc-400">
                    <FileText className="size-3.5 shrink-0" aria-hidden="true" /> PDF, DOC, DOCX &amp; images
                </span>
            </button>
            <button type="button" onClick={onRequest} disabled={creatingRequest} aria-busy={creatingRequest}
                className="group flex min-w-0 flex-col rounded-2xl border border-yellow-400/25 bg-yellow-400/[0.045] p-4 text-left transition-colors hover:border-yellow-400/60 hover:bg-yellow-400/[0.075] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-400 disabled:cursor-not-allowed disabled:opacity-50">
                <span className="flex w-full items-center justify-between">
                    <span className="grid size-10 place-items-center rounded-xl bg-yellow-400 text-zinc-950">
                        {creatingRequest ? <RefreshCw className="size-5 animate-spin" aria-hidden="true" /> : <Scale className="size-5" strokeWidth={1.7} aria-hidden="true" />}
                    </span>
                    <ArrowUpRight className="size-4 text-yellow-400/70 transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
                <span className="mt-3 block text-sm font-semibold text-white">{creatingRequest ? "Creating request…" : "Request legal support"}</span>
                <span className="mt-1 block text-xs leading-relaxed text-zinc-400">Work with our legal professionals</span>
                <span className="mt-3 flex w-full items-center gap-2 border-t border-yellow-400/15 pt-3 text-[11px] text-yellow-300/80">
                    <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" /> Draft · Review · Renew
                </span>
            </button>
        </div>
    )
}

export default function ContractsPage() {
    const [view, setView] = useState<"contracts" | "requests">("contracts")
    const [layout, setLayout] = useState<"table" | "board">("table")
    const [search, setSearch] = useState("")
    const [status, setStatus] = useState(ALL.status)
    const [type, setType] = useState(ALL.type)
    const [priority, setPriority] = useState(ALL.priority)
    const [stage, setStage] = useState<StageKey | null>(null)
    const [smart, setSmart] = useState<SmartView>("all")
    const [sort, setSort] = useState<Sort>({ key: "createdAt", dir: -1 })

    const [showRequestModal, setShowRequestModal] = useState(false)
    const [showUploadModal, setShowUploadModal] = useState(false)
    const [selected, setSelected] = useState<Selected>(null)

    const [contracts, setContracts] = useState<Contract[]>([])
    const [requests, setRequests] = useState<ContractRequest[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [creatingRequest, setCreatingRequest] = useState(false)

    const [deleteTarget, setDeleteTarget] = useState<Contract | null>(null)
    const [deleting, setDeleting] = useState(false)
    const [advancingId, setAdvancingId] = useState<string | null>(null)

    const loadData = useCallback(async () => {
        try {
            setLoading(true); setError(null)
            const [c, r] = await Promise.all([
                contractService.getContracts({ page: 1, limit: 50 }),
                contractService.getContractRequests({ page: 1, limit: 50 }),
            ])
            setContracts(c?.data ?? [])
            setRequests(r?.requests ?? [])
        } catch (err) {
            console.error("Failed to load contracts:", err)
            const message = err instanceof Error ? err.message : "Failed to load contracts."
            setError(message)
            premiumToast.error("Could not load contracts", { description: message })
        } finally { setLoading(false) }
    }, [])

    useEffect(() => { void loadData() }, [loadData])

    const clearFilters = () => { setSearch(""); setStatus(ALL.status); setType(ALL.type); setPriority(ALL.priority); setStage(null); setSmart("all") }
    const filtersActive = !!search || status !== ALL.status || type !== ALL.type || priority !== ALL.priority || !!stage || smart !== "all"
    const switchView = (v: "contracts" | "requests") => { setView(v); clearFilters(); setSort({ key: "createdAt", dir: -1 }) }

    /* ----- lifecycle analytics ----- */
    const assessments = useMemo(() => new Map(contracts.map((c) => [c._id, assess(c)])), [contracts])

    const pipeline = useMemo(() => {
        const base = Object.fromEntries(STAGES.map((s) => [s.key, { count: 0, total: 0, value: "" }])) as Record<StageKey, { count: number; total: number; value: string }>
        contracts.forEach((c) => {
            const b = base[stageOf(c.status)]
            b.count += 1
            if ((c.currency ?? "INR") === "INR") b.total += Number(c.contractValue) || 0
        })
        STAGES.forEach((s) => { base[s.key].value = base[s.key].total ? moneyCompact(base[s.key].total, "INR") : "No value set" })
        return base
    }, [contracts])

    const stats = useMemo(() => {
        const all = [...assessments.values()]
        const live = all.filter((a) => a.level !== "closed")
        const active = contracts.filter((c) => stageOf(c.status) === "active")
        const inrActive = active.reduce((s, c) => s + ((c.currency ?? "INR") === "INR" ? Number(c.contractValue) || 0 : 0), 0)
        const atRisk = live.filter((a) => a.level === "risk").length
        const needsLook = live.filter((a) => a.level !== "healthy").length
        const renewals = contracts.filter((c) => assessments.get(c._id)?.renewalWindow || assessments.get(c._id)?.overdue)
        const inFlight = contracts.filter((c) => ["draft", "review", "negotiation", "approval", "signature"].includes(stageOf(c.status))).length
        const open = requests.filter((r) => !["Completed", "Rejected", "Cancelled", "Delivered"].includes(String(r.status))).length
        const avg = live.length ? Math.round(live.reduce((s, a) => s + a.score, 0) / live.length) : null
        return { inrActive, atRisk, needsLook, renewals, inFlight, open, avg, active: active.length }
    }, [contracts, requests, assessments])

    const upcoming = useMemo(() => {
        const out: { contract: Contract; label: string; days: number; date: string }[] = []
        contracts.forEach((c) => {
            if (stageOf(c.status) !== "active") return
            milestonesOf(c).forEach((m) => {
                if (m.key === "effective") return
                if (m.days <= 90 && m.days >= -30) out.push({ contract: c, label: m.label, days: m.days, date: m.date })
            })
        })
        return out.sort((a, b) => a.days - b.days).slice(0, 6)
    }, [contracts])

    const requestStatuses = useMemo(() => Array.from(new Set(requests.map((r) => String(r.status)).filter(Boolean))), [requests])
    const statusOptions = [ALL.status, ...(view === "contracts" ? STATUSES : requestStatuses)]

    /* ----- filter + sort ----- */
    const q = search.trim().toLowerCase()

    const filteredContracts = useMemo(() => {
        const smartDef = SMART_VIEWS.find((s) => s.key === smart)!
        const list = contracts.filter((c) => {
            const cp = counterpartyOf(c)
            const a = assessments.get(c._id)!
            const hay = [c.title, c.contractNumber, c.contractType, cp.name, cp.company, cp.email, cp.phone].join(" ").toLowerCase()
            return (!q || hay.includes(q)) &&
                (status === ALL.status || c.status === status) &&
                (type === ALL.type || c.contractType === type) &&
                (priority === ALL.priority || c.priority === priority) &&
                (!stage || stageOf(c.status) === stage) &&
                smartDef.match(c, a)
        })
        const get = (c: Contract): string | number =>
            sort.key === "title" ? String(c.title).toLowerCase()
                : sort.key === "status" ? String(c.status)
                    : sort.key === "value" ? Number(c.contractValue) || 0
                        : sort.key === "health" ? assessments.get(c._id)?.score ?? 0
                            : sort.key === "expiryDate" ? (c.expiryDate ? new Date(c.expiryDate).getTime() : 8.64e15)
                                : new Date(c.createdAt ?? 0).getTime()
        return [...list].sort((a, b) => (get(a) > get(b) ? 1 : get(a) < get(b) ? -1 : 0) * sort.dir)
    }, [contracts, assessments, q, status, type, priority, stage, smart, sort])

    const filteredRequests = useMemo(() => {
        const list = requests.filter((r) => {
            const hay = [r.title, r.requestNumber, r.contractType, r.description, personName(r.requestedBy, ""), personName(r.assignedProfessional, "")].join(" ").toLowerCase()
            return (!q || hay.includes(q)) &&
                (status === ALL.status || r.status === status) &&
                (type === ALL.type || r.contractType === type) &&
                (priority === ALL.priority || r.priority === priority)
        })
        const get = (r: ContractRequest): string | number =>
            sort.key === "title" ? String(r.title).toLowerCase()
                : sort.key === "status" ? String(r.status)
                    : new Date(r.createdAt ?? 0).getTime()
        return [...list].sort((a, b) => (get(a) > get(b) ? 1 : get(a) < get(b) ? -1 : 0) * sort.dir)
    }, [requests, q, status, type, priority, sort])

    /* ----- actions ----- */
    const handleCreateRequest = async (data: ContractRequestFormData) => {
        try {
            setCreatingRequest(true)
            const created = await contractService.createContractRequest(data)
            setRequests((cur) => [created, ...cur])
            premiumToast.success("Legal request created", {
                description: created?.title ? `"${created.title}" is now in your request queue.` : "It is now in your request queue.",
            })
            setShowRequestModal(false); setView("requests"); clearFilters()
        } catch (err) {
            console.error("Failed to create legal request:", err)
            const message = err instanceof Error ? err.message : "Failed to create legal request."
            premiumToast.error("Request failed", { description: message })
            throw err
        } finally { setCreatingRequest(false) }
    }

    const handleUploaded = (created: Contract) => {
        setContracts((cur) => [created, ...cur]); setView("contracts"); clearFilters()
    }

    const requestDelete = (c: Contract) => {
        setDeleteTarget(c)
        setSelected(null)
    }

    const confirmDelete = async () => {
        if (!deleteTarget) return
        const target = deleteTarget
        try {
            setDeleting(true)
            await contractService.deleteContract(target._id)
            setContracts((cur) => cur.filter((c) => c._id !== target._id))
            setDeleteTarget(null)
            premiumToast.success("Contract deleted", {
                description: `${target.title || target.contractNumber} has been removed.`,
            })
        } catch (err) {
            console.error("Failed to delete contract:", err)
            const message = err instanceof Error ? err.message : "Failed to delete contract."
            premiumToast.error("Delete failed", { description: message })
        } finally { setDeleting(false) }
    }

    /** Move a contract to its next lifecycle status. */
    const advance = async (c: Contract) => {
        const next = NEXT_STATUS[c.status]
        if (!next || advancingId) return
        if (next === "Executed" && !window.confirm("Confirm that every party has signed this contract?")) return
        try {
            setAdvancingId(c._id)
            const updated = await contractService.updateContract(
                c._id,
                { status: next as ContractStatus } as Parameters<typeof contractService.updateContract>[1],
            )
            const merged = { ...c, ...(updated ?? {}), status: next } as Contract
            setContracts((cur) => cur.map((x) => (x._id === c._id ? merged : x)))
            setSelected((s) => (s?.kind === "contract" && s.item._id === c._id ? { kind: "contract", item: merged } : s))
            premiumToast.success(`Moved to ${next}`, { description: c.title })
        } catch (err) {
            console.error("Failed to advance contract:", err)
            premiumToast.error("Couldn't move contract", { description: err instanceof Error ? err.message : "Please try again." })
        } finally { setAdvancingId(null) }
    }

    const shown = view === "contracts" ? filteredContracts.length : filteredRequests.length
    const total = view === "contracts" ? contracts.length : requests.length
    const selectCls = "h-10 min-w-0 max-w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-200 outline-none focus:border-yellow-400"
    const thead = "border-b border-zinc-800 bg-zinc-950/80 text-xs text-zinc-500"
    const rowCls = "cursor-pointer outline-none transition hover:bg-zinc-900/60 focus:bg-zinc-900/60"
    const focusFirstAttention = () => { switchView("contracts"); setSmart("attention"); setSort({ key: "health", dir: 1 }) }
    const smartCounts = Object.fromEntries(SMART_VIEWS.map((sv) => [sv.key, sv.key === "all" ? contracts.length : contracts.filter((c) => { const a = assessments.get(c._id); return a ? sv.match(c, a) : false }).length])) as Record<SmartView, number>

    return (
        <main className="contracts-theme w-full min-w-0 min-h-full bg-black text-zinc-100">
            <div className="w-full min-w-0 px-4 py-6 sm:px-6 lg:px-8">

                {/* Header */}
                <header className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
                    <div className="min-w-0 xl:self-start">
                        <div className="flex items-center gap-2 text-sm font-medium text-yellow-400"><ShieldCheck className="size-4" />NyayMitra Legal Operations</div>
                        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">Contract lifecycle</h1>
                        <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-400">Manage, review and track your agreements from first draft to renewal.</p>
                    </div>
                    <ContractQuickActions
                        onUpload={() => setShowUploadModal(true)}
                        onRequest={() => setShowRequestModal(true)}
                        creatingRequest={creatingRequest}
                    />
                </header>

                {error && (
                    <div role="alert" className="mt-5 flex items-center justify-between gap-4 rounded-xl border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-300">
                        <span>{error}</span>
                        <button onClick={() => void loadData()} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-red-900/50 px-3 py-1.5 text-xs font-semibold text-red-200 hover:bg-red-900/30"><RefreshCw className="size-3.5" />Retry</button>
                    </div>
                )}

                {/* Portfolio overview */}
                <div className="mt-6">
                    <PortfolioOverview
                        stats={{ inrActive: stats.inrActive, active: stats.active, inFlight: stats.inFlight, needsLook: stats.needsLook, atRisk: stats.atRisk, avg: stats.avg, renewals: stats.renewals.length, open: stats.open }}
                        pipeline={Object.fromEntries(STAGES.map((s) => [s.key, { count: pipeline[s.key].count, value: pipeline[s.key].value }])) as Record<StageKey, { count: number; value: string }>}
                        stage={stage}
                        onStage={(k) => { if (view !== "contracts") switchView("contracts"); setStage(k); setStatus(ALL.status) }}
                        upcoming={upcoming}
                        onOpen={(c) => setSelected({ kind: "contract", item: c })}
                        go={{
                            inProgress: () => { switchView("contracts"); setLayout("board") },
                            attention: focusFirstAttention,
                            renewals: () => { switchView("contracts"); setSmart("renewals"); setSort({ key: "expiryDate", dir: 1 }) },
                            requests: () => switchView("requests"),
                        }}
                    />
                    {stats.renewals.some((c) => assessments.get(c._id)?.overdue) && (
                        <p role="alert" className="mt-3 flex items-center gap-2 px-1 text-sm text-red-300">
                            <AlertTriangle className="size-4 shrink-0" />
                            Some contracts are past their expiry date but still marked active. Renew them or move them to Closed.
                        </p>
                    )}
                </div>

                {/* Workspace */}
                <section className="mt-6 min-w-0 overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950/50">
                    <div role="tablist" aria-label="Workspace" className="grid border-b border-zinc-800 sm:grid-cols-2">
                        {([
                            ["contracts", FileText, "Contracts", contracts.length, "Agreements in your workspace, from first draft to renewal"],
                            ["requests", ClipboardList, "Legal requests", requests.length, "Work you've asked our legal team to draft, review or renew"],
                        ] as const).map(([k, Icon, label, n, desc]) => (
                            <button key={k} role="tab" aria-selected={view === k} onClick={() => switchView(k)}
                                className={`-mb-px flex items-start gap-4 border-b-2 px-6 py-5 text-left transition ${view === k ? "border-yellow-400 bg-yellow-400/[0.03]" : "border-transparent hover:bg-zinc-900/40"}`}>
                                <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${view === k ? "bg-yellow-400 text-black" : "bg-zinc-900 text-zinc-400"}`}><Icon className="size-5" /></span>
                                <span className="min-w-0">
                                    <span className="flex items-center gap-2">
                                        <span className={`text-base font-semibold ${view === k ? "text-white" : "text-zinc-300"}`}>{label}</span>
                                        <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs tabular-nums text-zinc-300">{n}</span>
                                    </span>
                                    <span className="mt-0.5 block text-sm text-zinc-500">{desc}</span>
                                </span>
                            </button>
                        ))}
                    </div>

                    {view === "requests" && (
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 bg-black/20 px-6 py-3">
                            <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-zinc-400">
                                {["You submit a request", "Our legal team drafts it", "It arrives here as a contract"].map((t, i) => (
                                    <li key={t} className="flex items-center gap-2">
                                        {i > 0 && <ArrowRight className="size-3.5 text-zinc-700" />}
                                        <span className="grid size-5 place-items-center rounded-full bg-zinc-800 text-[11px] text-zinc-300">{i + 1}</span>{t}
                                    </li>
                                ))}
                            </ol>
                            <button onClick={() => setShowRequestModal(true)} className="text-sm font-medium text-yellow-400 hover:text-yellow-300">New request</button>
                        </div>
                    )}

                    <div className="flex min-w-0 flex-col gap-3 border-b border-zinc-800 px-3 py-4 sm:px-6">
                        <div className="flex min-w-0 flex-col gap-2 xl:flex-row xl:flex-wrap xl:items-center">
                            <div className="relative min-w-0 flex-1">
                                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
                                <input value={search} onChange={(e) => setSearch(e.target.value)}
                                    placeholder={view === "contracts" ? "Search by title, number or counterparty" : "Search requests"}
                                    className="h-10 w-full rounded-xl border border-zinc-800 bg-zinc-950 pl-9 pr-3 text-sm outline-none placeholder:text-zinc-500 focus:border-yellow-400" />
                            </div>
                            <div className="grid min-w-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                                <select value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls} aria-label="Status">{statusOptions.map((o) => <option key={o}>{o}</option>)}</select>
                                <select value={type} onChange={(e) => setType(e.target.value)} className={selectCls} aria-label="Type">{[ALL.type, ...CONTRACT_TYPES].map((o) => <option key={o}>{o}</option>)}</select>
                                <select value={priority} onChange={(e) => setPriority(e.target.value)} className={selectCls} aria-label="Priority">{[ALL.priority, ...PRIORITIES].map((o) => <option key={o}>{o}</option>)}</select>
                                {filtersActive && <button onClick={clearFilters} className="h-10 rounded-xl px-3 text-sm text-zinc-400 hover:text-white">Clear</button>}
                            </div>
                            {view === "contracts" && (
                                <div className="hidden rounded-lg border border-zinc-800 p-0.5 sm:flex">
                                    {([["table", "List", List], ["board", "Board", LayoutGrid]] as const).map(([k, label, Icon]) => (
                                        <button key={k} onClick={() => setLayout(k)} aria-label={`${label} view`} aria-pressed={layout === k}
                                            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${layout === k ? "bg-zinc-800 text-white" : "text-zinc-500 hover:text-zinc-300"}`}><Icon className="size-4" />{label}</button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {view === "contracts" && (
                            <div className="flex w-full min-w-0 gap-2 overflow-x-auto overscroll-x-contain" role="group" aria-label="Quick filters">
                                {SMART_VIEWS.filter((sv) => sv.key === "all" || sv.key === smart || smartCounts[sv.key] > 0).map((sv) => {
                                    const on = smart === sv.key
                                    return (
                                        <button key={sv.key} onClick={() => setSmart(sv.key)} aria-pressed={on}
                                            className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition ${on ? "border-yellow-400/60 bg-yellow-400/10 text-yellow-200" : "border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"}`}>
                                            {sv.key === "all" ? "All contracts" : sv.label}<span className="tabular-nums opacity-70">{smartCounts[sv.key]}</span>
                                        </button>
                                    )
                                })}
                            </div>
                        )}
                    </div>

                    {loading ? (
                        <div className="space-y-3 p-6" aria-busy="true" aria-label="Loading">
                            {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-zinc-900" />)}
                        </div>
                    ) : shown === 0 ? (
                        view === "contracts" ? (
                            <EmptyState icon={FileText} title={filtersActive ? "No contracts match your filters" : "No contracts yet"}
                                body={filtersActive ? "Try a different search or clear the filters." : "Upload an agreement you already have, or request a new one from our legal team."}
                                action={filtersActive ? <button onClick={clearFilters} className="rounded-xl border border-zinc-800 px-4 py-2 text-sm hover:bg-zinc-900">Clear filters</button> : (<>
                                    <button onClick={() => setShowUploadModal(true)} className="inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-4 py-2 text-sm font-semibold text-black hover:bg-yellow-300"><Upload className="size-4" />Upload existing contract</button>
                                    <button onClick={() => setShowRequestModal(true)} className="rounded-xl border border-zinc-800 px-4 py-2 text-sm hover:bg-zinc-900">Request from legal team</button></>)} />
                        ) : (
                            <EmptyState icon={ClipboardList} title={filtersActive ? "No requests match your filters" : "No legal requests yet"}
                                body={filtersActive ? "Try a different search or clear the filters." : "Need a contract drafted, reviewed or renewed? Send a request and our legal team will take it from there."}
                                action={filtersActive ? <button onClick={clearFilters} className="rounded-xl border border-zinc-800 px-4 py-2 text-sm hover:bg-zinc-900">Clear filters</button>
                                    : <button onClick={() => setShowRequestModal(true)} className="inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-4 py-2 text-sm font-semibold text-black hover:bg-yellow-300"><Plus className="size-4" />Request from legal team</button>} />
                        )
                    ) : view === "contracts" && layout === "board" ? (
                        <BoardView contracts={filteredContracts} assessments={assessments}
                            onOpen={(c) => setSelected({ kind: "contract", item: c })} onAdvance={advance} advancingId={advancingId} />
                    ) : view === "contracts" ? (
                        <div className="w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
                            <div className="min-w-[1260px]" role="table">
                                <div role="row" className={`grid ${LEDGER} gap-4 border-b border-zinc-800 px-6 py-3 text-xs text-zinc-500`}>
                                    <ColHead label="Contract" k="title" sort={sort} setSort={setSort} />
                                    <ColHead label="Counterparty" sort={sort} setSort={setSort} />
                                    <ColHead label="Where it stands" k="status" sort={sort} setSort={setSort} />
                                    <ColHead label="Health" k="health" sort={sort} setSort={setSort} />
                                    <ColHead label="Value" k="value" sort={sort} setSort={setSort} />
                                    <ColHead label="Expires" k="expiryDate" sort={sort} setSort={setSort} />
                                    <div className="text-right"><span className="sr-only">Actions</span></div>
                                </div>
                                <div className="divide-y divide-zinc-900">
                                    {filteredContracts.map((c) => {
                                        const cp = counterpartyOf(c)
                                        const a = assessments.get(c._id)!
                                        const st = HEALTH_STYLE[a.level]
                                        const next = NEXT_STATUS[c.status]
                                        const who = cp.company || cp.name
                                        const urgent = c.priority === "High" || c.priority === "Urgent"
                                        return (
                                            <div key={c._id} role="row" tabIndex={0} className={`${rowCls} group grid ${LEDGER} items-center gap-4 px-6 py-4`}
                                                onClick={() => setSelected({ kind: "contract", item: c })}
                                                onKeyDown={(e) => e.key === "Enter" && setSelected({ kind: "contract", item: c })}>
                                                <div className="flex min-w-0 items-center gap-3">
                                                    <span className={`grid size-10 shrink-0 place-items-center rounded-xl border ${a.stage === "active" ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-300" : a.stage === "closed" ? "border-zinc-800 bg-zinc-900 text-zinc-500" : "border-yellow-400/20 bg-yellow-400/10 text-yellow-300"}`}>
                                                        <FileText className="size-5" />
                                                    </span>
                                                    <div className="min-w-0">
                                                        <Link href={`/dashboard/contracts/${c._id}`} onClick={(e) => e.stopPropagation()}
                                                            className="block truncate font-medium text-white hover:text-yellow-400">{c.title}</Link>
                                                        <p className="mt-0.5 truncate text-xs text-zinc-500">{c.contractType} · {c.contractNumber} · {getContractVersionLabel(c.currentVersion)}</p>
                                                    </div>
                                                </div>

                                                <div className="flex min-w-0 items-center gap-2.5">
                                                    {who ? (<>
                                                        <Initial text={who} />
                                                        <div className="min-w-0">
                                                            <p className="truncate text-sm text-zinc-100">{who}</p>
                                                            <p className="truncate text-xs text-zinc-500">{cp.company && cp.name ? cp.name : cp.email || "No email"}</p>
                                                        </div>
                                                    </>) : <span className="text-sm text-zinc-600">Not added yet</span>}
                                                </div>

                                                <StageTrack status={c.status} stage={a.stage} />

                                                <div className="min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-sm font-semibold tabular-nums text-white">{a.level === "closed" ? "—" : a.score}</span>
                                                        <span className="h-1 w-10 overflow-hidden rounded-full bg-zinc-800">
                                                            <span className="block h-full rounded-full" style={{ width: `${a.level === "closed" ? 0 : a.score}%`, background: st.ring }} />
                                                        </span>
                                                    </div>
                                                    <p className={`mt-1 truncate text-xs ${st.text}`} title={a.reasons.join(". ")}>{a.reasons[0] ?? st.label}</p>
                                                </div>

                                                <div>
                                                    <p className="text-sm tabular-nums text-zinc-100">{c.contractValue ? money(c.contractValue, c.currency) : <span className="text-zinc-600">—</span>}</p>
                                                    {urgent && <p className="mt-0.5 text-xs text-red-300">{c.priority} priority</p>}
                                                </div>

                                                <DateCell days={a.daysToExpiry} value={c.expiryDate} label={c.renewalDate ? `Renews ${formatContractDate(c.renewalDate)}` : undefined} />

                                                <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                                                    {next && (
                                                        <button type="button" onClick={() => advance(c)} disabled={advancingId === c._id} title={NEXT_ACTION_LABEL[c.status]}
                                                            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-yellow-400/50 hover:text-yellow-300 disabled:opacity-50">
                                                            {advancingId === c._id ? <RefreshCw className="size-3.5 animate-spin" /> : <ArrowRight className="size-3.5" />}
                                                            {stageMeta(stageOf(next)).label}
                                                        </button>
                                                    )}
                                                    <button type="button" onClick={() => requestDelete(c)} aria-label={`Delete ${c.title}`} title="Delete contract"
                                                        className="inline-flex rounded-lg border border-transparent p-1.5 text-zinc-600 opacity-0 transition hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 focus:opacity-100 group-hover:opacity-100">
                                                        <Trash2 className="size-4" />
                                                    </button>
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
                            <div className="min-w-[1230px]" role="table">
                                <div role="row" className={`grid ${REQ_LEDGER} gap-4 border-b border-zinc-800 px-6 py-3 text-xs text-zinc-500`}>
                                    <ColHead label="Request" k="title" sort={sort} setSort={setSort} />
                                    <ColHead label="Requested by" sort={sort} setSort={setSort} />
                                    <ColHead label="Handled by" sort={sort} setSort={setSort} />
                                    <ColHead label="Status" k="status" sort={sort} setSort={setSort} />
                                    <ColHead label="Priority" sort={sort} setSort={setSort} />
                                    <ColHead label="Expected by" sort={sort} setSort={setSort} />
                                    <ColHead label="Sent" k="createdAt" sort={sort} setSort={setSort} />
                                </div>
                                <div className="divide-y divide-zinc-900">
                                    {filteredRequests.map((r) => (
                                        <div key={r._id ?? r.requestNumber} role="row" tabIndex={0} className={`${rowCls} grid ${REQ_LEDGER} items-center gap-4 px-6 py-4`}
                                            onClick={() => setSelected({ kind: "request", item: r })}
                                            onKeyDown={(e) => e.key === "Enter" && setSelected({ kind: "request", item: r })}>
                                            <div className="flex min-w-0 items-center gap-3">
                                                <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-sky-400/20 bg-sky-400/10 text-sky-300"><ClipboardList className="size-5" /></span>
                                                <div className="min-w-0">
                                                    <Link href={`/dashboard/contracts/${r._id}`} onClick={(e) => e.stopPropagation()}
                                                        className="block truncate font-medium text-white hover:text-yellow-400">{r.title}</Link>
                                                    <p className="mt-0.5 truncate text-xs text-zinc-500">{r.contractType} · {r.requestNumber}</p>
                                                </div>
                                            </div>
                                            <div className="truncate text-sm text-zinc-300">{personName(r.requestedBy)}</div>
                                            <div className="truncate text-sm text-zinc-300">{personName(r.assignedProfessional, "Not assigned yet")}</div>
                                            <div><RequestStatusBadge status={String(r.status)} /></div>
                                            <div><RequestPriorityBadge priority={String(r.priority)} /></div>
                                            <div className="text-sm text-zinc-300">{formatContractDate(r.expectedDeliveryDate)}</div>
                                            <div className="text-sm text-zinc-400">{formatContractDate(r.createdAt)}</div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}

                    {!loading && shown > 0 && (
                        <div className="border-t border-zinc-800 px-6 py-3 text-xs text-zinc-500">
                            Showing {shown} of {total} {view === "contracts" ? "contracts" : "requests"}
                        </div>
                    )}
                </section>

                <footer className="mt-8 flex items-center justify-between border-t border-zinc-800 pt-5 text-xs text-zinc-500">
                    <span>© 2026 NyayMitra</span><span>Confidential workspace</span>
                </footer>
            </div>

            <NewRequestModal open={showRequestModal} onClose={() => { if (!creatingRequest) setShowRequestModal(false) }} onCreated={handleCreateRequest} />
            <UploadContractModal open={showUploadModal} onClose={() => setShowUploadModal(false)} onUploaded={handleUploaded} />
            <DetailDrawer selected={selected} onClose={() => setSelected(null)} onRequestDelete={requestDelete} onAdvance={advance} advancingId={advancingId} />
            <DeleteContractModal contract={deleteTarget} busy={deleting} onCancel={() => !deleting && setDeleteTarget(null)} onConfirm={confirmDelete} />
        </main>
    )
}