import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Activity, Building2, FileSearch, LayoutDashboard, Loader2, LockKeyhole, LogOut, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import NotificationBell from '@/components/NotificationBell';
import { useAuth } from '@/contexts/AuthContext';
import { usePlatformAdmin } from '@/hooks/usePlatformAdmin';

const items = [
  { title: 'Overview', url: '/admin', icon: LayoutDashboard, end: true },
  { title: 'Company applications', url: '/admin/companies', icon: Building2 },
  { title: 'Reports & issues', url: '/admin/safety', icon: ShieldAlert },
  { title: 'Opportunity moderation', url: '/admin/opportunities', icon: FileSearch },
  { title: 'User management', url: '/admin/users', icon: Users },
  { title: 'Audit log', url: '/admin/audit', icon: Activity },
];

function AdminSidebar() {
  const { state } = useSidebar();
  const collapsed = state === 'collapsed';
  const { pathname } = useLocation();
  return <Sidebar collapsible="icon">
    <SidebarContent>
      <SidebarGroup>
        <SidebarGroupLabel>Platform admin</SidebarGroupLabel>
        <SidebarGroupContent><SidebarMenu>
          {items.map((i) => { const active = i.end ? pathname === i.url : pathname.startsWith(i.url); return <SidebarMenuItem key={i.url}>
            <SidebarMenuButton asChild isActive={active} tooltip={i.title}><NavLink to={i.url} end={i.end} className="flex items-center gap-2"><i.icon className="h-4 w-4" />{!collapsed && <span>{i.title}</span>}</NavLink></SidebarMenuButton>
          </SidebarMenuItem>; })}
        </SidebarMenu></SidebarGroupContent>
      </SidebarGroup>
      <SidebarGroup><SidebarGroupLabel>Other queues</SidebarGroupLabel><SidebarGroupContent><SidebarMenu><SidebarMenuItem><SidebarMenuButton asChild tooltip="Reference & portfolio reports"><Link to="/moderation/references" className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" />{!collapsed && <span>Reference & portfolio reports</span>}</Link></SidebarMenuButton></SidebarMenuItem></SidebarMenu></SidebarGroupContent></SidebarGroup>
    </SidebarContent>
  </Sidebar>;
}

export default function AdminLayout() {
  const { signOut } = useAuth();
  const { user, loading, isAdmin, error, refetch } = usePlatformAdmin();
  if (!loading && !user) return <Navigate to="/employer/sign-in?next=/admin" replace />;
  if (loading) return <div className="flex min-h-screen items-center justify-center gap-2" role="status"><Loader2 className="h-5 w-5 animate-spin" />Checking administrator access…</div>;
  if (error) return <div className="flex min-h-screen flex-col items-center justify-center gap-4"><p role="alert" className="text-destructive">Administrator access could not be checked.</p><Button variant="outline" onClick={() => void refetch()}>Try again</Button></div>;
  if (!isAdmin) return <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center"><LockKeyhole className="h-8 w-8 text-muted-foreground" /><h1 className="font-display text-2xl font-bold">Platform administrators only</h1><p className="max-w-md text-muted-foreground">This area is restricted. Company administrator, employee and seeker accounts cannot open it.</p><Button asChild><Link to="/">Back to ExpBoard</Link></Button></div>;
  return <SidebarProvider>
    <div className="flex min-h-screen w-full bg-background text-foreground">
      <AdminSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-2 border-b border-border bg-card px-3">
          <div className="flex items-center gap-2"><SidebarTrigger /><Link to="/admin" className="font-display font-bold">ExpBoard <span className="text-sm font-medium text-muted-foreground">Platform admin</span></Link></div>
          <div className="flex items-center gap-1"><NotificationBell /><Button asChild variant="ghost" size="sm"><Link to="/">View site</Link></Button><Button size="icon" variant="ghost" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><LogOut className="h-4 w-4" /></Button></div>
        </header>
        <div className="flex-1"><Outlet /></div>
      </div>
    </div>
  </SidebarProvider>;
}
