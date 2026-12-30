import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { verificationService, type CompanyApplication } from '@/lib/companyVerification';

export function useCompanyApplications() {
  const { user } = useAuth();
  return useQuery({ queryKey: ['company-applications', user?.id], enabled: !!user, queryFn: async () => {
    const { data, error } = await supabase.rpc('get_my_company_applications');
    if (error) throw error;
    return data as unknown as CompanyApplication[];
  } });
}
export function useVerificationServices() {
  const { user } = useAuth();
  return useQuery({ queryKey: ['verification-services', user?.id], enabled: !!user, staleTime: 300_000, retry: 1, queryFn: () => verificationService<{ registry: boolean; work_email: boolean }>({ action: 'status' }) });
}
