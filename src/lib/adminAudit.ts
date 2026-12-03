export type AuditEntry = { id: string; area: string; created_at: string; actor_id: string | null; actor_name: string; action: string; target: string; target_id: string; note: string | null };
const AREAS: Record<string, string> = { company_review: 'Company application', opportunity: 'Opportunity', safety_report: 'Report', account: 'Account', admin_recovery: 'Admin recovery' };
export const auditAreaLabel = (a: string) => AREAS[a] ?? a;
export const auditActionLabel = (a: string) => ({ verified: 'Approved', info_requested: 'More information requested', note: 'Note added', appointed_admin: 'Administrator appointed', suspended: 'Suspended', restored: 'Restored' } as Record<string, string>)[a] ?? a.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
