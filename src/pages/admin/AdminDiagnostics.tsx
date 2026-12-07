import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { AdminPage, AdminState } from '@/components/admin/AdminPage';
import { PUBLIC_VIEW_KEY } from '@/components/admin/AdminEntryRedirect';

type D = { checked_at: string; admins: number; moderators: number; companies_without_admin: number; stale_pending_companies: number; stale_hour_reviews: number; placements_without_supervisor: number; pending_email_challenges: number; db_ms: number };

function Row({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return <li className="flex items-start gap-2 px-3 py-2 text-sm">{ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-primary" /> : <AlertTriangle className="mt-0.5 h-4 w-4 text-destructive" />}<span className="flex-1"><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{detail}</span></span></li>;
}

export default function AdminDiagnostics() {
  const q = useQuery({ queryKey: ['admin-diagnostics'], queryFn: async () => { const t = performance.now(); const { data, error } = await supabase.rpc('admin_diagnostics'); if (error) throw error; return { ...(data as unknown as D), rtt: Math.round(performance.now() - t) }; } });
  const d = q.data;
  const preview = (to: string) => () => { sessionStorage.setItem(PUBLIC_VIEW_KEY, '1'); window.open(to, '_blank'); };
  return <AdminPage title="Testing & diagnostics" description="Checks run live against the backend when this page loads. No impersonation or role switching is available." actions={<Button size="sm" variant="outline" onClick={() => void q.refetch()} disabled={q.isFetching}>Re-run checks</Button>}>
    <AdminState loading={q.isLoading} error={q.error} onRetry={() => void q.refetch()} />
    {d && <div className="grid gap-6 lg:grid-cols-2">
      <section><h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Health · checked {new Date(d.checked_at).toLocaleTimeString()}</h2>
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          <Row ok label="Database reachable" detail={`Round trip ${d.rtt} ms from this browser; query time ${d.db_ms} ms.`} />
          <Row ok={d.admins > 0} label="Platform administrators" detail={`${d.admins} administrator(s), ${d.moderators} moderator(s).`} />
          <Row ok={d.moderators > 0} label="Moderator coverage" detail={d.moderators ? 'Reference and portfolio reports can be shared out.' : 'No moderator assigned; administrators handle every report.'} />
          <Row ok={d.companies_without_admin === 0} label="Verified companies with an administrator" detail={`${d.companies_without_admin} verified compan${d.companies_without_admin === 1 ? 'y has' : 'ies have'} no approved administrator.`} />
        </ul>
        <h2 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Workflow checks</h2>
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          <Row ok={d.stale_pending_companies === 0} label="Company verification backlog" detail={`${d.stale_pending_companies} submission(s) waiting over 7 days.`} />
          <Row ok={d.stale_hour_reviews === 0} label="Hour review backlog" detail={`${d.stale_hour_reviews} hour entr${d.stale_hour_reviews === 1 ? 'y' : 'ies'} pending over 14 days.`} />
          <Row ok={d.placements_without_supervisor === 0} label="Placements with supervisors" detail={`${d.placements_without_supervisor} upcoming/active placement(s) without an assigned supervisor.`} />
          <Row ok label="Work-email checks in progress" detail={`${d.pending_email_challenges} unexpired, unused verification link(s).`} />
        </ul>
      </section>
      <section><h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Integrations</h2>
        <ul className="divide-y divide-border rounded-md border border-border bg-card text-sm">
          <li className="px-3 py-2"><span className="font-medium">Email delivery</span><span className="block text-xs text-muted-foreground">No email sender is configured, so there is no delivery log to show. Notices are delivered in-app; work-email verification stays closed until a sender is set up.</span></li>
          <li className="px-3 py-2"><span className="font-medium">Application errors</span><span className="block text-xs text-muted-foreground">The app does not store client error logs in the database, so none are listed here. Visitor errors on the published site appear in the project analytics.</span></li>
        </ul>
        <h2 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Preview experiences (opens a new tab as you)</h2>
        <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={preview('/')}>Public homepage</Button><Button size="sm" variant="outline" onClick={preview('/jobs')}>Seeker job search</Button><Button size="sm" variant="outline" onClick={preview('/employer/sign-in')}>Employer sign-in</Button><Button size="sm" variant="outline" onClick={preview('/how-it-works')}>How it works</Button></div>
        <p className="mt-2 text-xs text-muted-foreground">These open the normal pages with your own account; they do not let you act as another user.</p>
        <h2 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Test environments & accounts</h2>
        <ul className="space-y-1 text-sm"><li>Preview: <a className="text-primary hover:underline" href="https://id-preview--14b06358-3904-4cb6-aeb9-daf65201c9b3.lovable.app" target="_blank" rel="noreferrer">editor preview</a></li><li>Live: <a className="text-primary hover:underline" href="https://grow-skill-bridge.lovable.app" target="_blank" rel="noreferrer">grow-skill-bridge.lovable.app</a></li><li className="text-muted-foreground">Role tests run in isolated, rolled-back database fixtures; no persistent test company or employee accounts exist. Use <Link className="text-primary hover:underline" to="/admin/users">Users</Link> to look up any real account.</li></ul>
      </section>
    </div>}
  </AdminPage>;
}
