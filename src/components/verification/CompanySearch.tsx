import { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { verificationService, type RegistryProfile } from '@/lib/companyVerification';

export default function CompanySearch({ onSelect, disabled }: { onSelect: (r: RegistryProfile) => Promise<void>; disabled?: boolean }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<RegistryProfile[] | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function run(key: string, task: () => Promise<void>) {
    setBusy(key); setError('');
    try { await task(); } catch (e) { setError(e instanceof Error ? e.message : 'The search could not be completed.'); } finally { setBusy(''); }
  }
  const search = () => { if (query.trim().length < 2) { setError('Enter a company name or number.'); return; } void run('search', async () => setResults((await verificationService<{ results: RegistryProfile[] }>({ action: 'search', query: query.trim() })).results)); };
  return <div className="rounded-lg border border-border bg-muted/40 p-4">
    <Label htmlFor="company-search">Find your company on the official register</Label>
    <div className="mt-2 flex gap-2"><Input id="company-search" value={query} maxLength={160} placeholder="Company name or number" onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!busy) search(); } }} /><Button type="button" variant="outline" disabled={!!busy || disabled} onClick={search}>{busy === 'search' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}<span className="ml-2">Search</span></Button></div>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    <div aria-live="polite">{results && !error && (results.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No companies matched. Check the spelling, or enter the details below.</p> : <ul className="mt-3 divide-y divide-border overflow-hidden rounded-md border border-border bg-card">{results.map((r) => <li key={r.company_number}><button type="button" disabled={!!busy || disabled} onClick={() => void run(r.company_number, async () => { await onSelect(r); setResults(null); setQuery(''); })} className="flex w-full items-start justify-between gap-3 p-3 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-60"><span className="min-w-0"><span className="block break-words font-medium">{r.company_name}</span><span className="block break-words text-xs text-muted-foreground">{r.company_number} · {r.registered_office || 'No address listed'}</span></span><span className="flex shrink-0 items-center gap-2 text-xs capitalize text-muted-foreground">{busy === r.company_number && <Loader2 className="h-3 w-3 animate-spin" />}{r.company_status.replace(/-/g, ' ')}</span></button></li>)}</ul>)}</div>
    <p className="mt-3 text-xs text-muted-foreground">Information comes from Companies House. Finding your company does not prove you may represent it.</p>
  </div>;
}
