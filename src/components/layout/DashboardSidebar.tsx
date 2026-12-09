import { NavLink as RouterNavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Activity,
  FileText,
  Settings,
  HelpCircle,
  Footprints,
  Waves,
  GitCompare,
  ClipboardList,
  Stethoscope,
  Camera,
  BarChart3,
  Video,
  Radio,
  Scale,
  Eye,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
} from '@/components/ui/sidebar';

const mainNavItems = [
  { title: 'Dashboard', url: '/', icon: LayoutDashboard },
  { title: 'Patients', url: '/patients', icon: Users },
  { title: 'Assessments', url: '/assessments', icon: Activity },
  { title: '6-Min Walk Test', url: '/assessments/6mwt', icon: Footprints },
  { title: 'Tremor Assessment', url: '/assessments/tremor', icon: Waves },
  { title: 'Balance Test', url: '/balance-test', icon: Scale },
  { title: 'Balance Exam', url: '/balance-exam', icon: Stethoscope },
  { title: 'Compare', url: '/assessments/compare', icon: GitCompare },
  { title: 'Clinical Report', url: '/clinical-report', icon: ClipboardList },
  { title: 'Free-Living', url: '/free-living', icon: BarChart3 },
  { title: 'OpenCap Video', url: '/opencap', icon: Video },
  { title: 'Gait Recording', url: '/gait-recording', icon: Radio },
  { title: 'Record Gait', url: '/record-gait', icon: Camera },
  { title: 'Metrics Viewer', url: '/viewer', icon: Eye },
  { title: 'Reports', url: '/reports', icon: FileText },
];

const secondaryNavItems = [
  { title: 'Settings', url: '/settings', icon: Settings },
  { title: 'Help & Support', url: '/help', icon: HelpCircle },
];

export function DashboardSidebar() {
  const location = useLocation();

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  return (
    <Sidebar className="border-r border-sidebar-border">
      <SidebarHeader className="p-4">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-sidebar-primary flex items-center justify-center">
            <Footprints className="h-5 w-5 text-sidebar-primary-foreground" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-sidebar-foreground">GaitMetrics</h1>
            <p className="text-xs text-sidebar-foreground/60">Clinical Gait Analysis</p>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent className="px-2">
        <SidebarGroup>
          <SidebarGroupLabel className="text-sidebar-foreground/50 text-xs uppercase tracking-wider px-3">
            Main Menu
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {mainNavItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild>
                    <RouterNavLink
                      to={item.url}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                        isActive(item.url)
                          ? 'bg-sidebar-accent text-sidebar-primary'
                          : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground'
                      )}
                    >
                      <item.icon className="h-5 w-5" />
                      <span>{item.title}</span>
                    </RouterNavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="mt-4">
          <SidebarGroupLabel className="text-sidebar-foreground/50 text-xs uppercase tracking-wider px-3">
            Support
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {secondaryNavItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild>
                    <RouterNavLink
                      to={item.url}
                      className={cn(
                        'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                        isActive(item.url)
                          ? 'bg-sidebar-accent text-sidebar-primary'
                          : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground'
                      )}
                    >
                      <item.icon className="h-5 w-5" />
                      <span>{item.title}</span>
                    </RouterNavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="p-4 border-t border-sidebar-border">
        <div className="px-3 py-2 rounded-lg bg-sidebar-accent/30">
          <p className="text-xs text-sidebar-foreground/60 mb-1">Disclaimer</p>
          <p className="text-xs text-sidebar-foreground/80 leading-relaxed">
            For informational purposes only. Does not diagnose medical conditions.
          </p>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
