import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePlatformAdmin } from '@/hooks/usePlatformAdmin';

export const PUBLIC_VIEW_KEY = 'admin-public-view';

/** Sends a verified platform admin from the homepage or seeker dashboard to /admin, unless they chose "View public website" this session. The admin check comes from the server. */
export default function AdminEntryRedirect() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { isAdmin, loading } = usePlatformAdmin();
  useEffect(() => {
    if (loading || !isAdmin) return;
    if (pathname !== '/' && pathname !== '/dashboard') return;
    if (sessionStorage.getItem(PUBLIC_VIEW_KEY) === '1') return;
    navigate('/admin', { replace: true });
  }, [pathname, isAdmin, loading, navigate]);
  return null;
}
