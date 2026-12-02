import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { LayoutDashboard, Users, Calendar, CalendarDays, CalendarRange, UsersRound, LogOut, ShieldCheck, MessageSquare, Wallet, ClipboardCheck, Cake, FileText } from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarHeader, SidebarFooter, useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { Logo } from "@/components/Logo";
import { api } from "@/lib/api";
import type { ScopeContext } from "@/lib/scope";

const items = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard },
  { title: "Members", url: "/members", icon: Users },
  { title: "Groups", url: "/groups", icon: UsersRound, elevatedOnly: true },
  { title: "Sunday Schedule", url: "/liturgy", icon: CalendarDays },
  { title: "Calendar", url: "/calendar", icon: CalendarRange },
  { title: "Events", url: "/events", icon: Calendar },
  { title: "Attendance", url: "/attendance", icon: ClipboardCheck, elevatedOnly: true },
  { title: "SMS Broadcast", url: "/sms", icon: MessageSquare, broadcastOnly: true },
  { title: "Documents & Media", url: "/documents", icon: FileText, staffOnly: true },
  { title: "Finance", url: "/finance", icon: Wallet, financeOnly: true },
];

const menuButtonClasses =
  "border-l-2 border-transparent text-sidebar-foreground/80 hover:bg-white/10 hover:text-sidebar-foreground " +
  "data-[active=true]:border-accent data-[active=true]:bg-white/15 data-[active=true]:text-sidebar-foreground";

export function AppSidebar() {
  const { state } = useSidebar();
  const { pathname } = useLocation();
  const { signOut, user, roles, rolesLoading, isFinance, isPastor, isFamilyHead, isElevated, isStaff, isAuxSecretary, isMediaPublicity } = useAuth();
  const collapsed = state === "collapsed";
  const isActive = (url: string) => (url === "/" ? pathname === "/" : pathname.startsWith(url));
  // Matches Finance.tsx's isContributionOnly gate — these users get the stripped-down contribution
  // view instead of the full finance dashboard, so the nav label should say so.
  const isContributionOnly = isFamilyHead && !isFinance && !roles.includes("staff");

  const [scope, setScope] = useState<ScopeContext | null>(null);
  useEffect(() => {
    if (!isAuxSecretary) return;
    api.get<{ scope: ScopeContext }>("/auth/me/scope").then(({ scope: s }) => setScope(s)).catch(() => {});
  }, [isAuxSecretary]);
  // The Media & Publicity team gets the Documents & Media page too, without opening it to
  // every other role — either via the dedicated role, or (legacy) an aux_secretary whose
  // auxiliary assignment is media_publicity.
  const isMediaSecretary = isMediaPublicity || (isAuxSecretary && scope?.kind === "auxiliary" && scope.auxiliary === "media_publicity");
  // Media & Publicity is a narrow role — restrict their whole nav to just these items
  // instead of the usual broader elevated/staff visibility rules.
  const MEDIA_PUBLICITY_ALLOWED_TITLES = new Set(["Dashboard", "Groups", "Calendar", "Documents & Media", "Sunday Schedule"]);

  return (
    <Sidebar collapsible="icon" className="border-none bg-gradient-hero text-sidebar-foreground print:hidden">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-3">
          <Logo className="h-9 w-9 shrink-0" />
          {!collapsed && (
            <div className="flex flex-col leading-tight">
              <span className="font-display text-lg tracking-wide">CBC</span>
              <span className="text-[10px] uppercase tracking-[0.18em] text-sidebar-foreground/60">
                AKOTOLANTE&nbsp;
              </span>
            </div>
          )}
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="text-sidebar-foreground/50">Workspace</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => {
                if (isMediaPublicity && !MEDIA_PUBLICITY_ALLOWED_TITLES.has(item.title)) return null;
                if (item.financeOnly && !(isFinance || isPastor || isFamilyHead)) return null;
                if (item.elevatedOnly && !isElevated && !(item.title === "Groups" && isMediaPublicity)) return null;
                if (item.broadcastOnly && !(isStaff || isFamilyHead)) return null;
                if (item.staffOnly && !isStaff && !(item.title === "Documents & Media" && isMediaSecretary)) return null;
                const label = item.title === "Finance" && isContributionOnly ? "Contribution" : item.title;
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton asChild isActive={isActive(item.url)} className={menuButtonClasses}>
                      <NavLink to={item.url} end={item.url === "/"}>
                        <item.icon className="h-4 w-4" />
                        {!collapsed && <span>{label}</span>}
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
              {roles.includes("admin") && (
                <>
                  <SidebarMenuItem>
                    <SidebarMenuButton asChild isActive={isActive("/birthdays")} className={menuButtonClasses}>
                      <NavLink to="/birthdays">
                        <Cake className="h-4 w-4" />
                        {!collapsed && <span>Birthdays</span>}
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive("/admin")}
                      className={menuButtonClasses}
                    >
                      <NavLink to="/admin">
                        <ShieldCheck className="h-4 w-4" />
                        {!collapsed && <span>Admin</span>}
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t border-white/10">
        {!collapsed && user && (
          <div className="px-2 pb-2 pt-1 text-xs text-sidebar-foreground/70">
            <div className="truncate font-medium text-sidebar-foreground">{user.username}</div>
            <div className="capitalize">{rolesLoading ? "Checking role…" : roles[0] ?? "No role"}</div>
          </div>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={signOut}
          className="justify-start text-sidebar-foreground/80 hover:bg-white/10 hover:text-sidebar-foreground"
        >
          <LogOut className="h-4 w-4" />
          {!collapsed && <span className="ml-2">Sign out</span>}
        </Button>
      </SidebarFooter>
    </Sidebar>
  );
}
