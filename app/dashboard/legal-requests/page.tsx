'use client'

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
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

const LEGAL_REQUESTS_API = `${API_BASE_URL}/legal-requests`

const PAGE_SIZE = 10
const MAX_FILE_MB = 10

/* =========================================================
   TYPES
========================================================= */

type LegalRequestStatus =
  | 'submitted'
  | 'under-review'
  | 'assigned'
  | 'in-progress'
  | 'waiting-for-client'
  | 'completed'
  | 'cancelled'

type LegalRequestPriority = 'low' | 'medium' | 'high' | 'urgent'

type LegalRequestCategory =
  | 'contract'
  | 'compliance'
  | 'corporate'
  | 'employment'
  | 'ip'
  | 'dispute'
  | 'legal-notice'
  | 'documentation'
  | 'regulatory'
  | 'tax'
  | 'registration'
  | 'governance'
  | 'privacy'
  | 'due-diligence'
  | 'general'
  | 'other'

type ProfessionalType = 'lawyer' | 'CA' | 'CS' | 'consultant' | 'not-sure'
type SortKey = 'title' | 'priority' | 'status' | 'deadline' | 'createdAt'

interface LegalRequest {
  _id?: string
  id?: string
  requestNumber?: string
  title: string
  category: LegalRequestCategory
  customCategory?: string
  description: string
  additionalInformation?: string
  priority: LegalRequestPriority
  deadline?: string
  preferredProfessionalType?: ProfessionalType
  status: LegalRequestStatus
  createdAt?: string
  updatedAt?: string
  assignedTo?: {
    _id?: string
    fullName?: string
    email?: string
  } | null
}

interface CreateLegalRequestPayload {
  title: string
  category: LegalRequestCategory
  customCategory?: string
  description: string
  additionalInformation?: string
  priority: LegalRequestPriority
  deadline?: string
  preferredProfessionalType: ProfessionalType
}

/* =========================================================
   CONSTANTS
========================================================= */

const categories: { value: LegalRequestCategory; label: string }[] = [
  { value: 'contract', label: 'Contract / Agreement' },
  { value: 'compliance', label: 'Compliance' },
  { value: 'corporate', label: 'Corporate Matter' },
  { value: 'employment', label: 'Employment / HR' },
  { value: 'ip', label: 'IP / Trademark' },
  { value: 'dispute', label: 'Dispute' },
  { value: 'legal-notice', label: 'Legal Notice' },
  { value: 'documentation', label: 'Documentation' },
  { value: 'regulatory', label: 'Regulatory' },
  { value: 'tax', label: 'Tax / GST' },
  { value: 'registration', label: 'Registration / License' },
  { value: 'governance', label: 'Governance' },
  { value: 'privacy', label: 'Privacy / Data' },
  { value: 'due-diligence', label: 'Due Diligence' },
  { value: 'general', label: 'General Legal Matter' },
  { value: 'other', label: 'Other' },
]

const TABS: { value: 'all' | LegalRequestStatus; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'under-review', label: 'Under review' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in-progress', label: 'In progress' },
  { value: 'waiting-for-client', label: 'Waiting on you' },
  { value: 'completed', label: 'Completed' },
]

const STATUS_META: Record<LegalRequestStatus, { label: string; dot: string }> = {
  submitted: { label: 'Submitted', dot: 'bg-blue-500' },
  'under-review': { label: 'Under review', dot: 'bg-amber-500' },
  assigned: { label: 'Assigned', dot: 'bg-violet-500' },
  'in-progress': { label: 'In progress', dot: 'bg-sky-500' },
  'waiting-for-client': { label: 'Waiting on you', dot: 'bg-orange-500' },
  completed: { label: 'Completed', dot: 'bg-emerald-500' },
  cancelled: { label: 'Cancelled', dot: 'bg-slate-400' },
}

const PRIORITY_META: Record<LegalRequestPriority, { label: string; bars: number; color: string; rank: number }> = {
  urgent: { label: 'Urgent', bars: 4, color: 'bg-red-500', rank: 0 },
  high: { label: 'High', bars: 3, color: 'bg-orange-500', rank: 1 },
  medium: { label: 'Medium', bars: 2, color: 'bg-amber-500', rank: 2 },
  low: { label: 'Low', bars: 1, color: 'bg-emerald-500', rank: 3 },
}

const STATUS_RANK: Record<LegalRequestStatus, number> = {
  'waiting-for-client': 0,
  submitted: 1,
  'under-review': 2,
  assigned: 3,
  'in-progress': 4,
  completed: 5,
  cancelled: 6,
}

/* =========================================================
   HELPERS
========================================================= */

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

function formatDate(value?: string) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

function relativeDate(value?: string) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  const minutes = Math.floor((Date.now() - d.getTime()) / 60000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return formatDate(value)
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
  if (!r.deadline) return { text: 'No deadline', tone: 'text-muted-foreground' }
  if (r.status === 'completed' || r.status === 'cancelled') return { text: '', tone: 'text-muted-foreground' }
  const n = daysUntil(r.deadline)
  if (n < 0) return { text: `${Math.abs(n)}d overdue`, tone: 'text-red-600 dark:text-red-400' }
  if (n === 0) return { text: 'Today', tone: 'text-red-600 dark:text-red-400' }
  if (n === 1) return { text: 'Tomorrow', tone: 'text-amber-600 dark:text-amber-400' }
  if (n <= 7) return { text: `In ${n} days`, tone: 'text-amber-600 dark:text-amber-400' }
  return { text: `In ${n} days`, tone: 'text-muted-foreground' }
}

function labelForCategory(category?: LegalRequestCategory, custom?: string) {
  if (category === 'other' && custom) return custom
  return categories.find((c) => c.value === category)?.label || category || 'General Legal Matter'
}

function initials(name?: string) {
  if (!name) return ''
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
}

function reqId(r: LegalRequest) {
  return r._id || r.id || r.requestNumber || r.title
}

/* =========================================================
   ATOMS
========================================================= */

function StatusBadge({ status }: { status: LegalRequestStatus }) {
  const m = STATUS_META[status] || STATUS_META.submitted
  return (
    <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md border border-border bg-background text-xs font-medium text-foreground whitespace-nowrap">
      <span className={`w-1.5 h-1.5 rounded-full ${m.dot}`} />
      {m.label}
    </span>
  )
}

function PriorityMark({ priority }: { priority: LegalRequestPriority }) {
  const m = PRIORITY_META[priority] || PRIORITY_META.medium
  return (
    <span className="inline-flex items-center gap-2 text-xs text-foreground whitespace-nowrap">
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

function Avatar({ name }: { name?: string }) {
  if (!name) return <span className="w-6 h-6 rounded-full border border-dashed border-border shrink-0" aria-hidden />
  return (
    <span className="w-6 h-6 rounded-full bg-primary/10 text-primary text-[10px] font-semibold flex items-center justify-center shrink-0">
      {initials(name)}
    </span>
  )
}

function SortHead({
  label,
  k,
  sort,
  dir,
  onSort,
  className = '',
}: {
  label: string
  k: SortKey
  sort: SortKey
  dir: 'asc' | 'desc'
  onSort: (k: SortKey) => void
  className?: string
}) {
  const active = sort === k
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`px-3 py-2.5 text-left text-xs font-medium text-muted-foreground ${className}`}
    >
      <button onClick={() => onSort(k)} className="inline-flex items-center gap-1 hover:text-foreground transition-colors">
        {label}
        {active && (dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
      </button>
    </th>
  )
}

const input =
  'w-full h-9 px-3 bg-background border border-border rounded-md text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-primary disabled:opacity-60'
const btnGhost =
  'inline-flex items-center justify-center gap-2 h-9 px-3 rounded-md border border-border bg-background text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50'

/* =========================================================
   NEW REQUEST DRAWER
========================================================= */

function NewRequestDrawer({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (request: LegalRequest) => void
}) {
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<LegalRequestCategory>('general')
  const [customCategory, setCustomCategory] = useState('')
  const [priority, setPriority] = useState<LegalRequestPriority>('medium')
  const [deadline, setDeadline] = useState('')
  const [professionalType, setProfessionalType] = useState<ProfessionalType>('not-sure')
  const [description, setDescription] = useState('')
  const [additionalInformation, setAdditionalInformation] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const reset = () => {
    setTitle('')
    setCategory('general')
    setCustomCategory('')
    setPriority('medium')
    setDeadline('')
    setProfessionalType('not-sure')
    setDescription('')
    setAdditionalInformation('')
    setFiles([])
    setError('')
  }

  const handleClose = useCallback(() => {
    if (submitting) return
    reset()
    onClose()
  }, [submitting, onClose])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && handleClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, handleClose])

  const addFiles = (list: FileList | null) => {
    if (!list) return
    const next: File[] = []
    Array.from(list).forEach((f) => {
      if (f.size > MAX_FILE_MB * 1024 * 1024) {
        premiumToast.warning('File too large', { description: `${f.name} is over ${MAX_FILE_MB} MB.` })
      } else if (!files.some((x) => x.name === f.name && x.size === f.size)) {
        next.push(f)
      }
    })
    setFiles((cur) => [...cur, ...next])
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (!title.trim()) {
      setError('Please enter a request title.')
      premiumToast.warning('Request title required', { description: 'Give your legal request a clear title.' })
      return
    }
    if (!description.trim()) {
      setError('Please describe your legal requirement.')
      premiumToast.warning('Description required', { description: 'Tell us what legal help you need.' })
      return
    }
    if (category === 'other' && !customCategory.trim()) {
      setError('Please specify your legal matter.')
      premiumToast.warning('Specify the matter', { description: 'Since you selected "Other", describe the category.' })
      return
    }

    try {
      setSubmitting(true)
      setError('')

      const payload: CreateLegalRequestPayload = {
        title: title.trim(),
        category,
        customCategory: customCategory.trim() || undefined,
        priority,
        deadline: deadline || undefined,
        preferredProfessionalType: professionalType,
        description: description.trim(),
        additionalInformation: additionalInformation.trim() || undefined,
      }

      /*
       * JSON request. Selected files can be connected to your
       * R2 attachment endpoint later; the request itself is
       * created through this API.
       */
      const response = await fetch(LEGAL_REQUESTS_API, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      })

      let result: any = null
      try {
        result = await response.json()
      } catch {
        // ignore
      }

      if (!response.ok) throw new Error(result?.message || 'Failed to create legal request.')

      const created: LegalRequest = result?.data || result?.request || result
      onCreated(created)

      premiumToast.success('Legal request submitted', {
        description: created?.requestNumber
          ? `${created.requestNumber} is now with our legal team.`
          : 'Our legal team has received your request.',
      })

      reset()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create legal request.'
      setError(message)
      premiumToast.error('Request failed', { description: message })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-black/40"
            onClick={handleClose}
          />
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'tween', duration: 0.22, ease: 'easeOut' }}
            className="absolute right-0 top-0 bottom-0 w-full sm:w-[560px] bg-card border-l border-border shadow-2xl flex flex-col"
          >
            <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-border">
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground mb-1">New request</p>
                <h2 className="text-lg font-semibold text-foreground">Raise a legal request</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Describe the issue. We will route it to the right professional.
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                disabled={submitting}
                aria-label="Close"
                className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted shrink-0 disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form id="legal-request-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
              {error && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-md border border-red-500/30 bg-red-500/5 text-sm text-red-600 dark:text-red-400">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{error}</span>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-foreground mb-1.5">Title *</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Review an employee agreement"
                  className={input}
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Category *</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as LegalRequestCategory)}
                    className={input}
                  >
                    {categories.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Deadline</label>
                  <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={input} />
                </div>
              </div>

              {category === 'other' && (
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1.5">Specify matter *</label>
                  <input
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder="Government authority communication"
                    className={input}
                  />
                </div>
              )}

              <div>
                <span className="block text-sm font-medium text-foreground mb-1.5">Priority</span>
                <div className="grid grid-cols-4 rounded-md border border-border p-0.5 bg-muted/40">
                  {(['low', 'medium', 'high', 'urgent'] as LegalRequestPriority[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className={`h-8 rounded text-sm font-medium transition-colors ${priority === p
                        ? 'bg-background text-foreground shadow-sm border border-border'
                        : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                      {PRIORITY_META[p].label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1.5">Preferred professional</label>
                <select
                  value={professionalType}
                  onChange={(e) => setProfessionalType(e.target.value as ProfessionalType)}
                  className={input}
                >
                  <option value="not-sure">Not sure</option>
                  <option value="lawyer">Lawyer</option>
                  <option value="CA">Chartered Accountant</option>
                  <option value="CS">Company Secretary</option>
                  <option value="consultant">Consultant</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1.5">Describe your requirement *</label>
                <textarea
                  rows={6}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What happened, what you need, relevant dates, parties involved, and the outcome you want"
                  className={`${input} h-auto py-2 resize-none leading-6`}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-foreground mb-1.5">Additional information</label>
                <textarea
                  rows={3}
                  value={additionalInformation}
                  onChange={(e) => setAdditionalInformation(e.target.value)}
                  placeholder="Anything else the legal team should know"
                  className={`${input} h-auto py-2 resize-none leading-6`}
                />
              </div>

              <div>
                <span className="block text-sm font-medium text-foreground mb-1.5">Supporting documents</span>
                <label className="flex items-center gap-3 rounded-lg border border-dashed border-border bg-muted/30 px-4 py-3.5 cursor-pointer hover:border-primary/50 hover:bg-muted/50 transition-colors">
                  <span className="w-9 h-9 rounded-md bg-background border border-border flex items-center justify-center shrink-0">
                    <Upload className="w-4 h-4 text-muted-foreground" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-foreground">Upload files</span>
                    <span className="block text-xs text-muted-foreground">
                      PDF, DOC, DOCX, JPG, PNG. Up to {MAX_FILE_MB} MB each.
                    </span>
                  </span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,image/*"
                    className="hidden"
                    onChange={(e) => {
                      addFiles(e.target.files)
                      e.target.value = ''
                    }}
                  />
                </label>

                {files.length > 0 && (
                  <ul className="mt-3 rounded-lg border border-border divide-y divide-border">
                    {files.map((f) => (
                      <li key={`${f.name}-${f.size}`} className="flex items-center gap-3 px-3 py-2">
                        <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                        <span className="flex-1 truncate text-sm text-foreground">{f.name}</span>
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {(f.size / 1024 / 1024).toFixed(2)} MB
                        </span>
                        <button
                          type="button"
                          onClick={() => setFiles((cur) => cur.filter((x) => x !== f))}
                          aria-label={`Remove ${f.name}`}
                          className="w-6 h-6 rounded flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </form>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-border bg-card">
              <button type="button" onClick={handleClose} disabled={submitting} className={btnGhost}>
                Cancel
              </button>
              <button
                type="submit"
                form="legal-request-form"
                disabled={submitting}
                className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                {submitting ? 'Submitting…' : 'Submit request'}
              </button>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  )
}

/* =========================================================
   MAIN PAGE
========================================================= */

export default function LegalRequestsPage() {
  const router = useRouter()

  const [requests, setRequests] = useState<LegalRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [fetchError, setFetchError] = useState('')
  const [showDrawer, setShowDrawer] = useState(false)

  const [search, setSearch] = useState('')
  const [activeStatus, setActiveStatus] = useState<'all' | LegalRequestStatus>('all')
  const [category, setCategory] = useState('all')
  const [priority, setPriority] = useState('all')
  const [sort, setSort] = useState<SortKey>('createdAt')
  const [dir, setDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)

  const searchRef = useRef<HTMLInputElement>(null)

  /* ---------- FETCH ---------- */
  const fetchRequests = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true)
      setFetchError('')

      const response = await fetch(LEGAL_REQUESTS_API, {
        method: 'GET',
        headers: authHeaders(),
        cache: 'no-store',
      })

      let result: any = null
      try {
        result = await response.json()
      } catch {
        // ignore
      }

      if (!response.ok) throw new Error(result?.message || 'Failed to load legal requests.')

      const payload = result?.data ?? result?.requests ?? result
      const list = Array.isArray(payload) ? payload : Array.isArray(payload?.requests) ? payload.requests : []
      setRequests(list)
    } catch (err) {
      console.error('Legal requests fetch error:', err)
      const message = err instanceof Error ? err.message : 'Unable to load legal requests.'
      setFetchError(message)
      premiumToast.error('Could not load requests', { description: message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void fetchRequests()
  }, [fetchRequests])

  const handleRefresh = async () => {
    setRefreshing(true)
    await fetchRequests(true)
    setRefreshing(false)
  }

  const handleCreated = (created: LegalRequest) => {
    setRequests((cur) => [created, ...cur])
    setShowDrawer(false)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      if (e.key === '/' && !typing && !showDrawer) {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showDrawer])

  /* ---------- DERIVED ---------- */
  const stats = useMemo(() => {
    const open = requests.filter((r) => r.status !== 'completed' && r.status !== 'cancelled')
    return {
      total: requests.length,
      open: open.length,
      waiting: requests.filter((r) => r.status === 'waiting-for-client').length,
      urgent: open.filter((r) => r.priority === 'urgent').length,
      completed: requests.filter((r) => r.status === 'completed').length,
    }
  }, [requests])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: requests.length }
    requests.forEach((r) => {
      c[r.status] = (c[r.status] || 0) + 1
    })
    return c
  }, [requests])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    const m = dir === 'asc' ? 1 : -1

    const list = requests.filter((r) => {
      const hay = [r.title, r.requestNumber, r.description, r.category, r.customCategory]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return (
        (!term || hay.includes(term)) &&
        (activeStatus === 'all' || r.status === activeStatus) &&
        (category === 'all' || r.category === category) &&
        (priority === 'all' || r.priority === priority)
      )
    })

    list.sort((a, b) => {
      switch (sort) {
        case 'title':
          return a.title.localeCompare(b.title) * m
        case 'priority':
          return ((PRIORITY_META[a.priority]?.rank ?? 2) - (PRIORITY_META[b.priority]?.rank ?? 2)) * m
        case 'status':
          return ((STATUS_RANK[a.status] ?? 9) - (STATUS_RANK[b.status] ?? 9)) * m
        case 'deadline': {
          const ad = a.deadline ? new Date(a.deadline).getTime() : Number.POSITIVE_INFINITY
          const bd = b.deadline ? new Date(b.deadline).getTime() : Number.POSITIVE_INFINITY
          if (ad === bd) return 0
          return (ad - bd) * m
        }
        default:
          return (new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()) * m
      }
    })
    return list
  }, [requests, search, activeStatus, category, priority, sort, dir])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const from = filtered.length ? (safePage - 1) * PAGE_SIZE + 1 : 0
  const to = Math.min(safePage * PAGE_SIZE, filtered.length)

  useEffect(() => {
    setPage(1)
  }, [search, activeStatus, category, priority, sort, dir])

  const hasFilters = !!search || activeStatus !== 'all' || category !== 'all' || priority !== 'all'
  const clearFilters = () => {
    setSearch('')
    setActiveStatus('all')
    setCategory('all')
    setPriority('all')
  }

  const onSort = (k: SortKey) => {
    if (sort === k) setDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSort(k)
      setDir(k === 'createdAt' ? 'desc' : 'asc')
    }
  }

  const openRequest = (r: LegalRequest) => {
    const id = r._id || r.id
    if (!id) return
    router.push(`/dashboard/legal-requests/${id}`)
  }

  const metrics = [
    { label: 'Total', value: stats.total, tone: 'text-foreground' },
    { label: 'Open', value: stats.open, tone: 'text-foreground' },
    { label: 'Waiting on you', value: stats.waiting, tone: stats.waiting ? 'text-amber-600 dark:text-amber-400' : 'text-foreground' },
    { label: 'Urgent', value: stats.urgent, tone: stats.urgent ? 'text-red-600 dark:text-red-400' : 'text-foreground' },
    { label: 'Completed', value: stats.completed, tone: 'text-foreground' },
  ]

  /* =========================================================
     RENDER
  ========================================================= */

  return (
    <main className="w-full min-w-0 min-h-full bg-background">
      <div className="w-full min-w-0 px-4 py-6 sm:px-6 lg:px-8 space-y-5">
        {/* HEADER */}
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground mb-1">Workspace / Legal requests</p>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">Legal requests</h1>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleRefresh} disabled={refreshing} aria-label="Refresh" className={`${btnGhost} w-9 px-0`}>
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => setShowDrawer(true)}
              className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors flex-1 sm:flex-none"
            >
              <Plus className="w-4 h-4" />
              New request
            </button>
          </div>
        </header>

        {/* METRICS */}
        <section
          aria-label="Summary"
          className="grid grid-cols-2 lg:grid-cols-5 rounded-lg border border-border bg-card [&>*]:border-border max-lg:[&>*:nth-child(even)]:border-l max-lg:[&>*:nth-child(n+3)]:border-t lg:divide-x lg:divide-border"
        >
          {metrics.map((m, i) => (
            <div key={m.label} className={`px-4 py-3.5 ${i === 4 ? 'max-lg:col-span-2' : ''}`}>
              <p className="text-xs text-muted-foreground">{m.label}</p>
              {loading ? (
                <div className="h-7 w-10 mt-1 rounded bg-muted animate-pulse" />
              ) : (
                <p className={`text-2xl font-semibold tabular-nums mt-0.5 ${m.tone}`}>{m.value}</p>
              )}
            </div>
          ))}
        </section>

        {/* NEEDS ATTENTION */}
        {!loading && stats.waiting > 0 && (
          <button
            onClick={() => setActiveStatus('waiting-for-client')}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-md border border-amber-500/30 bg-amber-500/5 text-left hover:bg-amber-500/10 transition-colors"
          >
            <span className="flex items-center gap-2.5 min-w-0 text-sm text-foreground">
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                <span className="font-medium">{stats.waiting}</span>{' '}
                {stats.waiting === 1 ? 'request needs' : 'requests need'} your input before work can continue.
              </span>
            </span>
            <span className="text-sm font-medium text-foreground shrink-0">Review</span>
          </button>
        )}

        {/* TABS */}
        <nav
          aria-label="Status"
          className="-mx-4 px-4 sm:mx-0 sm:px-0 flex gap-1 overflow-x-auto border-b border-border"
          style={{ scrollbarWidth: 'none' }}
        >
          {TABS.map((t) => {
            const active = activeStatus === t.value
            return (
              <button
                key={t.value}
                onClick={() => setActiveStatus(t.value)}
                aria-current={active ? 'page' : undefined}
                className={`relative px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <span className="inline-flex items-center gap-2">
                  {t.label}
                  {!loading && (
                    <span className="text-xs tabular-nums px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                      {counts[t.value] || 0}
                    </span>
                  )}
                </span>
                {active && <span className="absolute left-2 right-2 -bottom-px h-0.5 bg-primary rounded-full" />}
              </button>
            )
          })}
        </nav>

        {/* TOOLBAR */}
        <div className="flex flex-col md:flex-row md:items-center gap-2">
          <div className="relative flex-1 md:max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search requests"
              className={`${input} pl-9 pr-9`}
            />
            {search ? (
              <button
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-muted-foreground hover:text-foreground"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="hidden md:block absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground border border-border rounded px-1.5 py-0.5">
                /
              </kbd>
            )}
          </div>

          <div className="grid grid-cols-2 md:flex gap-2">
            <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category" className={`${input} md:w-48`}>
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority" className={`${input} md:w-36`}>
              <option value="all">All priorities</option>
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>

          {hasFilters && (
            <button onClick={clearFilters} className="text-sm text-muted-foreground hover:text-foreground md:ml-1 text-left">
              Reset
            </button>
          )}
        </div>

        {/* ERROR */}
        {fetchError && (
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-md border border-red-500/30 bg-red-500/5 text-sm text-red-600 dark:text-red-400">
            <span className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="break-words">{fetchError}</span>
            </span>
            <button onClick={() => void fetchRequests()} className="font-medium underline shrink-0">
              Retry
            </button>
          </div>
        )}

        {/* TABLE */}
        <section className="w-full min-w-0 overflow-x-auto rounded-lg border border-border bg-card">
          <table className="hidden md:table w-full text-[13px]">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <SortHead label="Request" k="title" sort={sort} dir={dir} onSort={onSort} className="pl-4" />
                <th scope="col" className="hidden xl:table-cell px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">
                  Category
                </th>
                <SortHead label="Priority" k="priority" sort={sort} dir={dir} onSort={onSort} className="hidden lg:table-cell" />
                <SortHead label="Status" k="status" sort={sort} dir={dir} onSort={onSort} />
                <SortHead label="Deadline" k="deadline" sort={sort} dir={dir} onSort={onSort} />
                <th scope="col" className="hidden lg:table-cell px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">
                  Assigned to
                </th>
                <SortHead label="Created" k="createdAt" sort={sort} dir={dir} onSort={onSort} className="hidden xl:table-cell pr-4" />
              </tr>
            </thead>
            <tbody>
              {loading
                ? Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-b border-border last:border-0">
                    <td colSpan={7} className="px-4 py-3.5">
                      <div className="h-4 rounded bg-muted animate-pulse" style={{ width: `${60 + ((i * 7) % 35)}%` }} />
                    </td>
                  </tr>
                ))
                : pageItems.map((r) => {
                  const dl = deadlineInfo(r)
                  const owner = r.assignedTo?.fullName
                  const needsInput = r.status === 'waiting-for-client'
                  return (
                    <tr
                      key={reqId(r)}
                      onClick={() => openRequest(r)}
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && openRequest(r)}
                      className="group border-b border-border last:border-0 cursor-pointer hover:bg-muted/50 focus:outline-none focus-visible:bg-muted/60 transition-colors"
                    >
                      <td className="pl-4 pr-3 py-3 align-middle max-w-[380px]">
                        <p className="font-medium text-foreground truncate">{r.title}</p>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {r.requestNumber || 'Legal request'}
                        </p>
                      </td>
                      <td className="hidden xl:table-cell px-3 py-3 align-middle text-muted-foreground">
                        {labelForCategory(r.category, r.customCategory)}
                      </td>
                      <td className="hidden lg:table-cell px-3 py-3 align-middle">
                        <PriorityMark priority={r.priority} />
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <div className="flex items-center gap-2">
                          <StatusBadge status={r.status} />
                          {needsInput && <span className="w-1.5 h-1.5 rounded-full bg-amber-500" aria-label="Needs your input" />}
                        </div>
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <p className="text-foreground tabular-nums">{r.deadline ? formatDate(r.deadline) : '—'}</p>
                        {dl.text && <p className={`text-xs mt-0.5 ${dl.tone}`}>{dl.text}</p>}
                      </td>
                      <td className="hidden lg:table-cell px-3 py-3 align-middle">
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar name={owner} />
                          <span className={`truncate max-w-[140px] ${owner ? 'text-foreground' : 'text-muted-foreground'}`}>
                            {owner || 'Unassigned'}
                          </span>
                        </div>
                      </td>
                      <td className="hidden xl:table-cell pl-3 pr-4 py-3 align-middle text-muted-foreground whitespace-nowrap">
                        {relativeDate(r.createdAt)}
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>

          {/* MOBILE LIST */}
          <ul className="md:hidden divide-y divide-border">
            {loading
              ? Array.from({ length: 5 }).map((_, i) => (
                <li key={i} className="p-4">
                  <div className="h-4 w-2/3 rounded bg-muted animate-pulse mb-2" />
                  <div className="h-3 w-1/3 rounded bg-muted animate-pulse" />
                </li>
              ))
              : pageItems.map((r) => {
                const dl = deadlineInfo(r)
                const owner = r.assignedTo?.fullName
                return (
                  <li key={reqId(r)}>
                    <button onClick={() => openRequest(r)} className="w-full text-left p-4 active:bg-muted/60">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-foreground leading-snug">{r.title}</p>
                          <p className="text-xs text-muted-foreground mt-0.5 truncate">
                            {r.requestNumber || 'Legal request'} · {labelForCategory(r.category, r.customCategory)}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-2.5">
                        <StatusBadge status={r.status} />
                        <PriorityMark priority={r.priority} />
                      </div>
                      <div className="flex items-center justify-between gap-3 mt-2.5 text-xs">
                        <span className="text-foreground tabular-nums">
                          {r.deadline ? formatDate(r.deadline) : 'No deadline'}
                          {dl.text && <span className={`ml-1.5 ${dl.tone}`}>{dl.text}</span>}
                        </span>
                        <span className="flex items-center gap-1.5 text-muted-foreground min-w-0">
                          <Avatar name={owner} />
                          <span className="truncate max-w-[90px]">{owner || 'Unassigned'}</span>
                        </span>
                      </div>
                    </button>
                  </li>
                )
              })}
          </ul>

          {/* EMPTY */}
          {!loading && filtered.length === 0 && !fetchError && (
            <div className="py-16 px-4 text-center">
              <div className="w-10 h-10 mx-auto mb-3 rounded-full bg-muted flex items-center justify-center">
                {hasFilters ? (
                  <Search className="w-5 h-5 text-muted-foreground" />
                ) : (
                  <Paperclip className="w-5 h-5 text-muted-foreground" />
                )}
              </div>
              <h3 className="text-sm font-semibold text-foreground">
                {hasFilters ? 'No requests match these filters' : 'No legal requests yet'}
              </h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
                {hasFilters
                  ? 'Reset the filters or change your search.'
                  : 'Raise a request for contracts, compliance, notices, disputes or anything else. We will route it to the right professional.'}
              </p>
              <div className="mt-4">
                {hasFilters ? (
                  <button onClick={clearFilters} className={btnGhost}>
                    Reset filters
                  </button>
                ) : (
                  <button
                    onClick={() => setShowDrawer(true)}
                    className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
                  >
                    <Plus className="w-4 h-4" /> New request
                  </button>
                )}
              </div>
            </div>
          )}

          {/* FOOTER */}
          {!loading && filtered.length > 0 && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-border rounded-b-lg bg-muted/20">
              <p className="text-xs sm:text-sm text-muted-foreground tabular-nums">
                {from}–{to} of {filtered.length}
              </p>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground tabular-nums mr-1">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  disabled={safePage <= 1}
                  onClick={() => setPage(safePage - 1)}
                  aria-label="Previous page"
                  className={`${btnGhost} w-8 h-8 px-0`}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(safePage + 1)}
                  aria-label="Next page"
                  className={`${btnGhost} w-8 h-8 px-0`}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </section>

        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          You do not need to pick the right category. Describe the problem and NyayMitra routes it to the appropriate
          legal professional.
        </p>
      </div>

      <NewRequestDrawer open={showDrawer} onClose={() => setShowDrawer(false)} onCreated={handleCreated} />
    </main>
  )
}