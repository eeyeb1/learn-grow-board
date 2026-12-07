import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function AdminPage({ title, description, actions, children }: { title: string; description?: string; actions?: ReactNode; children: ReactNode }) {
  return <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
      <div><h1 className="text-xl font-semibold tracking-tight">{title}</h1>{description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}</div>
      {actions}
    </div>
    <div className="mt-5">{children}</div>
  </main>;
}

export function AdminState({ loading, error, onRetry }: { loading?: boolean; error?: unknown; onRetry?: () => void }) {
  if (loading) return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>;
  if (error) return <div><p role="alert" className="text-sm text-destructive">This information could not be loaded.</p>{onRetry && <Button size="sm" variant="outline" className="mt-2" onClick={onRetry}>Try again</Button>}</div>;
  return null;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return <div className="rounded-md border border-border bg-card p-3"><p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>{hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}</div>;
}

export function UrgencyBadge({ urgency }: { urgency: string }) {
  const cls = urgency === 'urgent' ? 'bg-destructive text-destructive-foreground' : urgency === 'high' ? 'bg-destructive/10 text-destructive border border-destructive/30' : 'bg-muted text-muted-foreground';
  return <span className={`inline-flex rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${cls}`}>{urgency}</span>;
}
