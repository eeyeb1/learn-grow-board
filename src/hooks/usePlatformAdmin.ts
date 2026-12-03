import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';

/** Reads the signed-in account's own platform capabilities from the server. UI only; every admin action is re-checked server-side. */
export function usePlatformAdmin() {
  const { user, loading } = useAuth();
  const q = useQuery({
    queryKey: ['platform-capabilities', user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_platform_capabilities');
      if (error) throw error;
      return data as { admin: boolean; moderator: boolean };
    },
  });
  return { user, authLoading: loading, loading: loading || (!!user && q.isLoading), isAdmin: q.data?.admin === true, isModerator: q.data?.moderator === true, error: q.error, refetch: q.refetch };
}
