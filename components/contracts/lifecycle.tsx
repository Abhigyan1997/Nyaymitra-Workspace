// components/contracts/lifecycle.tsx
"use client"

import { Check } from "lucide-react"

import {
    HEALTH_STYLE,
    STAGES,
    stageIndex,
    stageOf,
    type Assessment,
    type StageKey,
} from "@/lib/contract-lifecycle"

/* -------------------------------------------------------------------------- */
/* Stepper: where a single contract sits in its lifecycle                      */
/* -------------------------------------------------------------------------- */

export function LifecycleStepper({
    status,
    compact = false,
}: {
    status: string
    compact?: boolean
}) {
    const current = stageIndex(status)
    const closed = stageOf(status) === "closed"
    // Closed is a destination, not a step you work through: show it only when reached.
    const steps = closed ? STAGES : STAGES.filter((s) => s.key !== "closed")

    return (
        <ol className="flex w-full items-start" aria-label="Contract lifecycle">
            {steps.map((s, i) => {
                const done = i < current
                const now = i === current
                const last = i === steps.length - 1
                return (
                    <li key={s.key} className={`relative flex min-w-0 flex-1 flex-col ${last ? "flex-none" : ""}`}
                        aria-current={now ? "step" : undefined}>
                        <div className="flex items-center">
                            <span
                                className={[
                                    "grid shrink-0 place-items-center rounded-full border text-[10px] font-semibold transition",
                                    compact ? "size-5" : "size-7",
                                    now && !closed ? "border-yellow-400 bg-yellow-400 text-black shadow-[0_0_0_4px_rgba(250,204,21,0.15)]"
                                        : now && closed ? "border-zinc-500 bg-zinc-700 text-white"
                                            : done ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                                                : "border-zinc-700 bg-zinc-900 text-zinc-500",
                                ].join(" ")}
                            >
                                {done ? <Check className={compact ? "size-3" : "size-3.5"} /> : i + 1}
                            </span>
                            {!last && (
                                <span className={`mx-1.5 h-px flex-1 ${done ? "bg-emerald-500/40" : "bg-zinc-800"}`} />
                            )}
                        </div>
                        <span className={`mt-2 truncate pr-2 ${compact ? "text-[10px]" : "text-xs"} ${now ? "font-semibold text-white" : done ? "text-zinc-400" : "text-zinc-600"}`}>
                            {s.label}
                        </span>
                    </li>
                )
            })}
        </ol>
    )
}

/* -------------------------------------------------------------------------- */
/* Health                                                                      */
/* -------------------------------------------------------------------------- */

export function HealthRing({ assessment, size = 72 }: { assessment: Assessment; size?: number }) {
    const st = HEALTH_STYLE[assessment.level]
    const r = (size - 8) / 2
    const c = 2 * Math.PI * r
    const pct = assessment.level === "closed" ? 0 : assessment.score
    return (
        <div className="relative shrink-0" style={{ width: size, height: size }}
            role="img" aria-label={`Contract health ${assessment.score} out of 100, ${st.label}`}>
            <svg width={size} height={size} className="-rotate-90">
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#27272a" strokeWidth={5} />
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={st.ring} strokeWidth={5}
                    strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - (c * pct) / 100}
                    style={{ transition: "stroke-dashoffset .6s ease" }} />
            </svg>
            <span className="absolute inset-0 grid place-items-center text-sm font-semibold tabular-nums text-white">
                {assessment.level === "closed" ? "—" : assessment.score}
            </span>
        </div>
    )
}

export function HealthBadge({ assessment }: { assessment: Assessment }) {
    const st = HEALTH_STYLE[assessment.level]
    return (
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${st.bg} ${st.text}`}
            title={assessment.reasons.join(". ") || st.label}>
            <span className={`size-1.5 rounded-full ${st.dot}`} />
            {st.label}
        </span>
    )
}

/* -------------------------------------------------------------------------- */
/* Pipeline strip: portfolio-level view, each stage is a filter                */
/* -------------------------------------------------------------------------- */

export function PipelineStrip({
    data,
    active,
    onSelect,
}: {
    data: Record<StageKey, { count: number; value: string }>
    active: StageKey | null
    onSelect: (k: StageKey | null) => void
}) {
    const total = Math.max(1, Object.values(data).reduce((s, d) => s + d.count, 0))
    return (
        <section aria-label="Lifecycle pipeline" className="rounded-2xl border border-zinc-800 bg-zinc-950 p-4">
            <div className="flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold text-white">Lifecycle pipeline</h2>
                {active && (
                    <button onClick={() => onSelect(null)} className="text-xs text-zinc-400 hover:text-white">Show all stages</button>
                )}
            </div>

            <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-zinc-900" aria-hidden>
                {STAGES.map((s) => (
                    <span key={s.key}
                        className={s.key === "active" ? "bg-emerald-400/80" : s.key === "closed" ? "bg-zinc-600" : "bg-yellow-400/70"}
                        style={{ width: `${(data[s.key].count / total) * 100}%`, opacity: active && active !== s.key ? 0.25 : 1 }} />
                ))}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
                {STAGES.map((s) => {
                    const d = data[s.key]
                    const on = active === s.key
                    return (
                        <button key={s.key} onClick={() => onSelect(on ? null : s.key)} aria-pressed={on}
                            title={s.hint}
                            className={`rounded-xl border px-3 py-2.5 text-left transition ${on ? "border-yellow-400/60 bg-yellow-400/5" : "border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900/60"}`}>
                            <div className="flex items-baseline justify-between gap-2">
                                <span className="text-xs text-zinc-400">{s.label}</span>
                                <span className={`text-lg font-semibold tabular-nums ${d.count ? "text-white" : "text-zinc-700"}`}>{d.count}</span>
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-zinc-500">{d.count ? d.value : "Empty"}</div>
                        </button>
                    )
                })}
            </div>
        </section>
    )
}


/* -------------------------------------------------------------------------- */
/* Pills                                                                       */
/* -------------------------------------------------------------------------- */

const PILL = "inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset"

/** Contract status, coloured by lifecycle stage. */
export function StatusPill({ status }: { status: string }) {
    const stage = stageOf(status)
    const tone =
        stage === "active" ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/25"
            : stage === "closed" ? "bg-zinc-800/60 text-zinc-300 ring-zinc-700"
                : stage === "signature" || stage === "approval" ? "bg-sky-500/10 text-sky-300 ring-sky-500/25"
                    : "bg-yellow-400/10 text-yellow-300 ring-yellow-400/25"
    return (
        <span className={`${PILL} ${tone}`}>
            <span className="size-1.5 rounded-full bg-current" />
            {status}
        </span>
    )
}

export function PriorityPill({ priority }: { priority?: string | null }) {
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
                    <span key={i} className={`w-[3px] rounded-sm bg-current ${i <= bars ? "" : "opacity-20"}`} style={{ height: 4 + i * 2 }} />
                ))}
            </span>
            {raw ? `${raw} priority` : "No priority"}
        </span>
    )
}