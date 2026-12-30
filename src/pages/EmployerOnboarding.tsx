import { useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Building2, Users } from 'lucide-react';
import EmployerShell from '@/components/EmployerShell';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import CompanyVerificationWizard from '@/components/verification/CompanyVerificationWizard';
import EmployeeDetailsForm from '@/components/EmployeeDetailsForm';
import { useCompanyAccess } from '@/hooks/useCompanyAccess';
import { useCompanyApplications } from '@/hooks/useCompanyApplications';
import { isEditable } from '@/lib/companyVerification';

export default function EmployerOnboarding() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requested = params.get('application');
  const [pathway, setPathway] = useState<'register' | 'join'>(() => !requested && sessionStorage.getItem('employer-pathway') === 'join' ? 'join' : 'register');
  const { access, loading: accessLoading, error: accessError, refresh } = useCompanyAccess();
  const applications = useCompanyApplications();
  // Refreshing the work email must not discard unsaved answers, so the form stays mounted after its first load.
  const [ready, setReady] = useState(false);
  if (!ready && !accessLoading && access && applications.data && !applications.isFetching) setReady(true);
  if (!loading && !user) return <Navigate to="/employer/sign-in" replace />;
  const application = applications.data?.find((a) => requested ? a.id === requested : a.status === 'draft') ?? null;
  if (ready && requested && (!application || !isEditable(application.status))) return <Navigate to={`/employer/verification${application ? `?application=${application.id}` : ''}`} replace />;
  return <EmployerShell><main className="mx-auto max-w-3xl px-5 py-12"><h1 className="font-display text-3xl font-bold">{requested ? 'Company verification' : 'Set up company access'}</h1><p className="mt-3 break-words text-muted-foreground">Continue with your existing account{user?.email ? `: ${user.email}` : ''}.</p>
    {!requested && <div className="my-7 grid gap-3 sm:grid-cols-2" role="group" aria-label="Company access pathway"><Button variant={pathway === 'register' ? 'default' : 'outline'} className="h-auto whitespace-normal py-4" aria-pressed={pathway === 'register'} onClick={() => setPathway('register')}><Building2 className="mr-2 h-5 w-5 shrink-0" />Register my company</Button><Button variant={pathway === 'join' ? 'default' : 'outline'} className="h-auto whitespace-normal py-4" aria-pressed={pathway === 'join'} onClick={() => setPathway('join')}><Users className="mr-2 h-5 w-5 shrink-0" />Join a company as an employee</Button></div>}
    {pathway === 'join' && <p className="mb-6 text-sm text-muted-foreground">Use an email on an approved domain of a verified company. Drafting eligibility is separate from approved membership.</p>}
    {applications.error || (accessError && !ready) ? <div className="py-6"><p role="alert" className="text-destructive">Your saved application could not be loaded.</p><Button variant="outline" className="mt-3" onClick={() => { void applications.refetch(); void refresh(); }}>Try again</Button></div>
      : !ready ? <p role="status" className="py-6">Loading your details…</p>
      : pathway === 'register' ? <div className={requested ? 'mt-8' : ''}><CompanyVerificationWizard key={requested ?? 'new'} application={application} identity={access?.employee} refreshIdentity={refresh} /></div>
      : accessLoading ? <p role="status">Loading employee details…</p> : <EmployeeDetailsForm identity={access?.employee} refresh={refresh} />}
    <Button variant="link" className="mt-4 px-0" onClick={() => navigate('/employer/verification')}>View my verification status</Button>
  </main></EmployerShell>;
}
