import { Sidebar } from '@/components/layout/Sidebar'
import { TopBar } from '@/components/layout/TopBar'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="flex h-dvh w-full min-w-0 overflow-hidden bg-background">

      {/* Sidebar */}
      <Sidebar />

      {/* Main Content */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">

        {/* Top Bar */}
        <div className="relative z-30 shrink-0">
          <TopBar />
        </div>

        {/* Primary Scrollable Content */}
        <main
          id="dashboard-content"
          className="relative min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain"
        >
          {children}
        </main>

      </div>
    </div>
  )
}