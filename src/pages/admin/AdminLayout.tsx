import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Activity, BarChart3, Briefcase, Building2, ExternalLink, FileSearch, LayoutDashboard, ListChecks, Loader2, LockKeyhole, LogOut, ShieldAlert, ShieldCheck, Users, Wrench } from 'lucide-react';
import { PUBLIC_VIEW_KEY } from '@/components/admin/AdminEntryRedirect';
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import NotificationBell from '@/components/NotificationBell';
import { useAuth } from '@/contexts/AuthContext';
import { usePlatformAdmin } from '@/hooks/usePlatformAdmin';

const groups = [
  { label: 'Operations', items: [
    { title: 'Control centre', url: '/admin', icon: LayoutDashboard, end: true },
    { title: 'Action queue', url: '/admin/queue', icon: ListChecks },
  ] },
  { label: 'Reviews', items: [
    { title: 'Company verification', url: '/admin/companies', icon: Building2 },
    { title: 'Reports & issues', url: '/admin/safety', icon: ShieldAlert },
    { title: 'Opportunity moderation', url: '/admin/opportunities', icon: FileSearch },
    { title: 'Reference & portfolio reports', url: '/moderation/references', icon: ShieldCheck },
  ] },
  { label: 'Platform', items: [
    { title: 'Users & companies', url: '/admin/users', icon: Users },
    { title: 'Oversight', url: '/admin/oversight', icon: Briefcase },
    { title: 'Analytics', url: '/admin/analytics', icon: BarChart3 },
    { title: 'Audit log', url: '/admin/audit', icon: Activity },
    { title: 'Diagnostics', url: '/admin/diagnostics', icon: Wrench },
  ] },
];

function AdminSidebar() {
  const { state } = useSidebar();
  const collapsed = state === 'collapsed';
  const { pathname } = useLocation();
  return <Sidebar collapsible="icon">
    <SidebarHeader className="border-b border-sidebar-border"><Link to="/admin" className="flex items-center gap-2 px-1 py-1"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-primary text-xs font-bold text-primary-foreground">EB</span>{!collapsed && <span className="leading-tight"><span className="block text-sm font-semibold">ExpBoard</span><span className="block text-[11px] text-muted-foreground">Platform administration</span></span>}</Link></SidebarHeader>
    <SidebarContent>
      {groups.map((g) => <SidebarGroup key={g.label}>
        <SidebarGroupLabel>{g.label}</SidebarGroupLabel>
        <SidebarGroupContent><SidebarMenu>
          {g.items.map((i) => { const active = i.end ? pathname === i.url : pathname.startsWith(i.url); return <SidebarMenuItem key={i.url}>
            <SidebarMenuButton asChild isActive={active} tooltip={i.title}><NavLink to={i.url} end={i.end} className="flex items-center gap-2"><i.icon className="h-4 w-4" />{!collapsed && <span>{i.title}</span>}</NavLink></SidebarMenuButton>
          </SidebarMenuItem>; })}
        </SidebarMenu></SidebarGroupContent>
      </SidebarGroup>)}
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
        <header className="flex h-14 items-center justify-between gap-2 border-b border-border bg-card px-3 sticky top-0 z-10">
          <div className="flex min-w-0 items-center gap-2"><SidebarTrigger /><span className="hidden text-sm text-muted-foreground sm:inline">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span></div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => { sessionStorage.setItem(PUBLIC_VIEW_KEY, '1'); window.open('/', '_blank'); }}><ExternalLink className="mr-1.5 h-4 w-4" />View public website</Button>
            <NotificationBell />
            <div className="ml-1 hidden border-l border-border pl-3 text-right leading-tight md:block"><p className="text-sm font-medium">{user?.user_metadata?.full_name ?? user?.email}</p><p className="text-[11px] text-muted-foreground">Platform administrator</p></div>
            <Button size="icon" variant="ghost" aria-label="Sign out" title="Sign out" onClick={() => { sessionStorage.removeItem(PUBLIC_VIEW_KEY); void signOut(); }}><LogOut className="h-4 w-4" /></Button>
          </div>
        </header>
        <div className="flex-1 bg-muted/20"><Outlet /></div>
      </div>
    </div>
  </SidebarProvider>;
}
