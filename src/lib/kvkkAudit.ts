import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export interface KvkkAuditLogRow {
  id: string;
  actor_id: string | null;
  hr_org_id: string | null;
  target_worker_id: string | null;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export async function logKvkkAudit(params: {
  hrOrgId?: string | null;
  targetWorkerId?: string | null;
  action: string;
  resourceType?: string;
  resourceId?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  try {
    await supabase.rpc('log_kvkk_audit', {
      p_hr_org_id: params.hrOrgId ?? null,
      p_target_worker_id: params.targetWorkerId ?? null,
      p_action: params.action,
      p_resource_type: params.resourceType ?? null,
      p_resource_id: params.resourceId ?? null,
      p_metadata: params.metadata ?? {},
    });
  } catch {
    // Audit log yazılamaması kullanıcı operasyonunu bloke etmemelidir
  }
}

export async function recordKvkkConsent(params: {
  consentType: string;
  policyVersion?: string;
  accepted: boolean;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  try {
    await supabase.rpc('record_kvkk_consent', {
      p_consent_type: params.consentType,
      p_policy_version: params.policyVersion || 'v1.0',
      p_accepted: params.accepted,
      p_metadata: params.metadata ?? {},
    });
  } catch {
    // Rıza logu sessiz fallback ile devam eder
  }
}

export async function fetchOrgKvkkAuditLogs(
  hrOrgId: string,
  limit = 30,
): Promise<KvkkAuditLogRow[]> {
  if (!isSupabaseConfigured || !supabase || !hrOrgId) return [];
  const { data, error } = await supabase
    .from('kvkk_audit_logs')
    .select('id, actor_id, hr_org_id, target_worker_id, action, resource_type, resource_id, metadata, created_at')
    .eq('hr_org_id', hrOrgId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data || []) as KvkkAuditLogRow[];
}

export async function runKvkkRetentionCleanup(inactiveDays = 180): Promise<{
  pruned_rate_limits: number;
  pruned_documents: number;
  ran_at: string;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      pruned_rate_limits: 0,
      pruned_documents: 0,
      ran_at: new Date().toISOString(),
    };
  }
  const { data, error } = await supabase.rpc('kvkk_run_retention_cleanup', {
    p_inactive_days: inactiveDays,
  });
  if (error) throw new Error(error.message);
  return (data || {
    pruned_rate_limits: 0,
    pruned_documents: 0,
    ran_at: new Date().toISOString(),
  }) as {
    pruned_rate_limits: number;
    pruned_documents: number;
    ran_at: string;
  };
}
