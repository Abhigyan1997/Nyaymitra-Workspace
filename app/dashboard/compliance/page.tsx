'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { premiumToast } from '@/lib/premium-toast'

const API_URL = 'https://nyaymitra-backend-production.up.railway.app'

/* =========================================================
   TYPES
========================================================= */

type Status = 'pending' | 'in-progress' | 'completed' | 'overdue'
type Priority = 'low' | 'medium' | 'high'
type SortKey = 'name' | 'priority' | 'status' | 'dueDate'

interface AssignedTo {
  _id: string
  fullName: string
  email: string
  role: string
}

interface ComplianceItem {
  _id: string
  id?: string
  name: string
  organization?: string
  category: string
  description: string
  assignedTo?: AssignedTo | null
  assignedProfessional: string
  dueDate: string
  status: Status
  priority: Priority
  relatedDocuments: number
  recurring: boolean
  recurrence?: string | null
  completedAt?: string | null
  completedBy?: string | null
  createdAt?: string
  updatedAt?: string
}

interface ComplianceStats {
  total: number
  pending: number
  inProgress: number
  completed: number
  overdue: number
}

interface ComplianceResponse {
  success: boolean
  data: {
    items: ComplianceItem[]
    pagination: { page: number; limit: number; total: number; totalPages: number }
  }
  message?: string
}

interface StatsResponse {
  success: boolean
  data: ComplianceStats
  message?: string
}

interface ComplianceForm {
  name: string
  organization: string
  category: string
  description: string
  assignedTo: string
  dueDate: string
  priority: Priority
  recurring: boolean
  recurrence: string
}

const emptyForm: ComplianceForm = {
  name: '',
  organization: '',
  category: 'other',
  description: '',
  assignedTo: '',
  dueDate: '',
  priority: 'medium',
  recurring: false,
  recurrence: '',
}

/* =========================================================
   META + HELPERS
========================================================= */

const STATUS_META: Record<Status, { label: string; dot: string; text: string }> = {
  pending: { label: 'Pending', dot: 'bg-amber-500', text: 'text-foreground' },
  'in-progress': { label: 'In progress', dot: 'bg-sky-500', text: 'text-foreground' },
  overdue: { label: 'Overdue', dot: 'bg-red-500', text: 'text-red-600 dark:text-red-400' },
  completed: { label: 'Completed', dot: 'bg-emerald-500', text: 'text-muted-foreground' },
}

const PRIORITY_META: Record<Priority, { label: string; bars: number; color: string; rank: number }> = {
  high: { label: 'High', bars: 3, color: 'bg-red-500', rank: 0 },
  medium: { label: 'Medium', bars: 2, color: 'bg-amber-500', rank: 1 },
  low: { label: 'Low', bars: 1, color: 'bg-emerald-500', rank: 2 },
}

const CATEGORIES = ['corporate', 'tax', 'gst', 'labour', 'privacy', 'regulatory', 'licensing', 'other']
const catLabel = (c: string) => (c === 'gst' ? 'GST' : c.charAt(0).toUpperCase() + c.slice(1))

const TABS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'in-progress', label: 'In progress' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'completed', label: 'Completed' },
]

function daysUntil(dateStr: string) {
  const d = new Date(dateStr)
  if (Number.isNaN(d.getTime())) return 0
  const t = new Date()
  t.setHours(0, 0, 0, 0)
  d.setHours(0, 0, 0, 0)
  return Math.round((d.getTime() - t.getTime()) / 86400000)
}

function fmtDate(s?: string | null, withYear = true) {
  if (!s) return '-'
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return '-'
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(withYear ? { year: 'numeric' } : {}),
  })
}

function effStatus(i: ComplianceItem): Status {
  if (i.status !== 'completed' && daysUntil(i.dueDate) < 0) return 'overdue'
  return i.status
}

function relDue(i: ComplianceItem) {
  if (effStatus(i) === 'completed') return { text: 'Done', tone: 'text-muted-foreground' }
  const n = daysUntil(i.dueDate)
  if (n < 0) return { text: `${Math.abs(n)}d overdue`, tone: 'text-red-600 dark:text-red-400' }
  if (n === 0) return { text: 'Today', tone: 'text-red-600 dark:text-red-400' }
  if (n === 1) return { text: 'Tomorrow', tone: 'text-amber-600 dark:text-amber-400' }
  if (n <= 7) return { text: `In ${n} days`, tone: 'text-amber-600 dark:text-amber-400' }
  return { text: `In ${n} days`, tone: 'text-muted-foreground' }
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

function useDebounced<T>(value: T, ms = 350) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

/* =========================================================
   ATOMS
========================================================= */

function StatusBadge({ status }: { status: Status }) {
  const m = STATUS_META[status]
  return (
    <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md border border-border bg-background text-xs font-medium whitespace-nowrap">
      <span className={`w-1.5 h-1.5 rounded-full ${m.dot}`} />
      <span className={m.text}>{m.label}</span>
    </span>
  )
}

function PriorityMark({ priority }: { priority: Priority }) {
  const m = PRIORITY_META[priority] || PRIORITY_META.medium
  return (
    <span className="inline-flex items-center gap-2 text-xs text-foreground whitespace-nowrap">
      <span className="flex items-end gap-[2px] h-3" aria-hidden>
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            className={`w-[3px] rounded-sm ${n <= m.bars ? m.color : 'bg-border'}`}
            style={{ height: `${n * 4}px` }}
          />
        ))}
      </span>
      {m.label}
    </span>
  )
}

function Avatar({ name }: { name?: string }) {
  if (!name)
    return (
      <span className="w-6 h-6 rounded-full border border-dashed border-border shrink-0" aria-hidden />
    )
  return (
    <span className="w-6 h-6 rounded-full bg-primary/10 text-primary text-[10px] font-semibold flex items-center justify-center shrink-0">
      {initials(name)}
    </span>
  )
}

function RowMenu({
  item,
  up,
  onView,
  onEdit,
  onComplete,
  onDelete,
}: {
  item: ComplianceItem
  up: boolean
  onView: () => void
  onEdit: () => void
  onComplete: () => void
  onDelete: () => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', h)
    return () => document.removeEventListener('mousedown', h)
  }, [open])

  const entry =
    'w-full flex items-center gap-2.5 px-3 py-2 text-[13px] text-left hover:bg-muted transition-colors'

  return (
    <div className="relative" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Row actions"
        aria-haspopup="menu"
        aria-expanded={open}
        className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute right-0 z-30 w-48 rounded-lg border border-border bg-card shadow-lg py-1 ${up ? 'bottom-full mb-1' : 'top-full mt-1'
            }`}
        >
          <button
            role="menuitem"
            className={entry}
            onClick={() => {
              setOpen(false)
              onView()
            }}
          >
            <Eye className="w-3.5 h-3.5 text-muted-foreground" /> View details
          </button>
          <button
            role="menuitem"
            className={entry}
            onClick={() => {
              setOpen(false)
              onEdit()
            }}
          >
            <Pencil className="w-3.5 h-3.5 text-muted-foreground" /> Edit
          </button>
          {item.status !== 'completed' && (
            <button
              role="menuitem"
              className={entry}
              onClick={() => {
                setOpen(false)
                onComplete()
              }}
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-muted-foreground" /> Mark completed
            </button>
          )}
          <div className="my-1 border-t border-border" />
          <button
            role="menuitem"
            className={`${entry} text-red-600 dark:text-red-400`}
            onClick={() => {
              setOpen(false)
              onDelete()
            }}
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
        </div>
      )}
    </div>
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
      <button
        onClick={() => onSort(k)}
        className="inline-flex items-center gap-1 hover:text-foreground transition-colors"
      >
        {label}
        {active &&
          (dir === 'asc' ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />)}
      </button>
    </th>
  )
}

/* =========================================================
   PAGE
========================================================= */

export default function CompliancePage() {
  /* DATA */
  const [items, setItems] = useState<ComplianceItem[]>([])
  const [stats, setStats] = useState<ComplianceStats>({
    total: 0,
    pending: 0,
    inProgress: 0,
    completed: 0,
    overdue: 0,
  })

  /* FILTERS */
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounced(search)
  const [tab, setTab] = useState('all')
  const [category, setCategory] = useState('all')
  const [priority, setPriority] = useState('all')
  const [sort, setSort] = useState<SortKey>('dueDate')
  const [dir, setDir] = useState<'asc' | 'desc'>('asc')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalItems, setTotalItems] = useState(0)
  const limit = 10

  /* UI */
  const [loading, setLoading] = useState(true)
  const [statsLoading, setStatsLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [busyId, setBusyId] = useState<string | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  /* DRAWER */
  const [drawer, setDrawer] = useState(false)
  const [mode, setMode] = useState<'create' | 'edit' | 'view'>('create')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selectedItem, setSelectedItem] = useState<ComplianceItem | null>(null)
  const [form, setForm] = useState<ComplianceForm>(emptyForm)
  const [formLoading, setFormLoading] = useState(false)
  const [formError, setFormError] = useState('')

  /* AUTH */
  const getToken = () => {
    if (typeof window === 'undefined') return ''
    return localStorage.getItem('token') || localStorage.getItem('accessToken') || ''
  }
  const getHeaders = () => ({
    Authorization: `Bearer ${getToken()}`,
    'Content-Type': 'application/json',
  })

  /* ---------- FETCH LIST ---------- */
  const fetchCompliance = useCallback(async () => {
    try {
      setLoading(true)
      setError('')
      if (!getToken()) {
        setError('Authentication token not found. Please log in again.')
        return
      }
      const params = new URLSearchParams()
      params.append('page', String(page))
      params.append('limit', String(limit))
      if (debouncedSearch.trim()) params.append('search', debouncedSearch.trim())
      if (tab !== 'all') params.append('status', tab)

      const res = await fetch(`${API_URL}/api/v1/compliance?${params.toString()}`, {
        method: 'GET',
        headers: getHeaders(),
        cache: 'no-store',
      })
      const result: ComplianceResponse = await res.json()
      if (!res.ok || !result.success) throw new Error(result.message || 'Failed to fetch compliance items')

      setItems(result.data?.items || [])
      setTotalPages(result.data?.pagination?.totalPages || 1)
      setTotalItems(result.data?.pagination?.total || 0)
      setSelected(new Set())
    } catch (err) {
      console.error('Fetch compliance error:', err)
      setError(err instanceof Error ? err.message : 'Failed to load compliance items')
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [page, debouncedSearch, tab])

  /* ---------- FETCH STATS ---------- */
  const fetchStats = useCallback(async () => {
    try {
      setStatsLoading(true)
      if (!getToken()) return
      const res = await fetch(`${API_URL}/api/v1/compliance/stats`, {
        method: 'GET',
        headers: getHeaders(),
        cache: 'no-store',
      })
      const result: StatsResponse = await res.json()
      if (!res.ok || !result.success) throw new Error(result.message || 'Failed to fetch stats')
      setStats({
        total: result.data?.total || 0,
        pending: result.data?.pending || 0,
        inProgress: result.data?.inProgress || 0,
        completed: result.data?.completed || 0,
        overdue: result.data?.overdue || 0,
      })
    } catch (err) {
      console.error('Stats error:', err)
    } finally {
      setStatsLoading(false)
    }
  }, [])

  /* ---------- FETCH ONE ---------- */
  const fetchById = async (id: string) => {
    try {
      setFormLoading(true)
      setFormError('')
      const res = await fetch(`${API_URL}/api/v1/compliance/${id}`, {
        method: 'GET',
        headers: getHeaders(),
        cache: 'no-store',
      })
      const result: any = await res.json()
      if (!res.ok || !result.success) throw new Error(result.message || 'Failed to fetch compliance item')
      const item = result.data?.item || result.data
      if (!item) throw new Error('No item data in response')

      setSelectedItem(item)
      setForm({
        name: item.name || '',
        organization: item.organization || '',
        category: item.category || 'other',
        description: item.description || '',
        assignedTo: item.assignedTo?._id || '',
        dueDate: item.dueDate ? item.dueDate.substring(0, 10) : '',
        priority: item.priority || 'medium',
        recurring: item.recurring || false,
        recurrence: item.recurrence || '',
      })
    } catch (err) {
      console.error('Fetch single compliance error:', err)
      setFormError(err instanceof Error ? err.message : 'Failed to load compliance item')
    } finally {
      setFormLoading(false)
    }
  }

  /* ---------- DRAWER CONTROL ---------- */
  const openDrawer = async (m: 'view' | 'edit', id: string) => {
    setMode(m)
    setSelectedId(id)
    setSelectedItem(null)
    setForm(emptyForm)
    setFormError('')
    setDrawer(true)
    await fetchById(id)
  }

  const openCreate = () => {
    setMode('create')
    setSelectedId(null)
    setSelectedItem(null)
    setForm(emptyForm)
    setFormError('')
    setDrawer(true)
  }

  const closeDrawer = useCallback(() => {
    setDrawer(false)
    setSelectedId(null)
    setSelectedItem(null)
    setForm(emptyForm)
    setFormError('')
  }, [])

  /* ---------- VALIDATION ---------- */
  const validate = () => {
    if (!form.name.trim()) {
      setFormError('Name is required.')
      premiumToast.warning('Missing information', { description: 'Name is required.' })
      return false
    }
    if (!form.dueDate) {
      setFormError('Due date is required.')
      premiumToast.warning('Missing information', { description: 'Due date is required.' })
      return false
    }
    return true
  }

  /* ---------- CREATE ---------- */
  const createCompliance = async () => {
    setFormError('')
    if (!validate()) return
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      organization: form.organization.trim(),
      category: form.category,
      description: form.description.trim(),
      dueDate: form.dueDate,
      priority: form.priority,
      recurring: form.recurring,
    }
    if (form.assignedTo) payload.assignedTo = form.assignedTo
    if (form.recurring && form.recurrence) payload.recurrence = form.recurrence

    try {
      setFormLoading(true)
      await premiumToast.promise(
        fetch(`${API_URL}/api/v1/compliance`, {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify(payload),
        }).then(async (res) => {
          const result = await res.json()
          if (!res.ok || !result.success) throw new Error(result.message || 'Failed to create compliance item')
          return result
        }),
        {
          loading: 'Creating compliance item…',
          success: `${form.name.trim()} added successfully`,
          error: (err: Error) => err.message || 'Failed to create compliance item',
        },
        { description: 'It will now appear in your tracker.' }
      )
      closeDrawer()
      await Promise.all([fetchCompliance(), fetchStats()])
    } catch (err) {
      console.error('Create compliance error:', err)
    } finally {
      setFormLoading(false)
    }
  }

  /* ---------- UPDATE ---------- */
  const updateCompliance = async () => {
    if (!selectedId) return
    setFormError('')
    if (!validate()) return
    const payload: Record<string, unknown> = {
      name: form.name.trim(),
      organization: form.organization.trim(),
      category: form.category,
      description: form.description.trim(),
      dueDate: form.dueDate,
      priority: form.priority,
      recurring: form.recurring,
      assignedTo: form.assignedTo || null,
      recurrence: form.recurring && form.recurrence ? form.recurrence : null,
    }

    try {
      setFormLoading(true)
      await premiumToast.promise(
        fetch(`${API_URL}/api/v1/compliance/${selectedId}`, {
          method: 'PATCH',
          headers: getHeaders(),
          body: JSON.stringify(payload),
        }).then(async (res) => {
          const result = await res.json()
          if (!res.ok || !result.success) throw new Error(result.message || 'Failed to update compliance item')
          return result
        }),
        {
          loading: 'Saving changes…',
          success: 'Compliance item updated',
          error: (err: Error) => err.message || 'Failed to update compliance item',
        },
        { description: form.name.trim() }
      )
      closeDrawer()
      await Promise.all([fetchCompliance(), fetchStats()])
    } catch (err) {
      console.error('Update compliance error:', err)
    } finally {
      setFormLoading(false)
    }
  }

  /* ---------- STATUS ---------- */
  const patchStatus = async (id: string, status: Status) => {
    const res = await fetch(`${API_URL}/api/v1/compliance/${id}/status`, {
      method: 'PATCH',
      headers: getHeaders(),
      body: JSON.stringify({ status }),
    })
    const result = await res.json()
    if (!res.ok || !result.success) throw new Error(result.message || 'Failed to update status')
  }

  const updateStatus = async (id: string, status: Status) => {
    const name = items.find((c) => c._id === id)?.name || 'Compliance item'
    try {
      setBusyId(id)
      await patchStatus(id, status)
      if (status === 'completed') premiumToast.success('Compliance completed', { description: name })
      else if (status === 'in-progress') premiumToast.info('Work started', { description: name })
      else premiumToast.success(`Marked as ${STATUS_META[status].label.toLowerCase()}`, { description: name })
      await Promise.all([fetchCompliance(), fetchStats()])
      if (selectedId === id) closeDrawer()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update status'
      premiumToast.error('Could not update status', { description: message })
    } finally {
      setBusyId(null)
    }
  }

  const bulkComplete = async () => {
    const ids = Array.from(selected).filter((id) => items.find((i) => i._id === id)?.status !== 'completed')
    if (!ids.length) {
      premiumToast.info('Nothing to update', { description: 'Selected items are already completed.' })
      return
    }
    try {
      setBulkBusy(true)
      const results = await Promise.allSettled(ids.map((id) => patchStatus(id, 'completed')))
      const failed = results.filter((r) => r.status === 'rejected').length
      if (failed) premiumToast.warning('Partly completed', { description: `${ids.length - failed} updated, ${failed} failed.` })
      else premiumToast.success(`${ids.length} items completed`, { description: 'Status updated for all selected.' })
      await Promise.all([fetchCompliance(), fetchStats()])
    } finally {
      setBulkBusy(false)
    }
  }

  /* ---------- DELETE ---------- */
  const deleteCompliance = (id: string) => {
    const name = items.find((c) => c._id === id)?.name || 'this compliance item'
    premiumToast.warning('Delete this item?', {
      description: `"${name}" will be permanently removed.`,
      duration: 8000,
      action: {
        label: 'Delete permanently',
        onClick: async () => {
          try {
            const res = await fetch(`${API_URL}/api/v1/compliance/${id}`, {
              method: 'DELETE',
              headers: getHeaders(),
            })
            const result = await res.json()
            if (!res.ok || !result.success) throw new Error(result.message || 'Failed to delete compliance item')
            premiumToast.success('Compliance item deleted', { description: name })
            if (items.length === 1 && page > 1) setPage((c) => Math.max(1, c - 1))
            else await fetchCompliance()
            await fetchStats()
          } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to delete compliance item'
            premiumToast.error('Delete failed', { description: message })
          }
        },
      },
    })
  }

  /* ---------- REFRESH / EXPORT ---------- */
  const handleRefresh = async () => {
    try {
      setRefreshing(true)
      await Promise.all([fetchCompliance(), fetchStats()])
      premiumToast.success('Refreshed', { description: 'Latest compliance data loaded.', duration: 2000 })
    } finally {
      setRefreshing(false)
    }
  }

  const exportCsv = () => {
    const rows = selected.size ? visible.filter((i) => selected.has(i._id)) : visible
    if (!rows.length) {
      premiumToast.warning('Nothing to export', { description: 'No items match your filters.' })
      return
    }
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const header = ['Name', 'Organization', 'Category', 'Priority', 'Status', 'Due date', 'Owner', 'Recurring']
    const body = rows.map((i) => [
      i.name,
      i.organization,
      catLabel(i.category),
      i.priority,
      effStatus(i),
      fmtDate(i.dueDate),
      i.assignedTo?.fullName || 'Unassigned',
      i.recurring ? i.recurrence || 'Yes' : 'No',
    ])
    const csv = [header, ...body].map((r) => r.map(esc).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `compliance-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
    premiumToast.success('Exported', { description: `${rows.length} items saved as CSV.` })
  }

  /* ---------- EFFECTS ---------- */
  useEffect(() => {
    fetchCompliance()
  }, [fetchCompliance])
  useEffect(() => {
    fetchStats()
  }, [fetchStats])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      if (e.key === '/' && !typing && !drawer) {
        e.preventDefault()
        searchRef.current?.focus()
      }
      if (e.key === 'Escape' && drawer) closeDrawer()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawer, closeDrawer])

  useEffect(() => {
    if (!drawer) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [drawer])

  /* ---------- DERIVED ---------- */
  const visible = useMemo(() => {
    let list = [...items]
    if (category !== 'all') list = list.filter((i) => i.category === category)
    if (priority !== 'all') list = list.filter((i) => i.priority === priority)
    const m = dir === 'asc' ? 1 : -1
    list.sort((a, b) => {
      switch (sort) {
        case 'name':
          return a.name.localeCompare(b.name) * m
        case 'priority':
          return ((PRIORITY_META[a.priority]?.rank ?? 1) - (PRIORITY_META[b.priority]?.rank ?? 1)) * m
        case 'status':
          return effStatus(a).localeCompare(effStatus(b)) * m
        default:
          return (new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()) * m
      }
    })
    return list
  }, [items, category, priority, sort, dir])

  const hasFilters = !!search || tab !== 'all' || category !== 'all' || priority !== 'all'
  const clearFilters = () => {
    setSearch('')
    setTab('all')
    setCategory('all')
    setPriority('all')
    setPage(1)
  }

  const onSort = (k: SortKey) => {
    if (sort === k) setDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSort(k)
      setDir('asc')
    }
  }

  const changeTab = (k: string) => {
    setTab(k)
    if (page !== 1) setPage(1)
  }

  const tabCount = (k: string) => {
    if (statsLoading) return null
    switch (k) {
      case 'all':
        return stats.total
      case 'pending':
        return stats.pending
      case 'in-progress':
        return stats.inProgress
      case 'overdue':
        return stats.overdue
      default:
        return stats.completed
    }
  }

  const allSelected = visible.length > 0 && visible.every((i) => selected.has(i._id))
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(visible.map((i) => i._id)))
  const toggleOne = (id: string) =>
    setSelected((s) => {
      const n = new Set(s)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })

  const completion = stats.total ? Math.round((stats.completed / stats.total) * 100) : 0
  const from = totalItems === 0 ? 0 : (page - 1) * limit + 1
  const to = Math.min(page * limit, totalItems)

  const input =
    'w-full h-9 px-3 bg-background border border-border rounded-md text-sm text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/60 focus:border-primary disabled:opacity-60 disabled:cursor-not-allowed'
  const btnGhost =
    'inline-flex items-center justify-center gap-2 h-9 px-3 rounded-md border border-border bg-background text-sm font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50'

  /* =========================================================
     RENDER
  ========================================================= */

  return (
    <div className="w-full min-w-0 min-h-full bg-background">
      <div className="w-full min-w-0 px-4 py-6 sm:px-6 lg:px-8 space-y-5">
        {/* HEADER */}
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground mb-1">Workspace / Compliance</p>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
              Compliance tracker
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleRefresh} disabled={refreshing} aria-label="Refresh" className={`${btnGhost} w-9 px-0`}>
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={exportCsv} className={btnGhost}>
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">{selected.size ? 'Export selected' : 'Export'}</span>
            </button>
            <button
              onClick={openCreate}
              className="inline-flex items-center justify-center gap-2 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors flex-1 sm:flex-none"
            >
              <Plus className="w-4 h-4" />
              New obligation
            </button>
          </div>
        </header>

        {/* METRICS */}
        <section
          aria-label="Summary"
          className="grid grid-cols-2 lg:grid-cols-5 rounded-lg border border-border bg-card divide-border [&>*]:border-border max-lg:[&>*:nth-child(odd)]:border-r max-lg:[&>*:nth-child(n+3)]:border-t lg:divide-x"
        >
          {[
            { label: 'Total', value: stats.total, tone: 'text-foreground' },
            { label: 'In progress', value: stats.inProgress, tone: 'text-foreground' },
            { label: 'Overdue', value: stats.overdue, tone: stats.overdue ? 'text-red-600 dark:text-red-400' : 'text-foreground' },
            { label: 'Completed', value: stats.completed, tone: 'text-foreground' },
          ].map((m) => (
            <div key={m.label} className="px-4 py-3.5">
              <p className="text-xs text-muted-foreground">{m.label}</p>
              {statsLoading ? (
                <div className="h-7 w-10 mt-1 rounded bg-muted animate-pulse" />
              ) : (
                <p className={`text-2xl font-semibold tabular-nums mt-0.5 ${m.tone}`}>{m.value}</p>
              )}
            </div>
          ))}
          <div className="col-span-2 lg:col-span-1 px-4 py-3.5 max-lg:border-t border-border">
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">Completion</p>
              <p className="text-xs font-medium text-foreground tabular-nums">{statsLoading ? '–' : `${completion}%`}</p>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-muted overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-primary"
                initial={{ width: 0 }}
                animate={{ width: `${completion}%` }}
                transition={{ duration: 0.6, ease: 'easeOut' }}
              />
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              {stats.completed} of {stats.total} obligations closed
            </p>
          </div>
        </section>

        {/* TABS */}
        <nav
          aria-label="Status"
          className="-mx-4 px-4 sm:mx-0 sm:px-0 flex gap-1 overflow-x-auto border-b border-border"
          style={{ scrollbarWidth: 'none' }}
        >
          {TABS.map((t) => {
            const active = tab === t.key
            const count = tabCount(t.key)
            return (
              <button
                key={t.key}
                onClick={() => changeTab(t.key)}
                aria-current={active ? 'page' : undefined}
                className={`relative px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <span className="inline-flex items-center gap-2">
                  {t.label}
                  {count !== null && (
                    <span className="text-xs tabular-nums px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                      {count}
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
              type="text"
              placeholder="Search obligations"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                if (page !== 1) setPage(1)
              }}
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
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Category"
              className={`${input} md:w-40`}
            >
              <option value="all">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {catLabel(c)}
                </option>
              ))}
            </select>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              aria-label="Priority"
              className={`${input} md:w-36`}
            >
              <option value="all">All priorities</option>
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
        {error && (
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-md border border-red-500/30 bg-red-500/5 text-sm text-red-600 dark:text-red-400">
            <span className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="break-words">{error}</span>
            </span>
            <button onClick={fetchCompliance} className="font-medium underline shrink-0">
              Retry
            </button>
          </div>
        )}

        {/* BULK BAR */}
        <AnimatePresence>
          {selected.size > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-md border border-primary/30 bg-primary/5"
            >
              <p className="text-sm text-foreground">
                <span className="font-semibold tabular-nums">{selected.size}</span> selected
              </p>
              <div className="flex items-center gap-2">
                <button onClick={bulkComplete} disabled={bulkBusy} className={`${btnGhost} h-8`}>
                  {bulkBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  Mark completed
                </button>
                <button onClick={() => setSelected(new Set())} className="h-8 px-2 text-sm text-muted-foreground hover:text-foreground">
                  Clear
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* TABLE (md+) */}
        <section className="w-full min-w-0 rounded-lg border border-border bg-card">
          <table className="hidden md:table w-full text-[13px]">
            <thead>
              <tr className="border-b border-border bg-muted/40">
                <th scope="col" className="w-10 pl-4 py-2.5 rounded-tl-lg">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    aria-label="Select all"
                    className="w-4 h-4 rounded border-border accent-[hsl(var(--primary))]"
                  />
                </th>
                <SortHead label="Obligation" k="name" sort={sort} dir={dir} onSort={onSort} />
                <th scope="col" className="hidden xl:table-cell px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">
                  Category
                </th>
                <SortHead label="Priority" k="priority" sort={sort} dir={dir} onSort={onSort} className="hidden lg:table-cell" />
                <SortHead label="Status" k="status" sort={sort} dir={dir} onSort={onSort} />
                <SortHead label="Due" k="dueDate" sort={sort} dir={dir} onSort={onSort} />
                <th scope="col" className="hidden lg:table-cell px-3 py-2.5 text-left text-xs font-medium text-muted-foreground">
                  Owner
                </th>
                <th scope="col" className="w-12 pr-3 py-2.5 rounded-tr-lg">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {loading
                ? Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-b border-border last:border-0">
                    <td colSpan={8} className="px-4 py-3.5">
                      <div className="h-4 rounded bg-muted animate-pulse" style={{ width: `${60 + ((i * 7) % 35)}%` }} />
                    </td>
                  </tr>
                ))
                : visible.map((item, idx) => {
                  const st = effStatus(item)
                  const due = relDue(item)
                  const owner = item.assignedTo?.fullName
                  const isSel = selected.has(item._id)
                  return (
                    <tr
                      key={item._id}
                      onClick={() => openDrawer('view', item._id)}
                      className={`group border-b border-border last:border-0 cursor-pointer transition-colors ${isSel ? 'bg-primary/5' : 'hover:bg-muted/50'
                        }`}
                    >
                      <td className="pl-4 py-3 align-middle" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSel}
                          onChange={() => toggleOne(item._id)}
                          aria-label={`Select ${item.name}`}
                          className="w-4 h-4 rounded border-border accent-[hsl(var(--primary))]"
                        />
                      </td>
                      <td className="px-3 py-3 align-middle max-w-[320px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium text-foreground truncate">{item.name}</span>
                          {item.recurring && (
                            <Repeat className="w-3 h-3 text-muted-foreground shrink-0" aria-label="Recurring" />
                          )}
                        </div>
                        {item.organization && (
                          <p className="text-xs text-muted-foreground truncate mt-0.5">{item.organization}</p>
                        )}
                      </td>
                      <td className="hidden xl:table-cell px-3 py-3 align-middle text-muted-foreground">
                        {catLabel(item.category)}
                      </td>
                      <td className="hidden lg:table-cell px-3 py-3 align-middle">
                        <PriorityMark priority={item.priority} />
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <StatusBadge status={st} />
                      </td>
                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <p className="text-foreground tabular-nums">{fmtDate(item.dueDate)}</p>
                        <p className={`text-xs mt-0.5 ${due.tone}`}>{due.text}</p>
                      </td>
                      <td className="hidden lg:table-cell px-3 py-3 align-middle">
                        <div className="flex items-center gap-2 min-w-0">
                          <Avatar name={owner} />
                          <span className={`truncate max-w-[140px] ${owner ? 'text-foreground' : 'text-muted-foreground'}`}>
                            {owner || 'Unassigned'}
                          </span>
                        </div>
                      </td>
                      <td className="pr-3 py-3 align-middle">
                        <RowMenu
                          item={item}
                          up={visible.length > 4 && idx >= visible.length - 3}
                          onView={() => openDrawer('view', item._id)}
                          onEdit={() => openDrawer('edit', item._id)}
                          onComplete={() => updateStatus(item._id, 'completed')}
                          onDelete={() => deleteCompliance(item._id)}
                        />
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>

          {/* LIST (mobile) */}
          <ul className="md:hidden divide-y divide-border">
            {loading
              ? Array.from({ length: 5 }).map((_, i) => (
                <li key={i} className="p-4">
                  <div className="h-4 w-2/3 rounded bg-muted animate-pulse mb-2" />
                  <div className="h-3 w-1/3 rounded bg-muted animate-pulse" />
                </li>
              ))
              : visible.map((item, idx) => {
                const st = effStatus(item)
                const due = relDue(item)
                const owner = item.assignedTo?.fullName
                return (
                  <li
                    key={item._id}
                    onClick={() => openDrawer('view', item._id)}
                    className="flex items-start gap-3 p-4 active:bg-muted/60"
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(item._id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleOne(item._id)}
                      aria-label={`Select ${item.name}`}
                      className="w-4 h-4 mt-1 rounded border-border accent-[hsl(var(--primary))] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground leading-snug">{item.name}</p>
                      {item.organization && (
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">{item.organization}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-2.5">
                        <StatusBadge status={st} />
                        <PriorityMark priority={item.priority} />
                      </div>
                      <div className="flex items-center justify-between gap-3 mt-2.5 text-xs">
                        <span className="text-foreground tabular-nums">
                          {fmtDate(item.dueDate)} <span className={`ml-1 ${due.tone}`}>{due.text}</span>
                        </span>
                        <span className="flex items-center gap-1.5 text-muted-foreground min-w-0">
                          <Avatar name={owner} />
                          <span className="truncate max-w-[90px]">{owner || 'Unassigned'}</span>
                        </span>
                      </div>
                    </div>
                    <RowMenu
                      item={item}
                      up={visible.length > 4 && idx >= visible.length - 2}
                      onView={() => openDrawer('view', item._id)}
                      onEdit={() => openDrawer('edit', item._id)}
                      onComplete={() => updateStatus(item._id, 'completed')}
                      onDelete={() => deleteCompliance(item._id)}
                    />
                  </li>
                )
              })}
          </ul>

          {/* EMPTY */}
          {!loading && visible.length === 0 && !error && (
            <div className="py-16 px-4 text-center">
              <div className="w-10 h-10 mx-auto mb-3 rounded-full bg-muted flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">
                {hasFilters ? 'No obligations match these filters' : 'No obligations yet'}
              </h3>
              <p className="text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
                {hasFilters
                  ? 'Reset the filters or change your search.'
                  : 'Add your first filing, licence or renewal to start tracking deadlines.'}
              </p>
              <div className="mt-4">
                {hasFilters ? (
                  <button onClick={clearFilters} className={btnGhost}>
                    Reset filters
                  </button>
                ) : (
                  <button
                    onClick={openCreate}
                    className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
                  >
                    <Plus className="w-4 h-4" /> New obligation
                  </button>
                )}
              </div>
            </div>
          )}

          {/* FOOTER */}
          {!loading && totalItems > 0 && (
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-border rounded-b-lg bg-muted/20">
              <p className="text-xs sm:text-sm text-muted-foreground tabular-nums">
                {from}–{to} of {totalItems}
              </p>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground tabular-nums mr-1">
                  Page {page} of {totalPages}
                </span>
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((c) => Math.max(1, c - 1))}
                  aria-label="Previous page"
                  className={`${btnGhost} w-8 h-8 px-0`}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((c) => Math.min(totalPages, c + 1))}
                  aria-label="Next page"
                  className={`${btnGhost} w-8 h-8 px-0`}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* DRAWER */}
      <AnimatePresence>
        {drawer && (
          <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/40"
              onClick={closeDrawer}
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'tween', duration: 0.22, ease: 'easeOut' }}
              className="absolute right-0 top-0 bottom-0 w-full sm:w-[520px] bg-card border-l border-border shadow-2xl flex flex-col"
            >
              {/* head */}
              <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-border">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground mb-1">
                    {mode === 'create' ? 'New obligation' : mode === 'edit' ? 'Editing' : 'Obligation'}
                  </p>
                  <h2 className="text-lg font-semibold text-foreground leading-snug break-words">
                    {mode === 'create' ? 'Add compliance item' : selectedItem?.name || form.name || 'Loading…'}
                  </h2>
                  {mode === 'view' && selectedItem && (
                    <div className="flex items-center gap-3 mt-2.5">
                      <StatusBadge status={effStatus(selectedItem)} />
                      <span className={`text-xs ${relDue(selectedItem).tone}`}>{relDue(selectedItem).text}</span>
                    </div>
                  )}
                </div>
                <button
                  onClick={closeDrawer}
                  aria-label="Close"
                  className="w-8 h-8 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* body */}
              <div className="flex-1 overflow-y-auto px-5 py-5">
                {formLoading && !selectedItem && mode !== 'create' ? (
                  <div className="py-16 flex justify-center">
                    <Loader2 className="w-6 h-6 animate-spin text-primary" />
                  </div>
                ) : mode === 'view' && selectedItem ? (
                  <div className="space-y-6">
                    {selectedItem.description && (
                      <div>
                        <h3 className="text-xs font-medium text-muted-foreground mb-1.5">Description</h3>
                        <p className="text-sm text-foreground whitespace-pre-wrap">{selectedItem.description}</p>
                      </div>
                    )}
                    <dl className="rounded-lg border border-border divide-y divide-border text-sm">
                      {[
                        ['Organization', selectedItem.organization || '-'],
                        ['Category', catLabel(selectedItem.category)],
                        ['Priority', null],
                        ['Due date', fmtDate(selectedItem.dueDate)],
                        ['Owner', selectedItem.assignedTo?.fullName || 'Unassigned'],
                        [
                          'Recurrence',
                          selectedItem.recurring ? catLabel(selectedItem.recurrence || 'Recurring') : 'One-time',
                        ],
                        ['Documents', String(selectedItem.relatedDocuments || 0)],
                        ['Created', fmtDate(selectedItem.createdAt)],
                        ...(selectedItem.completedAt ? [['Completed', fmtDate(selectedItem.completedAt)]] : []),
                      ].map(([k, v]) => (
                        <div key={k as string} className="flex items-center justify-between gap-4 px-4 py-2.5">
                          <dt className="text-muted-foreground">{k}</dt>
                          <dd className="text-foreground text-right">
                            {k === 'Priority' ? <PriorityMark priority={selectedItem.priority} /> : v}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {formError && (
                      <div className="flex items-start gap-2 px-3 py-2.5 rounded-md border border-red-500/30 bg-red-500/5 text-sm text-red-600 dark:text-red-400">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="break-words">{formError}</span>
                      </div>
                    )}

                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1.5">Name *</label>
                      <input
                        type="text"
                        value={form.name}
                        onChange={(e) => setForm((c) => ({ ...c, name: e.target.value }))}
                        placeholder="Annual ROC filing"
                        className={input}
                        autoFocus={mode === 'create'}
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1.5">Organization</label>
                      <input
                        type="text"
                        value={form.organization}
                        onChange={(e) => setForm((c) => ({ ...c, organization: e.target.value }))}
                        placeholder="NyayMitra Technologies Pvt Ltd"
                        className={input}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-1.5">Category</label>
                        <select
                          value={form.category}
                          onChange={(e) => setForm((c) => ({ ...c, category: e.target.value }))}
                          className={input}
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {catLabel(c)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-foreground mb-1.5">Due date *</label>
                        <input
                          type="date"
                          value={form.dueDate}
                          onChange={(e) => setForm((c) => ({ ...c, dueDate: e.target.value }))}
                          className={input}
                        />
                      </div>
                    </div>

                    <div>
                      <span className="block text-sm font-medium text-foreground mb-1.5">Priority</span>
                      <div className="grid grid-cols-3 rounded-md border border-border p-0.5 bg-muted/40">
                        {(['low', 'medium', 'high'] as Priority[]).map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setForm((c) => ({ ...c, priority: p }))}
                            className={`h-8 rounded text-sm font-medium transition-colors ${form.priority === p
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
                      <label className="block text-sm font-medium text-foreground mb-1.5">Owner</label>
                      <input
                        type="text"
                        value={form.assignedTo}
                        onChange={(e) => setForm((c) => ({ ...c, assignedTo: e.target.value }))}
                        placeholder="Workspace member ID"
                        className={input}
                      />
                      <p className="text-xs text-muted-foreground mt-1.5">Enter the AuthUser ID of a workspace member.</p>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-foreground mb-1.5">Description</label>
                      <textarea
                        rows={4}
                        value={form.description}
                        onChange={(e) => setForm((c) => ({ ...c, description: e.target.value }))}
                        placeholder="What needs to be filed, and any notes for the owner"
                        className={`${input} h-auto py-2 resize-none`}
                      />
                    </div>

                    <div className="rounded-lg border border-border p-4 space-y-3">
                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.recurring}
                          onChange={(e) =>
                            setForm((c) => ({
                              ...c,
                              recurring: e.target.checked,
                              recurrence: e.target.checked ? c.recurrence : '',
                            }))
                          }
                          className="w-4 h-4 rounded border-border accent-[hsl(var(--primary))]"
                        />
                        <span className="text-sm font-medium text-foreground">Repeats</span>
                      </label>
                      {form.recurring && (
                        <select
                          value={form.recurrence}
                          onChange={(e) => setForm((c) => ({ ...c, recurrence: e.target.value }))}
                          className={input}
                          aria-label="Recurrence"
                        >
                          <option value="">Select frequency</option>
                          <option value="monthly">Monthly</option>
                          <option value="quarterly">Quarterly</option>
                          <option value="half-yearly">Half-yearly</option>
                          <option value="yearly">Yearly</option>
                          <option value="custom">Custom</option>
                        </select>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* foot */}
              <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-border bg-card">
                {mode === 'view' && selectedItem ? (
                  <>
                    <button
                      onClick={() => deleteCompliance(selectedItem._id)}
                      className="h-9 px-3 inline-flex items-center gap-2 rounded-md text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span className="hidden sm:inline">Delete</span>
                    </button>
                    <div className="flex items-center gap-2">
                      {selectedItem.status === 'pending' && (
                        <button
                          onClick={() => updateStatus(selectedItem._id, 'in-progress')}
                          disabled={busyId === selectedItem._id}
                          className={btnGhost}
                        >
                          Start work
                        </button>
                      )}
                      {selectedItem.status !== 'completed' && (
                        <button
                          onClick={() => updateStatus(selectedItem._id, 'completed')}
                          disabled={busyId === selectedItem._id}
                          className={btnGhost}
                        >
                          {busyId === selectedItem._id && <Loader2 className="w-4 h-4 animate-spin" />}
                          Mark completed
                        </button>
                      )}
                      <button
                        onClick={() => setMode('edit')}
                        className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
                      >
                        <Pencil className="w-4 h-4" /> Edit
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <button onClick={closeDrawer} className={btnGhost}>
                      Cancel
                    </button>
                    <button
                      onClick={mode === 'create' ? createCompliance : updateCompliance}
                      disabled={formLoading}
                      className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50"
                    >
                      {formLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                      {mode === 'create' ? 'Create item' : 'Save changes'}
                    </button>
                  </>
                )}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}