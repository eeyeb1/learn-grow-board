import { ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Render only when the live verification decision is "verified". */
export default function CompanyVerifiedBadge({ className }: { className?: string }) {
  return <span title="The platform checked this business and its representative. Check each opportunity yourself." className={cn('inline-flex items-center gap-1 text-xs font-medium text-accent-foreground', className)}><ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />Company Verified</span>;
}
