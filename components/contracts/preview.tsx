// components/contracts/preview.tsx
"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
    Download, ExternalLink, FileImage, FileText, Loader2, Maximize2, RefreshCw, ShieldCheck, ZoomIn, ZoomOut,
} from "lucide-react"

import { contractService, type Contract } from "@/lib/services/contract.service"

/* -------------------------------------------------------------------------- */
/* Sources                                                                     */
/* -------------------------------------------------------------------------- */

type FinalFileType = "pdf" | "docx" | "signedPdf"

type SupportingDoc = {
    _id: string
    name?: string
    originalName?: string
    fileName?: string
    mimeType?: string
    size?: number
    fileSize?: number
}

export type PreviewSource = {
    id: string
    label: string
    sub: string
    kind: "final" | "supporting"
    fileTypes?: FinalFileType[]
    docId?: string
    mime?: string
}

const present = (v: unknown) => (typeof v === "string" ? v.length > 0 : !!v)

const docName = (d: SupportingDoc) => d.originalName || d.fileName || d.name || "Untitled document"

/** Word files can't be rendered by the browser, so we only offer preview for PDFs and images. */
export const isPreviewableMime = (mime?: string) =>
    !mime || mime === "application/pdf" || mime.startsWith("image/")

export function buildPreviewSources(contract: Contract): PreviewSource[] {
    const c = contract as unknown as Record<string, unknown>
    const out: PreviewSource[] = []
    if (present(c.signedDocument)) {
        out.push({ id: "final-signed", label: "Signed contract", sub: "Final executed copy", kind: "final", fileTypes: ["signedPdf"] })
    }
    if (present(c.currentDocument)) {
        out.push({ id: "final-current", label: "Contract document", sub: "Current version", kind: "final", fileTypes: ["pdf", "docx"] })
    }
    const docs = Array.isArray(c.supportingDocuments) ? (c.supportingDocuments as SupportingDoc[]) : []
    docs.forEach((d) => {
        out.push({
            id: `doc-${d._id}`, label: docName(d), sub: d.mimeType ? d.mimeType.replace("application/", "").replace("image/", "") : "Supporting document",
            kind: "supporting", docId: d._id, mime: d.mimeType,
        })
    })
    return out
}

/* -------------------------------------------------------------------------- */
/* File loading (signed R2 URL -> blob -> object URL)                          */
/* -------------------------------------------------------------------------- */

type Loaded = { objectUrl: string; mime: string; name: string }

function sniffMime(bytes: Uint8Array, header: string, hint?: string): string {
    const is = (...sig: number[]) => sig.every((b, i) => bytes[i] === b)
    if (is(0x25, 0x50, 0x44, 0x46)) return "application/pdf"
    if (is(0x89, 0x50, 0x4e, 0x47)) return "image/png"
    if (is(0xff, 0xd8, 0xff)) return "image/jpeg"
    if (is(0x47, 0x49, 0x46)) return "image/gif"
    if (is(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45) return "image/webp"
    if (is(0x50, 0x4b)) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    const h = header.split(";")[0].trim()
    if (h && h !== "application/octet-stream" && h !== "binary/octet-stream") return h
    return hint || "application/octet-stream"
}

async function loadSource(contract: Contract, src: PreviewSource): Promise<Loaded> {
    let url: string | undefined
    let lastError: unknown = null

    if (src.kind === "supporting") {
        const r = await contractService.getSupportingDocumentUrl(contract._id, src.docId!)
        url = r?.url
    } else {
        for (const ft of src.fileTypes ?? []) {
            try {
                const r = await contractService.getFinalFileUrl(contract._id, ft)
                if (r?.url) { url = r.url; break }
            } catch (e) { lastError = e }
        }
    }

    if (!url) throw (lastError instanceof Error ? lastError : new Error("This document isn't available yet."))

    const res = await fetch(url, { method: "GET", credentials: "omit", mode: "cors" })
    if (!res.ok) throw new Error(`Couldn't open the file (${res.status}).`)

    const buf = await res.arrayBuffer()
    const mime = sniffMime(new Uint8Array(buf.slice(0, 16)), res.headers.get("content-type") ?? "", src.mime)
    const objectUrl = URL.createObjectURL(new Blob([buf], { type: mime }))
    return { objectUrl, mime, name: src.label }
}

const extFor = (mime: string) =>
    mime === "application/pdf" ? "pdf" : mime.startsWith("image/") ? mime.split("/")[1].replace("jpeg", "jpg") : mime.includes("wordprocessingml") ? "docx" : "bin"

/* -------------------------------------------------------------------------- */
/* Viewer                                                                      */
/* -------------------------------------------------------------------------- */

export function ContractPreview({ contract, activeId, onChange }: {
    contract: Contract
    activeId: string | null
    onChange: (id: string) => void
}) {
    const sources = useMemo(() => buildPreviewSources(contract), [contract])
    const current = sources.find((s) => s.id === activeId) ?? sources[0] ?? null

    const [loaded, setLoaded] = useState<Loaded | null>(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [zoom, setZoom] = useState(100)
    const [nonce, setNonce] = useState(0)
    const frameRef = useRef<HTMLDivElement | null>(null)

    const sourceKey = current?.id ?? ""

    useEffect(() => {
        if (!current) return
        let cancelled = false
        let created: string | null = null
        setLoading(true); setError(null); setLoaded(null); setZoom(100)

        loadSource(contract, current)
            .then((l) => {
                created = l.objectUrl
                if (cancelled) { URL.revokeObjectURL(l.objectUrl); return }
                setLoaded(l)
            })
            .catch((e) => {
                if (cancelled) return
                console.error("Preview failed:", e)
                setError(e instanceof Error ? e.message : "Couldn't load this document.")
            })
            .finally(() => { if (!cancelled) setLoading(false) })

        return () => {
            cancelled = true
            if (created) URL.revokeObjectURL(created)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [contract._id, sourceKey, nonce])

    const download = useCallback(() => {
        if (!loaded) return
        const a = document.createElement("a")
        a.href = loaded.objectUrl
        a.download = `${loaded.name.replace(/\.[^.]+$/, "")}.${extFor(loaded.mime)}`
        document.body.appendChild(a); a.click(); a.remove()
    }, [loaded])

    if (sources.length === 0) {
        return (
            <section className="rounded-2xl border border-dashed border-zinc-800 px-6 py-16 text-center">
                <FileText className="mx-auto size-7 text-zinc-600" />
                <p className="mt-3 text-sm font-medium text-zinc-300">No document attached yet</p>
                <p className="mt-1 text-sm text-zinc-500">Upload a file from the Documents tab and it will be viewable here.</p>
            </section>
        )
    }

    const isPdf = loaded?.mime === "application/pdf"
    const isImage = !!loaded?.mime.startsWith("image/")

    return (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
            {/* Source list */}
            <nav aria-label="Documents" className="flex gap-2 overflow-x-auto lg:flex-col lg:overflow-visible">
                {sources.map((s) => {
                    const on = s.id === current?.id
                    const Icon = s.mime?.startsWith("image/") ? FileImage : FileText
                    return (
                        <button key={s.id} onClick={() => onChange(s.id)} aria-current={on}
                            className={`flex min-w-[200px] items-center gap-3 rounded-xl border px-3 py-3 text-left transition lg:min-w-0 ${on ? "border-yellow-400/50 bg-yellow-400/5" : "border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900/50"}`}>
                            <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${on ? "bg-yellow-400 text-black" : "bg-zinc-900 text-zinc-400"}`}><Icon className="size-4" /></span>
                            <span className="min-w-0">
                                <span className={`block truncate text-sm font-medium ${on ? "text-white" : "text-zinc-200"}`}>{s.label}</span>
                                <span className="block truncate text-xs text-zinc-500">{s.sub}</span>
                            </span>
                        </button>
                    )
                })}
            </nav>

            {/* Viewer */}
            <section className="min-w-0 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-2 text-sm">
                        <ShieldCheck className="size-4 shrink-0 text-yellow-400" />
                        <span className="truncate font-medium text-white">{current?.label}</span>
                    </div>
                    <div className="flex items-center gap-1">
                        {isImage && (<>
                            <button onClick={() => setZoom((z) => Math.max(25, z - 25))} aria-label="Zoom out" className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-900 hover:text-white"><ZoomOut className="size-4" /></button>
                            <button onClick={() => setZoom(100)} className="min-w-12 rounded-lg px-1 py-2 text-xs tabular-nums text-zinc-300 hover:bg-zinc-900">{zoom}%</button>
                            <button onClick={() => setZoom((z) => Math.min(300, z + 25))} aria-label="Zoom in" className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-900 hover:text-white"><ZoomIn className="size-4" /></button>
                            <span className="mx-1 h-4 w-px bg-zinc-800" />
                        </>)}
                        <button onClick={() => setNonce((n) => n + 1)} disabled={loading} aria-label="Reload" title="Reload"
                            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-900 hover:text-white disabled:opacity-40"><RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /></button>
                        <button onClick={() => loaded && window.open(loaded.objectUrl, "_blank", "noopener")} disabled={!loaded} aria-label="Open in new tab" title="Open in new tab"
                            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-900 hover:text-white disabled:opacity-40"><ExternalLink className="size-4" /></button>
                        <button onClick={() => frameRef.current?.requestFullscreen?.()} disabled={!loaded} aria-label="Full screen" title="Full screen"
                            className="rounded-lg p-2 text-zinc-400 hover:bg-zinc-900 hover:text-white disabled:opacity-40"><Maximize2 className="size-4" /></button>
                        <button onClick={download} disabled={!loaded}
                            className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-900 hover:text-white disabled:opacity-40">
                            <Download className="size-3.5" />Download
                        </button>
                    </div>
                </div>

                <div ref={frameRef} className="relative h-[78vh] min-h-[480px] bg-zinc-900/40">
                    {loading && (
                        <div className="absolute inset-0 grid place-items-center">
                            <div className="flex items-center gap-3 text-sm text-zinc-400"><Loader2 className="size-4 animate-spin text-yellow-400" />Opening document…</div>
                        </div>
                    )}

                    {error && !loading && (
                        <div className="absolute inset-0 grid place-items-center p-6 text-center">
                            <div className="max-w-sm">
                                <p className="text-sm font-medium text-white">We couldn&apos;t open this document</p>
                                <p className="mt-1 text-sm text-zinc-400">{error}</p>
                                <p className="mt-2 text-xs text-zinc-600">If this keeps happening, the storage bucket may not allow this site to read files (CORS).</p>
                                <button onClick={() => setNonce((n) => n + 1)} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-4 py-2 text-sm font-semibold text-black hover:bg-yellow-300"><RefreshCw className="size-4" />Try again</button>
                            </div>
                        </div>
                    )}

                    {loaded && isPdf && (
                        <iframe key={loaded.objectUrl} src={`${loaded.objectUrl}#view=FitH`} title={loaded.name} className="size-full border-0 bg-white" />
                    )}

                    {loaded && isImage && (
                        <div className="size-full overflow-auto p-4">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={loaded.objectUrl} alt={loaded.name} style={{ width: `${zoom}%`, maxWidth: zoom <= 100 ? "100%" : "none" }}
                                className="mx-auto h-auto rounded-lg shadow-2xl" draggable={false} />
                        </div>
                    )}

                    {loaded && !isPdf && !isImage && (
                        <div className="absolute inset-0 grid place-items-center p-6 text-center">
                            <div className="max-w-sm">
                                <FileText className="mx-auto size-8 text-zinc-600" />
                                <p className="mt-3 text-sm font-medium text-white">This file type can&apos;t be previewed</p>
                                <p className="mt-1 text-sm text-zinc-400">Word documents open best in Word. Download it to view or edit.</p>
                                <button onClick={download} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-4 py-2 text-sm font-semibold text-black hover:bg-yellow-300"><Download className="size-4" />Download file</button>
                            </div>
                        </div>
                    )}
                </div>
            </section>
        </div>
    )
}