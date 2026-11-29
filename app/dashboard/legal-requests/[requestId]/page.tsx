'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'framer-motion'
import {
    AlertCircle,
    ArrowLeft,
    Check,
    Download,
    ExternalLink,
    FileText,
    Loader2,
    MessageSquare,
    RefreshCw,
    Send,
    Upload,
    X,
} from 'lucide-react'
import { premiumToast } from '@/lib/premium-toast'

/* =========================================================
   CONFIG
========================================================= */

const API_BASE_URL = (
    process.env.NEXT_PUBLIC_API_URL ||
    'https://nyaymitra-backend-production.up.railway.app/api/v1'
).replace(/\/$/, '')

const MAX_UPLOAD_MB = 25

/* =========================================================
   TYPES
========================================================= */

interface LegalRequest {
    _id: string
    requestNumber?: string
    title: string
    category: string
    customCategory?: string
    description: string
    additionalInformation?: string
    priority: string
    deadline?: string | null
    preferredProfessionalType?: string
    status: string
    createdAt?: string
    updatedAt?: string
    assignedTo?: {
        _id?: string
        fullName?: string
        email?: string
    } | null
    business?: {
        _id?: string
        companyName?: string
        legalName?: string
    } | null
}

interface Attachment {
    _id: string
    originalName: string
    fileName: string
    storageKey: string
    mimeType: string
    fileSize: number
    uploadedBy?: string
    uploadedAt?: string
    downloadUrl?: string | null
}

interface Comment {
    _id: string
    message: string
    authorRole?: string
    isInternal?: boolean
    isEdited?: boolean
    createdAt?: string
    author?: {
        _id?: string
        fullName?: string
        email?: string
        role?: string
        profilePhoto?: string
        avatar?: string
    } | null
}

/* =========================================================
   META + HELPERS
========================================================= */

const STATUS_META: Record<string, { label: string; dot: string }> = {
    submitted: { label: 'Submitted', dot: 'bg-blue-500' },
    'under-review': { label: 'Under review', dot: 'bg-amber-500' },
    assigned: { label: 'Assigned', dot: 'bg-violet-500' },
    'in-progress': { label: 'In progress', dot: 'bg-sky-500' },
    'waiting-for-client': { label: 'Waiting on you', dot: 'bg-orange-500' },
    completed: { label: 'Completed', dot: 'bg-emerald-500' },
    cancelled: { label: 'Cancelled', dot: 'bg-slate-400' },
}

const PRIORITY_META: Record<string, { label: string; bars: number; color: string }> = {
    urgent: { label: 'Urgent', bars: 4, color: 'bg-red-500' },
    high: { label: 'High', bars: 3, color: 'bg-orange-500' },
    medium: { label: 'Medium', bars: 2, color: 'bg-amber-500' },
    low: { label: 'Low', bars: 1, color: 'bg-emerald-500' },
}

const CATEGORY_LABELS: Record<string, string> = {
    contract: 'Contract / Agreement',
    compliance: 'Compliance',
    corporate: 'Corporate Matter',
    employment: 'Employment / HR',
    ip: 'IP / Trademark',
    dispute: 'Dispute',
    'legal-notice': 'Legal Notice',
    documentation: 'Documentation',
    regulatory: 'Regulatory',
    tax: 'Tax / GST',
    registration: 'Registration / License',
    governance: 'Governance',
    privacy: 'Privacy / Data',
    'due-diligence': 'Due Diligence',
    general: 'General Legal Matter',
    other: 'Other',
}

const PROFESSIONAL_LABELS: Record<string, string> = {
    lawyer: 'Lawyer',
    CA: 'Chartered Accountant',
    CS: 'Company Secretary',
    consultant: 'Consultant',
    'not-sure': 'No preference',
}

function getToken() {
    if (typeof window === 'undefined') return ''
    return (
        localStorage.getItem('token') ||
        localStorage.getItem('authToken') ||
        localStorage.getItem('accessToken') ||
        ''
    )
}

function authHeaders(): Record<string, string> {
    const token = getToken()
    return {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }
}

function formatDate(value?: string | null) {
    if (!value) return '—'
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

function formatDateTime(value?: string | null) {
    if (!value) return ''
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return ''
    return d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
    })
}

function formatFileSize(bytes: number) {
    if (!bytes) return '—'
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function daysUntil(value: string) {
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) return 0
    const t = new Date()
    t.setHours(0, 0, 0, 0)
    d.setHours(0, 0, 0, 0)
    return Math.round((d.getTime() - t.getTime()) / 86400000)
}

function deadlineInfo(r: LegalRequest) {
    if (!r.deadline) return null
    if (r.status === 'completed' || r.status === 'cancelled') return null
    const n = daysUntil(r.deadline)
    if (n < 0) return { text: `${Math.abs(n)} days overdue`, tone: 'text-red-600 dark:text-red-400' }
    if (n === 0) return { text: 'Due today', tone: 'text-red-600 dark:text-red-400' }
    if (n === 1) return { text: 'Due tomorrow', tone: 'text-amber-600 dark:text-amber-400' }
    if (n <= 7) return { text: `In ${n} days`, tone: 'text-amber-600 dark:text-amber-400' }
    return { text: `In ${n} days`, tone: 'text-muted-foreground' }
}

function initials(name?: string) {
    if (!name) return '?'
    return name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase())
        .join('')
}

function titleCase(s?: string) {
    if (!s) return ''
    return s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ')
}

/* =========================================================
   ATOMS
========================================================= */

function StatusBadge({ status }: { status: string }) {
    const m = STATUS_META[status] || { label: titleCase(status), dot: 'bg-slate-400' }
    return (
        <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md border border-border bg-background text-xs font-medium text-foreground whitespace-nowrap">
            <span className={`w-1.5 h-1.5 rounded-full ${m.dot}`} />
            {m.label}
        </span>
    )
}

function PriorityMark({ priority }: { priority: string }) {
    const m = PRIORITY_META[priority] || PRIORITY_META.medium
    return (
        <span className="inline-flex items-center gap-2 text-sm text-foreground whitespace-nowrap">
            <span className="flex items-end gap-[2px] h-3" aria-hidden>
                {[1, 2, 3, 4].map((n) => (
                    <span
                        key={n}
                        className={`w-[3px] rounded-sm ${n <= m.bars ? m.color : 'bg-border'}`}
                        style={{ height: `${n * 3}px` }}
                    />
                ))}
            </span>
            {m.label}
        </span>
    )
}

const fadeUp: Variants = {
    hidden: { opacity: 0, y: 14 },
    show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] } },
}

const stagger: Variants = {
    hidden: {},
    show: { transition: { staggerChildren: 0.08, delayChildren: 0.05 } },
}

function Panel({
    title,
    description,
    icon: Icon,
    action,
    children,
}: {
    title: string
    description?: string
    icon?: React.ComponentType<{ className?: string }>
    action?: React.ReactNode
    children: React.ReactNode
}) {
    return (
        <motion.section
            variants={fadeUp}
            className="rounded-xl border border-border bg-card shadow-sm overflow-hidden"
        >
            <div className="flex items-start justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border bg-gradient-to-b from-muted/40 to-transparent">
                <div className="flex items-start gap-3 min-w-0">
                    {Icon && (
                        <span className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4" />
                        </span>
                    )}
                    <div className="min-w-0">
                        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
                        {description && <p className="text-xs text-muted-foreground mt-0.5">{description}</p>}
                    </div>
                </div>
                {action}
            </div>
            <div className="p-4 sm:p-5">{children}</div>
        </motion.section>
    )
}

/* ---------- STATUS TRACKER ---------- */

const TRACK_STEPS = [
    { key: 'submitted', label: 'Submitted' },
    { key: 'under-review', label: 'Under review' },
    { key: 'assigned', label: 'Assigned' },
    { key: 'in-progress', label: 'In progress' },
    { key: 'completed', label: 'Completed' },
]

function StatusTracker({ status }: { status: string }) {
    const reduce = useReducedMotion()

    if (status === 'cancelled') {
        return (
            <div className="rounded-xl border border-border bg-card px-4 py-3.5 text-sm text-muted-foreground flex items-center gap-2.5">
                <X className="w-4 h-4" />
                This request was cancelled.
            </div>
        )
    }

    const waiting = status === 'waiting-for-client'
    const idx = waiting ? 3 : Math.max(0, TRACK_STEPS.findIndex((s) => s.key === status))
    const pct = (idx / (TRACK_STEPS.length - 1)) * 100

    return (
        <motion.div
            variants={fadeUp}
            className="rounded-xl border border-border bg-card px-4 sm:px-6 py-5 shadow-sm"
            aria-label={`Progress: ${TRACK_STEPS[idx].label}`}
        >
            <div className="relative pb-7">
                {/* rail */}
                <div className="absolute left-[13px] right-[13px] top-[13px] h-0.5 bg-border rounded-full" />
                <motion.div
                    className="absolute left-[13px] right-[13px] top-[13px] h-0.5 rounded-full bg-primary origin-left"
                    initial={{ scaleX: reduce ? pct / 100 : 0 }}
                    animate={{ scaleX: pct / 100 }}
                    transition={{ duration: reduce ? 0 : 1.1, ease: [0.22, 1, 0.36, 1], delay: 0.3 }}
                />

                <ol className="relative h-[26px]">
                    {TRACK_STEPS.map((step, i) => {
                        const p = (i / (TRACK_STEPS.length - 1)) * 100
                        const done = i < idx || status === 'completed'
                        const current = i === idx && status !== 'completed'
                        const last = i === TRACK_STEPS.length - 1
                        return (
                            <li
                                key={step.key}
                                className={`absolute top-0 w-[26px] flex flex-col gap-2 ${i === 0 ? 'items-start' : last ? 'items-end' : 'items-center'
                                    }`}
                                style={{ left: `calc(${p}% - ${p * 0.26}px)` }}
                            >
                                <div className="relative">
                                    {current && !reduce && (
                                        <motion.span
                                            className={`absolute inset-0 rounded-full ${waiting ? 'bg-amber-500' : 'bg-primary'}`}
                                            animate={{ scale: [1, 1.9], opacity: [0.35, 0] }}
                                            transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                                        />
                                    )}
                                    <motion.span
                                        initial={reduce ? false : { scale: 0.6, opacity: 0 }}
                                        animate={{ scale: 1, opacity: 1 }}
                                        transition={{ delay: reduce ? 0 : 0.2 + i * 0.12, type: 'spring', stiffness: 380, damping: 22 }}
                                        className={`relative w-[26px] h-[26px] rounded-full border-2 flex items-center justify-center text-[11px] font-semibold ${done
                                            ? 'bg-primary border-primary text-primary-foreground'
                                            : current
                                                ? waiting
                                                    ? 'bg-background border-amber-500 text-amber-600 dark:text-amber-400'
                                                    : 'bg-background border-primary text-primary'
                                                : 'bg-background border-border text-muted-foreground'
                                            }`}
                                    >
                                        {done ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : i + 1}
                                    </motion.span>
                                </div>
                                <span
                                    className={`text-[11px] sm:text-xs whitespace-nowrap ${current ? 'font-semibold text-foreground' : done ? 'text-foreground' : 'text-muted-foreground'
                                        }`}
                                >
                                    {current && waiting ? 'Waiting on you' : step.label}
                                </span>
                            </li>
                        )
                    })}
                </ol>
            </div>
        </motion.div>
    )
}

const btnGhost =
    'inline-flex items-center justify-center gap-2 h-9 px-3 rounded-md border border-border bg-background text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50'

/* =========================================================
   PAGE
========================================================= */

export default function LegalRequestDetailPage() {
    const router = useRouter()
    const params = useParams()
    const requestId = String(params.requestId || '')

    const [request, setRequest] = useState<LegalRequest | null>(null)
    const [attachments, setAttachments] = useState<Attachment[]>([])
    const [comments, setComments] = useState<Comment[]>([])

    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [commentsLoading, setCommentsLoading] = useState(true)
    const [commentsError, setCommentsError] = useState('')

    const [commentText, setCommentText] = useState('')
    const [commentPosting, setCommentPosting] = useState(false)

    const fileInputRef = useRef<HTMLInputElement | null>(null)
    const [uploading, setUploading] = useState(false)
    const [uploadName, setUploadName] = useState('')
    const [uploadError, setUploadError] = useState('')
    const [uploadProgress, setUploadProgress] = useState<number | null>(null)
    const [dragOver, setDragOver] = useState(false)

    /* ---------- FETCHERS ---------- */
    const fetchAttachments = useCallback(async () => {
        try {
            const response = await fetch(`${API_BASE_URL}/legal-requests/${requestId}/attachments`, {
                method: 'GET',
                headers: authHeaders(),
                cache: 'no-store',
            })
            const result = await response.json()
            if (!response.ok) throw new Error(result?.message || 'Failed to fetch attachments.')
            setAttachments(Array.isArray(result?.data) ? result.data : [])
        } catch (err) {
            console.error('Fetch attachments error:', err)
            setAttachments([])
            premiumToast.error('Could not load attachments', {
                description: err instanceof Error ? err.message : 'Failed to fetch attachments.',
            })
        }
    }, [requestId])

    const fetchComments = useCallback(async () => {
        try {
            setCommentsLoading(true)
            setCommentsError('')
            const response = await fetch(`${API_BASE_URL}/legal-requests/${requestId}/comments`, {
                method: 'GET',
                headers: authHeaders(),
                cache: 'no-store',
            })
            const result = await response.json()
            if (!response.ok) throw new Error(result?.message || 'Failed to fetch comments.')
            setComments(Array.isArray(result?.data) ? result.data : [])
        } catch (err) {
            console.error('Fetch comments error:', err)
            const message = err instanceof Error ? err.message : 'Failed to fetch comments.'
            setCommentsError(message)
            setComments([])
            premiumToast.error('Could not load comments', { description: message })
        } finally {
            setCommentsLoading(false)
        }
    }, [requestId])

    const loadPage = useCallback(async () => {
        if (!requestId) return
        try {
            setLoading(true)
            setError('')

            const response = await fetch(`${API_BASE_URL}/legal-requests/${requestId}`, {
                method: 'GET',
                headers: authHeaders(),
                cache: 'no-store',
            })
            const result = await response.json()
            if (!response.ok) throw new Error(result?.message || 'Failed to fetch legal request.')

            setRequest(result?.data || result?.request || result)
            await Promise.all([fetchComments(), fetchAttachments()])
        } catch (err) {
            console.error('Legal request detail error:', err)
            const message = err instanceof Error ? err.message : 'Failed to load legal request.'
            setError(message)
            premiumToast.error('Could not load request', { description: message })
        } finally {
            setLoading(false)
        }
    }, [requestId, fetchComments, fetchAttachments])

    useEffect(() => {
        void loadPage()
    }, [loadPage])

    /* ---------- COMMENT ---------- */
    const addComment = async () => {
        const message = commentText.trim()
        if (!message) return

        try {
            setCommentPosting(true)
            setCommentsError('')

            const response = await fetch(`${API_BASE_URL}/legal-requests/${requestId}/comments`, {
                method: 'POST',
                headers: authHeaders(),
                body: JSON.stringify({ message, isInternal: false }),
            })
            const result = await response.json()
            if (!response.ok) throw new Error(result?.message || 'Failed to add comment.')

            const created = result?.data || result?.comment || result
            setComments((cur) => [...cur, created])
            setCommentText('')
            premiumToast.success('Comment posted', {
                description: 'Your comment has been added to the request.',
            })
        } catch (err) {
            console.error('Add comment error:', err)
            const message = err instanceof Error ? err.message : 'Failed to add comment.'
            setCommentsError(message)
            premiumToast.error('Comment failed', { description: message })
        } finally {
            setCommentPosting(false)
        }
    }

    /* ---------- UPLOAD ---------- */
    // POST /legal-requests/:id/attachments  (multipart, field "file")
    const uploadOne = (file: File) =>
        new Promise<void>((resolve, reject) => {
            const token = getToken()
            const formData = new FormData()
            formData.append('file', file)

            const xhr = new XMLHttpRequest()
            xhr.open('POST', `${API_BASE_URL}/legal-requests/${encodeURIComponent(requestId)}/attachments`)
            if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)

            xhr.upload.onprogress = (event) => {
                if (event.lengthComputable) setUploadProgress(Math.round((event.loaded / event.total) * 100))
            }
            xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) return resolve()
                let message = `Upload failed (${xhr.status})`
                try {
                    message = JSON.parse(xhr.responseText)?.message || message
                } catch {
                    // ignore
                }
                reject(new Error(message))
            }
            xhr.onerror = () => reject(new Error('Network error'))
            xhr.send(formData)
        })

    const uploadFiles = async (list: FileList | File[]) => {
        const files = Array.from(list)
        if (!files.length || !requestId) return

        setUploadError('')
        let done = 0

        for (const file of files) {
            if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
                const message = `${file.name} is over ${MAX_UPLOAD_MB} MB.`
                setUploadError(message)
                premiumToast.warning('File too large', { description: message })
                continue
            }

            try {
                setUploading(true)
                setUploadName(file.name)
                setUploadProgress(0)
                await uploadOne(file)
                done += 1
                premiumToast.success('Document uploaded', { description: file.name })
            } catch (err) {
                const message = err instanceof Error ? err.message : 'Failed to upload document.'
                setUploadError(`${file.name}: ${message}`)
                premiumToast.error('Upload failed', { description: message })
            }
        }

        setUploading(false)
        setUploadProgress(null)
        setUploadName('')
        if (fileInputRef.current) fileInputRef.current.value = ''
        if (done > 0) await fetchAttachments()
    }

    /* ---------- LOADING / ERROR ---------- */
    if (loading) {
        return (
            <main className="w-full min-w-0 min-h-full bg-background">
                <div className="w-full min-w-0 px-4 py-6 sm:px-6 lg:px-8 animate-pulse space-y-5">
                    <div className="h-4 w-40 rounded bg-muted" />
                    <div className="h-8 w-2/3 rounded bg-muted" />
                    <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-5">
                        <div className="space-y-5">
                            <div className="h-40 rounded-lg bg-muted" />
                            <div className="h-56 rounded-lg bg-muted" />
                        </div>
                        <div className="h-80 rounded-lg bg-muted" />
                    </div>
                </div>
            </main>
        )
    }

    if (error || !request) {
        return (
            <main className="w-full min-w-0 min-h-full bg-background">
                <div className="w-full min-w-0 px-4 py-6 sm:px-6 lg:px-8">
                    <button
                        type="button"
                        onClick={() => router.push('/dashboard/legal-requests')}
                        className="mb-6 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
                    >
                        <ArrowLeft className="w-4 h-4" />
                        Legal requests
                    </button>
                    <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-md border border-red-500/30 bg-red-500/5 text-sm text-red-600 dark:text-red-400">
                        <span className="flex items-center gap-2 min-w-0">
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span className="break-words">{error || 'Legal request not found.'}</span>
                        </span>
                        <button onClick={() => void loadPage()} className="font-medium underline shrink-0">
                            Retry
                        </button>
                    </div>
                </div>
            </main>
        )
    }

    const dl = deadlineInfo(request)
    const categoryLabel =
        request.category === 'other' && request.customCategory
            ? request.customCategory
            : CATEGORY_LABELS[request.category] || titleCase(request.category)

    const properties: { label: string; value: React.ReactNode }[] = [
        { label: 'Status', value: <StatusBadge status={request.status} /> },
        { label: 'Priority', value: <PriorityMark priority={request.priority} /> },
        { label: 'Category', value: categoryLabel },
        {
            label: 'Deadline',
            value: request.deadline ? (
                <span className="text-right">
                    <span className="block tabular-nums">{formatDate(request.deadline)}</span>
                    {dl && <span className={`block text-xs mt-0.5 ${dl.tone}`}>{dl.text}</span>}
                </span>
            ) : (
                <span className="text-muted-foreground">No deadline</span>
            ),
        },
        {
            label: 'Assigned to',
            value: request.assignedTo?.fullName ? (
                <span className="inline-flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-primary/10 text-primary text-[10px] font-semibold flex items-center justify-center">
                        {initials(request.assignedTo.fullName)}
                    </span>
                    {request.assignedTo.fullName}
                </span>
            ) : (
                <span className="text-muted-foreground">Not assigned yet</span>
            ),
        },
        {
            label: 'Preferred',
            value: PROFESSIONAL_LABELS[request.preferredProfessionalType || ''] || '—',
        },
        ...(request.business?.companyName || request.business?.legalName
            ? [{ label: 'Business', value: request.business?.companyName || request.business?.legalName }]
            : []),
        { label: 'Created', value: formatDate(request.createdAt) },
        { label: 'Updated', value: formatDate(request.updatedAt) },
    ]

    /* =========================================================
       RENDER
    ========================================================= */

    return (
        <main className="w-full min-w-0 min-h-full bg-background">
            <div className="w-full min-w-0 px-4 py-6 sm:px-6 lg:px-8 space-y-5">
                {/* HEADER */}
                <motion.header
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                    className="relative space-y-4 rounded-xl border border-border bg-card px-4 sm:px-6 py-5 shadow-sm overflow-hidden"
                >
                    <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-primary via-primary/60 to-transparent" />
                    <span
                        aria-hidden
                        className="pointer-events-none absolute -right-24 -top-24 w-72 h-72 rounded-full bg-primary/[0.07] blur-3xl"
                    />
                    <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-muted-foreground">
                        <button
                            type="button"
                            onClick={() => router.push('/dashboard/legal-requests')}
                            className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
                        >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            Legal requests
                        </button>
                        <span aria-hidden>/</span>
                        <span className="text-foreground truncate">{request.requestNumber || 'Request'}</span>
                    </nav>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground break-words">
                                {request.title}
                            </h1>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-2.5">
                                <StatusBadge status={request.status} />
                                <PriorityMark priority={request.priority} />
                                {dl && <span className={`text-xs font-medium ${dl.tone}`}>{dl.text}</span>}
                            </div>
                        </div>
                        <motion.button
                            type="button"
                            whileTap={{ rotate: 180, scale: 0.92 }}
                            onClick={() => void loadPage()}
                            aria-label="Refresh"
                            className={`${btnGhost} w-9 px-0 shrink-0 self-start`}
                        >
                            <RefreshCw className="w-4 h-4" />
                        </motion.button>
                    </div>
                </motion.header>

                <motion.div variants={stagger} initial="hidden" animate="show" className="space-y-5">
                    <StatusTracker status={request.status} />

                    {request.status === 'waiting-for-client' && (
                        <motion.div
                            variants={fadeUp}
                            className="flex items-start gap-2.5 px-4 py-3 rounded-xl border border-amber-500/30 bg-amber-500/5 text-sm text-foreground"
                        >
                            <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                            <span>
                                The legal team is waiting for your input. Reply in the discussion below or upload the documents they need.
                            </span>
                        </motion.div>
                    )}

                    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
                        {/* MAIN */}
                        <div className="space-y-5 min-w-0 order-2 lg:order-1">
                            <Panel title="Description" icon={FileText}>
                                <p className="text-sm leading-6 text-foreground whitespace-pre-wrap break-words">
                                    {request.description}
                                </p>
                                {request.additionalInformation && (
                                    <div className="mt-5 pt-5 border-t border-border">
                                        <h3 className="text-xs font-medium text-muted-foreground mb-1.5">Additional information</h3>
                                        <p className="text-sm leading-6 text-foreground whitespace-pre-wrap break-words">
                                            {request.additionalInformation}
                                        </p>
                                    </div>
                                )}
                            </Panel>

                            {/* DOCUMENTS */}
                            <Panel
                                icon={Upload}
                                title="Documents"
                                description={`${attachments.length} ${attachments.length === 1 ? 'file' : 'files'} attached`}
                                action={
                                    <button
                                        type="button"
                                        onClick={() => fileInputRef.current?.click()}
                                        disabled={uploading}
                                        className={`${btnGhost} h-8 shrink-0`}
                                    >
                                        {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                                        {uploading ? 'Uploading' : 'Upload'}
                                    </button>
                                }
                            >
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    multiple
                                    className="hidden"
                                    onChange={(e) => e.target.files && void uploadFiles(e.target.files)}
                                />

                                {uploadProgress !== null && (
                                    <motion.div
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: 'auto' }}
                                        className="mb-4 rounded-lg border border-border bg-muted/30 px-3 py-2.5 overflow-hidden"
                                    >
                                        <div className="flex items-center justify-between gap-3 text-xs">
                                            <span className="truncate text-foreground">{uploadName || 'Uploading'}</span>
                                            <span className="tabular-nums text-muted-foreground shrink-0">{uploadProgress}%</span>
                                        </div>
                                        <div className="mt-2 h-1.5 rounded-full bg-muted overflow-hidden">
                                            <motion.div
                                                className="h-full rounded-full bg-gradient-to-r from-primary/70 to-primary"
                                                animate={{ width: `${uploadProgress}%` }}
                                                transition={{ ease: 'easeOut', duration: 0.25 }}
                                            />
                                        </div>
                                    </motion.div>
                                )}

                                {uploadError && (
                                    <div className="mb-4 flex items-start gap-2 px-3 py-2.5 rounded-md border border-red-500/30 bg-red-500/5 text-sm text-red-600 dark:text-red-400">
                                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                                        <span className="flex-1 break-words">{uploadError}</span>
                                        <button onClick={() => setUploadError('')} aria-label="Dismiss" className="shrink-0">
                                            <X className="w-3.5 h-3.5" />
                                        </button>
                                    </div>
                                )}

                                {attachments.length === 0 ? (
                                    <div
                                        onDragOver={(e) => {
                                            e.preventDefault()
                                            setDragOver(true)
                                        }}
                                        onDragLeave={() => setDragOver(false)}
                                        onDrop={(e) => {
                                            e.preventDefault()
                                            setDragOver(false)
                                            void uploadFiles(e.dataTransfer.files)
                                        }}
                                        onClick={() => fileInputRef.current?.click()}
                                        className={`rounded-lg border border-dashed px-4 py-10 text-center cursor-pointer transition-colors ${dragOver ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50 hover:bg-muted/40'
                                            }`}
                                    >
                                        <motion.div
                                            animate={{ y: dragOver ? -4 : 0, scale: dragOver ? 1.08 : 1 }}
                                            transition={{ type: 'spring', stiffness: 300, damping: 18 }}
                                            className="w-11 h-11 mx-auto rounded-xl bg-primary/10 text-primary flex items-center justify-center"
                                        >
                                            <Upload className="w-5 h-5" />
                                        </motion.div>
                                        <p className="text-sm font-medium text-foreground mt-3">No documents yet</p>
                                        <p className="text-xs text-muted-foreground mt-1">
                                            Drop files here or click to upload. Up to {MAX_UPLOAD_MB} MB each.
                                        </p>
                                    </div>
                                ) : (
                                    <ul
                                        onDragOver={(e) => {
                                            e.preventDefault()
                                            setDragOver(true)
                                        }}
                                        onDragLeave={() => setDragOver(false)}
                                        onDrop={(e) => {
                                            e.preventDefault()
                                            setDragOver(false)
                                            void uploadFiles(e.dataTransfer.files)
                                        }}
                                        className={`rounded-lg border divide-y divide-border transition-colors ${dragOver ? 'border-primary bg-primary/5' : 'border-border'
                                            }`}
                                    >
                                        {attachments.map((a, i) => (
                                            <motion.li
                                                key={a._id}
                                                initial={{ opacity: 0, x: -10 }}
                                                animate={{ opacity: 1, x: 0 }}
                                                transition={{ delay: Math.min(i * 0.05, 0.3) }}
                                                className="group flex items-center gap-3 px-3 sm:px-4 py-3 hover:bg-muted/40 transition-colors"
                                            >
                                                <span className="w-9 h-9 rounded-md bg-muted flex items-center justify-center shrink-0">
                                                    <FileText className="w-4 h-4 text-muted-foreground" />
                                                </span>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-sm font-medium text-foreground truncate">{a.originalName}</p>
                                                    <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                                                        {formatFileSize(a.fileSize)} · {formatDate(a.uploadedAt)}
                                                    </p>
                                                </div>
                                                {a.downloadUrl && (
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        <a
                                                            href={a.downloadUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            aria-label={`Open ${a.originalName}`}
                                                            title="Open"
                                                            className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
                                                        >
                                                            <ExternalLink className="w-4 h-4" />
                                                        </a>
                                                        <a
                                                            href={a.downloadUrl}
                                                            download={a.fileName}
                                                            aria-label={`Download ${a.originalName}`}
                                                            title="Download"
                                                            className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
                                                        >
                                                            <Download className="w-4 h-4" />
                                                        </a>
                                                    </div>
                                                )}
                                            </motion.li>
                                        ))}
                                    </ul>
                                )}
                            </Panel>

                            {/* DISCUSSION */}
                            <Panel
                                icon={MessageSquare}
                                title="Discussion"
                                description="Talk to the legal professional handling this request"
                                action={
                                    <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                                        {comments.length} {comments.length === 1 ? 'comment' : 'comments'}
                                    </span>
                                }
                            >
                                {commentsError && (
                                    <div className="mb-4 flex items-center justify-between gap-3 px-3 py-2.5 rounded-md border border-red-500/30 bg-red-500/5 text-sm text-red-600 dark:text-red-400">
                                        <span className="break-words min-w-0">{commentsError}</span>
                                        <button onClick={() => void fetchComments()} className="font-medium underline shrink-0">
                                            Retry
                                        </button>
                                    </div>
                                )}

                                {commentsLoading ? (
                                    <div className="space-y-4 animate-pulse">
                                        {[1, 2].map((i) => (
                                            <div key={i} className="flex gap-3">
                                                <div className="w-8 h-8 rounded-full bg-muted shrink-0" />
                                                <div className="flex-1 space-y-2">
                                                    <div className="h-3 w-1/4 rounded bg-muted" />
                                                    <div className="h-3 w-3/4 rounded bg-muted" />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                ) : comments.length === 0 ? (
                                    <p className="text-sm text-muted-foreground py-4">
                                        No messages yet. Start the conversation below.
                                    </p>
                                ) : (
                                    <ol className="space-y-5 relative">
                                        <AnimatePresence initial={false}>
                                            {comments.map((c) => {
                                                const name = c.author?.fullName || 'Unknown user'
                                                return (
                                                    <motion.li
                                                        key={c._id}
                                                        layout
                                                        initial={{ opacity: 0, y: 16, scale: 0.98 }}
                                                        animate={{ opacity: 1, y: 0, scale: 1 }}
                                                        transition={{ type: 'spring', stiffness: 320, damping: 26 }}
                                                        className="flex gap-3"
                                                    >
                                                        <span className="w-8 h-8 rounded-full bg-primary/10 text-primary text-xs font-semibold flex items-center justify-center shrink-0">
                                                            {initials(name)}
                                                        </span>
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                                <span className="text-sm font-medium text-foreground">{name}</span>
                                                                {c.authorRole && (
                                                                    <span className="text-[11px] px-1.5 py-0.5 rounded border border-border text-muted-foreground">
                                                                        {titleCase(c.authorRole)}
                                                                    </span>
                                                                )}
                                                                <span className="text-xs text-muted-foreground">{formatDateTime(c.createdAt)}</span>
                                                                {c.isEdited && <span className="text-xs text-muted-foreground">(edited)</span>}
                                                            </div>
                                                            <p className="mt-1.5 text-sm leading-6 text-foreground whitespace-pre-wrap break-words rounded-lg rounded-tl-sm bg-muted/50 border border-border/60 px-3 py-2">
                                                                {c.message}
                                                            </p>
                                                        </div>
                                                    </motion.li>
                                                )
                                            })}
                                        </AnimatePresence>
                                    </ol>
                                )}

                                <div className="mt-6 pt-5 border-t border-border">
                                    <label htmlFor="comment" className="sr-only">
                                        Write a comment
                                    </label>
                                    <textarea
                                        id="comment"
                                        value={commentText}
                                        onChange={(e) => setCommentText(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                                e.preventDefault()
                                                void addComment()
                                            }
                                        }}
                                        rows={3}
                                        placeholder="Write a message to the legal team"
                                        className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm leading-6 text-foreground placeholder-muted-foreground resize-none focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-primary"
                                    />
                                    <div className="mt-2.5 flex items-center justify-between gap-3">
                                        <p className="hidden sm:block text-xs text-muted-foreground">Ctrl + Enter to send</p>
                                        <motion.button
                                            type="button"
                                            whileTap={{ scale: 0.96 }}
                                            onClick={() => void addComment()}
                                            disabled={commentPosting || !commentText.trim()}
                                            className="group inline-flex items-center justify-center gap-2 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed ml-auto"
                                        >
                                            {commentPosting ? (
                                                <Loader2 className="w-4 h-4 animate-spin" />
                                            ) : (
                                                <Send className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                                            )}
                                            {commentPosting ? 'Sending…' : 'Send'}
                                        </motion.button>
                                    </div>
                                </div>
                            </Panel>
                        </div>

                        {/* SIDEBAR */}
                        <motion.aside variants={fadeUp} className="order-1 lg:order-2 lg:sticky lg:top-6 min-w-0">
                            <section className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
                                <div className="px-4 py-3.5 border-b border-border bg-gradient-to-b from-muted/40 to-transparent">
                                    <h2 className="text-sm font-semibold text-foreground">Details</h2>
                                    <p className="text-xs text-muted-foreground mt-0.5 truncate">
                                        {request.requestNumber || 'Legal request'}
                                    </p>
                                </div>
                                <dl className="divide-y divide-border">
                                    {properties.map((p, i) => (
                                        <motion.div
                                            key={p.label}
                                            initial={{ opacity: 0, x: 8 }}
                                            animate={{ opacity: 1, x: 0 }}
                                            transition={{ delay: 0.25 + i * 0.04 }}
                                            className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm hover:bg-muted/40 transition-colors"
                                        >
                                            <dt className="text-muted-foreground shrink-0">{p.label}</dt>
                                            <dd className="text-foreground text-right min-w-0 break-words">{p.value}</dd>
                                        </motion.div>
                                    ))}
                                </dl>
                            </section>
                        </motion.aside>
                    </div>
                </motion.div>
            </div>
        </main>
    )
}