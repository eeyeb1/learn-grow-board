export type QueueItem = { kind: string; id: string; title: string; urgency: 'urgent' | 'high' | 'normal'; rank: number; status: string; created_at: string; link: string; assigned?: boolean; investigation?: boolean; flagged?: boolean };

export const QUEUE_KIND_LABELS: Record<string, string> = {
  safety_report: 'Reported issue', company_verification: 'Company verification', company_safety: 'Company safety answers', opportunity_review: 'Opportunity moderation',
  placement_dispute: 'Placement dispute', message_report: 'Message report', reference_report: 'Reference report',
  skill_report: 'Skill dispute', portfolio_removal: 'Portfolio removal',
};
export const queueKindLabel = (k: string) => QUEUE_KIND_LABELS[k] ?? k.replace(/_/g, ' ');

/** Action Required counts for the overview, derived from the server-built queue. Urgent safety comes first. */
export function actionRequired(items: QueueItem[]) {
  const c = (f: (i: QueueItem) => boolean) => items.filter(f).length;
  return {
    urgentSafety: c((i) => i.kind === 'safety_report' && (i.urgency === 'urgent' || i.urgency === 'high')),
    companies: c((i) => i.kind === 'company_verification'),
    flagged: c((i) => i.kind === 'opportunity_review' && !!i.flagged),
    moderation: c((i) => i.kind === 'opportunity_review'),
    other: c((i) => !['safety_report', 'company_verification', 'opportunity_review'].includes(i.kind) || (i.kind === 'safety_report' && i.urgency === 'normal')),
  };
}
