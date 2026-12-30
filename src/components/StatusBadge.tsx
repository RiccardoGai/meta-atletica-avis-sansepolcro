import type { displayStatus } from '@/lib/post-rules'

const STATUS: Record<ReturnType<typeof displayStatus>, { label: string; color: string }> = {
  draft: { label: 'Bozza', color: 'border-status-draft' },
  approved: { label: 'Approvato', color: 'border-status-approved' },
  publishing: { label: 'In pubblicazione', color: 'border-status-publishing' },
  published: { label: 'Pubblicato', color: 'border-status-published' },
  late: { label: 'In ritardo', color: 'border-status-late' },
  error: { label: 'Errore', color: 'border-status-error' },
}

/** The status is always written: the colour only helps. */
export function StatusBadge({ status }: { status: keyof typeof STATUS }) {
  return (
    <span className={`inline-block border-l-4 pl-2 text-[13px] font-semibold text-heading ${STATUS[status].color}`}>
      {STATUS[status].label}
    </span>
  )
}
