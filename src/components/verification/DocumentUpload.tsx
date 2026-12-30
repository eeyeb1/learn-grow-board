import { useState } from 'react';
import { FileText, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/integrations/supabase/client';
import { DOCUMENT_TYPES, documentProblem, type DocumentRef } from '@/lib/companyVerification';

export default function DocumentUpload({ userId, ensureSaved, documents, onChange, required, error }: { userId: string; ensureSaved: () => Promise<string>; documents: DocumentRef[]; onChange: (d: DocumentRef[]) => void; required: boolean; error?: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function upload(file: File) {
    setProblem('');
    const invalid = await documentProblem(file);
    if (invalid) { setProblem(invalid); return; }
    setBusy(true);
    try {
      const path = `${userId}/${await ensureSaved()}/${crypto.randomUUID()}.${DOCUMENT_TYPES[file.type]}`;
      const r = await supabase.storage.from('company-verification').upload(path, file, { contentType: file.type });
      if (r.error) throw new Error('The file could not be uploaded. You can keep up to 10 documents.');
      onChange([...documents, { path, name: file.name.slice(0, 120) }]);
    } catch (e) { setProblem(e instanceof Error ? e.message : 'The file could not be uploaded.'); }
    finally { setBusy(false); }
  }
  async function remove(doc: DocumentRef) {
    onChange(documents.filter((d) => d.path !== doc.path));
    await supabase.storage.from('company-verification').remove([doc.path]);
  }
  return <div className="space-y-3 rounded-lg border border-border p-4">
    <Label htmlFor="verification-document">{required ? 'Written authorisation' : 'Supporting document (optional)'}</Label>
    <p id="document-hint" className="text-xs text-muted-foreground">{required ? 'Upload a dated letter or email from someone who can bind the organisation.' : 'Only add a document if the reviewer needs it.'} PDF, JPG or PNG, up to 10 MB. Do not upload passports, bank details or passwords.</p>
    <Input id="verification-document" type="file" accept=".pdf,.jpg,.jpeg,.png" disabled={busy || documents.length >= 10} aria-describedby="document-hint" aria-invalid={!!error} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
    {busy && <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Uploading…</p>}
    {(problem || error) && <p role="alert" className="text-sm text-destructive">{problem || error}</p>}
    {documents.length > 0 && <ul className="divide-y divide-border">{documents.map((d) => <li key={d.path} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-primary" /><span className="truncate">{d.name}</span></span><Button type="button" size="icon" variant="ghost" aria-label={`Remove ${d.name}`} onClick={() => void remove(d)}><Trash2 className="h-4 w-4" /></Button></li>)}</ul>}
  </div>;
}
