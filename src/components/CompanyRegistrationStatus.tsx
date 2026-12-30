import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useCompanyApplications } from '@/hooks/useCompanyApplications';
import { statusInfo } from '@/lib/companyVerification';

/** Short summary; the full record lives on the verification status page. */
export default function CompanyRegistrationStatus() {
  const q = useCompanyApplications();
  return <section className="space-y-4 border-b border-border py-7"><h2 className="text-xl font-semibold">Company verification</h2>
    {q.isLoading ? <p role="status" className="text-sm text-muted-foreground">Loading your applications…</p> : q.error ? <div><p role="alert" className="text-destructive">Your verification status could not be loaded.</p><Button size="sm" variant="outline" className="mt-2" onClick={() => void q.refetch()}>Try again</Button></div> : !q.data?.length ? <p className="text-sm text-muted-foreground">You have not started a company application.</p> : <ul className="divide-y divide-border">{q.data.map((a) => <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0"><span className="block break-words font-medium">{a.legal_name || (a.draft_data as { legal_name?: string }).legal_name || 'Unfinished application'}</span><span className="text-sm text-muted-foreground">{statusInfo(a.status).meaning}</span></span><span className="flex items-center gap-3"><Badge variant={a.status === 'verified' ? 'default' : 'outline'}>{statusInfo(a.status).label}</Badge><Button asChild size="sm" variant="ghost"><Link to={`/employer/verification?application=${a.id}`}>Details<ArrowRight className="ml-1 h-4 w-4" /></Link></Button></span></li>)}</ul>}
  </section>;
}
