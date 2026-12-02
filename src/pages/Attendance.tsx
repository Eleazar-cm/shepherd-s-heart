import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { format } from "date-fns";
import {
  Calendar as CalIcon, Clock, Users2, CheckCircle2, XCircle, ArrowRight, Settings, Pencil, Trash2, Plus,
  UserCheck, Search, LineChart as LineChartIcon, Info, Users as GenderIcon, Eye, History,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { toast } from "sonner";

type Event = { _id: string; title: string; category: string | null; startTime: string; location: string | null };
type Member = { _id: string; firstName: string; lastName: string; phoneNumber: string | null; family: string; status: string; gender: string | null };
type Att = { eventId: string; memberId: string; present: boolean };
type DeptSummary = { groupId: string; name: string; totalMembers: number; present: number; absent: number };
type ServiceSchedule = { _id: string; name: string; dayOfWeek: number; time: string; active: boolean };
type Group = { _id: string; name: string };
type Membership = { memberId: string; groupId: string; groupName: string };
type WeeklyReportRow = { weekStart: string; weekEnd: string; events: number; present: number; absent: number };

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const emptyServiceForm = { name: "", dayOfWeek: "0", time: "08:00" };
const MEMBER_STATUSES = ["Active", "Inactive", "Dormant", "Deceased", "Removed"];
const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();
const CLOSE_BY_DAYS = 30;
const isCloseBy = (iso: string) => Math.abs(new Date(iso).getTime() - Date.now()) <= CLOSE_BY_DAYS * 24 * 60 * 60 * 1000;
const todayStr = () => new Date().toISOString().slice(0, 10);
const isFutureEvent = (iso: string) => {
  const eventDay = new Date(iso);
  eventDay.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return eventDay > today;
};

export default function Attendance() {
  const { isStaff, isFamilyHead } = useAuth();
  const canMark = isStaff || isFamilyHead;
  const [searchParams] = useSearchParams();
  const [events, setEvents] = useState<Event[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [attendance, setAttendance] = useState<Att[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [recordsFilter, setRecordsFilter] = useState<"today" | "all">("today");
  const [deptSummary, setDeptSummary] = useState<DeptSummary[]>([]);
  const [deptEvent, setDeptEvent] = useState<{ id: string; title: string; startTime: string } | null>(null);
  const [services, setServices] = useState<ServiceSchedule[]>([]);
  const [allGroups, setAllGroups] = useState<Group[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);

  // "Attendance Marking" wizard (recurring service + date -> per-member marks)
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<"service" | "members">("service");
  const [wizardServiceId, setWizardServiceId] = useState("");
  const [wizardDate, setWizardDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [wizardDefaultStatus, setWizardDefaultStatus] = useState<"present" | "absent">("present");
  const [wizardEvent, setWizardEvent] = useState<Event | null>(null);
  const [wizardMarks, setWizardMarks] = useState<Record<string, boolean>>({});
  const [wizardBusy, setWizardBusy] = useState(false);
  const [wizardSelected, setWizardSelected] = useState<Set<string>>(new Set());
  const [memberSearch, setMemberSearch] = useState("");
  const [memberDeptFilter, setMemberDeptFilter] = useState("all");
  const [memberStatusFilter, setMemberStatusFilter] = useState("Active");

  // Manage recurring services
  const [manageOpen, setManageOpen] = useState(false);
  const [serviceForm, setServiceForm] = useState(emptyServiceForm);
  const [editingService, setEditingService] = useState<string | null>(null);

  // Weekly Reports
  const [reportOpen, setReportOpen] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportWeeks, setReportWeeks] = useState<WeeklyReportRow[]>([]);

  const load = async () => {
    try {
      const [{ events: ev }, { members: mem }, { attendance: att }, { services: svc }] = await Promise.all([
        api.get<{ events: Event[] }>("/events"),
        api.get<{ members: Member[] }>("/members"),
        api.get<{ attendance: Att[] }>("/events/attendance"),
        api.get<{ services: ServiceSchedule[] }>("/services"),
      ]);
      setEvents(ev);
      setMembers(mem);
      setAttendance(att);
      setServices(svc);
      const linkedId = searchParams.get("eventId");
      if (linkedId && ev.some((e) => e._id === linkedId)) {
        setSelectedId(linkedId);
        setRecordsFilter("all");
      } else if (!selectedId && ev.length) {
        const today = ev.find((e) => isToday(e.startTime));
        const nextUpcoming = ev.find((e) => new Date(e.startTime) >= new Date());
        setSelectedId((today ?? nextUpcoming ?? ev[ev.length - 1])._id);
      }
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to load attendance");
    }
    if (isStaff) {
      try {
        const [{ event, groups }, { groups: groupList }, { memberships: ms }] = await Promise.all([
          api.get<{ event: typeof deptEvent; groups: DeptSummary[] }>("/groups/attendance-summary"),
          api.get<{ groups: Group[] }>("/groups"),
          api.get<{ memberships: Membership[] }>("/groups/memberships"),
        ]);
        setDeptEvent(event);
        setDeptSummary(groups.filter((g) => g.totalMembers > 0));
        setAllGroups(groupList);
        setMemberships(ms);
      } catch {
        // Department attendance is a nice-to-have; don't block the rest of the page on it.
      }
    }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const activeMembers = useMemo(() => members.filter((m) => m.status === "Active"), [members]);

  // A deep link from elsewhere (e.g. Sunday Schedule's "Attendance" button) always shows its
  // target event, even if that service falls outside the close-by window.
  const linkedEventId = searchParams.get("eventId");
  const filteredEvents = useMemo(() => {
    if (recordsFilter === "today") return events.filter((e) => isToday(e.startTime));
    // "Recent" means already happened — upcoming/scheduled services haven't had attendance
    // taken yet, so they don't belong in an activity feed.
    const now = Date.now();
    const recent = events.filter((e) => isCloseBy(e.startTime) && new Date(e.startTime).getTime() <= now);
    const linked = linkedEventId && !recent.some((e) => e._id === linkedEventId)
      ? events.filter((e) => e._id === linkedEventId)
      : [];
    return [...recent, ...linked].sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
  }, [events, recordsFilter, linkedEventId]);
  const selected = filteredEvents.find((e) => e._id === selectedId) ?? filteredEvents[0] ?? null;

  const memberDeptMap = useMemo(() => {
    const map = new Map<string, string[]>();
    memberships.forEach((m) => {
      const list = map.get(m.memberId) ?? [];
      list.push(m.groupName);
      map.set(m.memberId, list);
    });
    return map;
  }, [memberships]);

  const wizardFilteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      const matchStatus = memberStatusFilter === "all" || m.status === memberStatusFilter;
      const matchSearch = !q || `${m.firstName} ${m.lastName}`.toLowerCase().includes(q);
      const depts = memberDeptMap.get(m._id) ?? [];
      const matchDept = memberDeptFilter === "all" || depts.some((d) => d === allGroups.find((g) => g._id === memberDeptFilter)?.name);
      return matchStatus && matchSearch && matchDept;
    });
  }, [members, memberSearch, memberStatusFilter, memberDeptFilter, memberDeptMap, allGroups]);

  const statsFor = (eventId: string | null) => {
    if (!eventId) return { present: 0, absent: 0, marked: 0 };
    const rows = attendance.filter((a) => a.eventId === eventId);
    const present = rows.filter((r) => r.present).length;
    return { present, absent: Math.max(activeMembers.length - present, 0), marked: rows.length };
  };

  const summary = statsFor(selected?._id ?? null);

  const genderStatsFor = (eventId: string | null, gender: "Male" | "Female") => {
    const inGender = activeMembers.filter((m) => m.gender === gender);
    if (!eventId) return { total: inGender.length, present: 0, absent: inGender.length };
    const presentIds = new Set(attendance.filter((a) => a.eventId === eventId && a.present).map((a) => a.memberId));
    const present = inGender.filter((m) => presentIds.has(m._id)).length;
    return { total: inGender.length, present, absent: inGender.length - present };
  };

  const maleStats = genderStatsFor(selected?._id ?? null, "Male");
  const femaleStats = genderStatsFor(selected?._id ?? null, "Female");
  const unspecifiedGenderCount = activeMembers.filter((m) => m.gender !== "Male" && m.gender !== "Female").length;

  // ---- Attendance Marking wizard ----
  const openWizard = () => {
    setWizardStep("service");
    setWizardServiceId(services[0]?._id ?? "");
    setWizardDate(new Date().toISOString().slice(0, 10));
    setWizardDefaultStatus("present");
    setWizardEvent(null);
    setWizardOpen(true);
  };

  const resetMemberFilters = () => {
    setWizardSelected(new Set());
    setMemberSearch("");
    setMemberDeptFilter("all");
    setMemberStatusFilter("Active");
  };

  const continueToMembers = async () => {
    if (!wizardServiceId) return toast.error("Select a service");
    if (isFutureEvent(wizardDate)) return toast.error("You can't mark attendance before the event date");
    setWizardBusy(true);
    try {
      const { event } = await api.post<{ event: Event }>(`/services/${wizardServiceId}/session`, { date: wizardDate });
      const { attendance: existing } = await api.get<{ attendance: Att[] }>(`/events/${event._id}/attendance`);
      const seed: Record<string, boolean> = {};
      members.forEach((m) => { seed[m._id] = wizardDefaultStatus === "present"; });
      existing.forEach((a) => { seed[a.memberId] = a.present; });
      setWizardMarks(seed);
      setWizardEvent(event);
      resetMemberFilters();
      setWizardStep("members");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to start attendance session");
    }
    setWizardBusy(false);
  };

  // Quick-mark: jump straight to the Members step for an event that already exists
  // (e.g. clicked from an event card), skipping the service/date picker.
  const quickMark = async (ev: Event) => {
    if (isFutureEvent(ev.startTime)) return toast.error("You can't mark attendance before the event date");
    setWizardBusy(true);
    try {
      const { attendance: existing } = await api.get<{ attendance: Att[] }>(`/events/${ev._id}/attendance`);
      const seed: Record<string, boolean> = {};
      existing.forEach((a) => { seed[a.memberId] = a.present; });
      setWizardMarks(seed);
      setWizardEvent(ev);
      resetMemberFilters();
      setWizardStep("members");
      setWizardOpen(true);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to load attendance");
    }
    setWizardBusy(false);
  };

  const toggleWizardSelect = (id: string) => {
    setWizardSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => setWizardSelected(new Set(wizardFilteredMembers.map((m) => m._id)));
  const deselectAllFiltered = () => setWizardSelected(new Set());

  const applyBulkStatus = (present: boolean) => {
    if (wizardSelected.size === 0) return toast.error("Select at least one member first");
    setWizardMarks((prev) => {
      const next = { ...prev };
      wizardSelected.forEach((id) => { next[id] = present; });
      return next;
    });
  };

  const saveWizardMarks = async () => {
    if (!wizardEvent) return;
    setWizardBusy(true);
    try {
      await api.post(`/events/${wizardEvent._id}/attendance`, {
        marks: Object.entries(wizardMarks).map(([memberId, present]) => ({ memberId, present })),
      });
      toast.success("Attendance saved");
      setWizardOpen(false);
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to save attendance");
    }
    setWizardBusy(false);
  };

  // ---- Manage recurring services ----
  const openManage = () => { setServiceForm(emptyServiceForm); setEditingService(null); setManageOpen(true); };
  const openEditService = (s: ServiceSchedule) => {
    setServiceForm({ name: s.name, dayOfWeek: String(s.dayOfWeek), time: s.time });
    setEditingService(s._id);
  };
  const saveService = async () => {
    if (!serviceForm.name.trim()) return toast.error("Name is required");
    const payload = { name: serviceForm.name.trim(), dayOfWeek: Number(serviceForm.dayOfWeek), time: serviceForm.time };
    try {
      if (editingService) await api.patch(`/services/${editingService}`, payload);
      else await api.post("/services", payload);
      toast.success(editingService ? "Service updated" : "Service added");
      setServiceForm(emptyServiceForm);
      setEditingService(null);
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to save service");
    }
  };
  const removeService = async (id: string) => {
    if (!confirm("Delete this recurring service?")) return;
    try {
      await api.delete(`/services/${id}`);
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to delete service");
    }
  };

  // ---- Weekly Reports ----
  const openWeeklyReport = async () => {
    setReportOpen(true);
    setReportLoading(true);
    try {
      const { weeks } = await api.get<{ activeMembers: number; weeks: WeeklyReportRow[] }>("/events/weekly-report?weeks=8");
      setReportWeeks(weeks);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to load weekly report");
    }
    setReportLoading(false);
  };

  const reportChartData = reportWeeks.map((w) => ({
    week: format(new Date(w.weekStart), "MMM d"),
    Present: w.present,
    Absent: w.absent,
  }));

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <Card className="overflow-hidden border-none bg-gradient-to-r from-emerald-600 to-teal-500 text-white shadow-elevated">
        <CardContent className="p-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15">
              <UserCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl md:text-3xl">Attendance Dashboard</h1>
              <p className="text-sm opacity-90">View and manage church attendance records</p>
            </div>
          </div>
          {isStaff && (
            <Button size="lg" variant="secondary" onClick={openWizard}>
              <UserCheck className="h-4 w-4 mr-2" /> Mark Attendance
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-2">
              <Button
                size="sm"
                variant={recordsFilter === "today" ? "default" : "outline"}
                onClick={() => setRecordsFilter("today")}
              >
                Today's Records
              </Button>
              <Button
                size="sm"
                variant={recordsFilter === "all" ? "default" : "outline"}
                onClick={() => setRecordsFilter("all")}
              >
                Recent Records
              </Button>
            </div>
            {isStaff && (
              <Button size="sm" variant="secondary" onClick={openWeeklyReport}>
                <LineChartIcon className="h-4 w-4 mr-1.5" /> Weekly Reports
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2 rounded-full bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 text-xs px-3 py-1.5 w-fit">
            <Info className="h-3.5 w-3.5" />
            {recordsFilter === "today"
              ? filteredEvents.length > 0 ? "Showing today's records" : "No records for today"
              : `Showing ${filteredEvents.length} record(s) from the past ${CLOSE_BY_DAYS} days`}
          </div>
        </CardContent>
      </Card>

      {selected && (
        <Card className="border-none bg-gradient-to-r from-indigo-50 to-violet-50 dark:from-indigo-950/40 dark:to-violet-950/40">
          <CardContent className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0 select-none">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <CalIcon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="font-display text-xl truncate">{selected.title}</div>
                <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-muted-foreground">
                  <Badge variant="secondary" className="gap-1"><CalIcon className="h-3 w-3" />{format(new Date(selected.startTime), "d MMM yyyy")}</Badge>
                  <Badge variant="secondary" className="gap-1"><Clock className="h-3 w-3" />{format(new Date(selected.startTime), "EEEE · p")}</Badge>
                </div>
              </div>
            </div>
            {canMark && (
              <div className="flex gap-2 shrink-0">
                {isStaff && (
                  <Button asChild size="sm" variant="outline">
                    <Link to="/events"><Pencil className="h-4 w-4 mr-1" /> Edit</Link>
                  </Button>
                )}
                {canMark && (
                  <Button
                    size="sm"
                    onClick={() => quickMark(selected)}
                    disabled={wizardBusy || isFutureEvent(selected.startTime)}
                    title={isFutureEvent(selected.startTime) ? "You can't mark attendance before the event date" : undefined}
                  >
                    <UserCheck className="h-4 w-4 mr-1" /> Mark Attendance
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="overflow-hidden border-none">
        <div className="bg-gradient-to-r from-sky-50 to-blue-50 dark:from-sky-950/40 dark:to-blue-950/40 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-primary" />
            <h2 className="font-display text-lg font-semibold">
              {recordsFilter === "today" ? "Today's Attendance Activity" : "Recent Attendance Activity"}
            </h2>
          </div>
          <Button size="sm" onClick={() => setRecordsFilter(recordsFilter === "today" ? "all" : "today")}>
            <LineChartIcon className="h-3.5 w-3.5 mr-1.5" />
            {recordsFilter === "today" ? "View All Records" : "Today's Records"}
          </Button>
        </div>
        <CardContent className="p-5 space-y-3">
          {filteredEvents.length === 0 && <p className="text-sm text-muted-foreground text-center py-6">No events to show.</p>}
          {filteredEvents.map((e) => {
            const s = statsFor(e._id);
            const active = e._id === selected?._id;
            const total = s.present + s.absent;
            return (
              <div
                key={e._id}
                className={`rounded-xl border p-4 space-y-3 transition ${active ? "border-primary bg-primary/5" : "border-border/60"}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold">{e.title}</div>
                    <div className="text-xs text-muted-foreground inline-flex items-center gap-2 mt-0.5">
                      <CalIcon className="h-3 w-3" />{format(new Date(e.startTime), "d MMM yyyy")}
                      <Clock className="h-3 w-3" />{format(new Date(e.startTime), "EEEE · p")}
                    </div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setSelectedId(e._id)}>
                    <Eye className="h-3.5 w-3.5 mr-1" /> View
                  </Button>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-muted/50 py-2">
                    <div className="text-xs text-muted-foreground">Total</div>
                    <div className="font-semibold">{total}</div>
                  </div>
                  <div className="rounded-lg bg-muted/50 py-2">
                    <div className="text-xs text-muted-foreground">Present</div>
                    <div className="font-semibold text-green-600">{s.present}</div>
                  </div>
                  <div className="rounded-lg bg-muted/50 py-2">
                    <div className="text-xs text-muted-foreground">Absent</div>
                    <div className="font-semibold text-red-600">{s.absent}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {selected && (
        <Card>
          <CardHeader><CardTitle className="text-lg">Attendance Summary</CardTitle></CardHeader>
          <CardContent className="grid sm:grid-cols-3 gap-3">
            <Tile icon={<Users2 className="h-5 w-5" />} label="Total Marked" value={summary.marked} />
            <Tile icon={<CheckCircle2 className="h-5 w-5 text-green-600" />} label="Present" value={summary.present} />
            <Tile icon={<XCircle className="h-5 w-5 text-red-600" />} label="Absent" value={summary.absent} />
          </CardContent>
        </Card>
      )}

      {isStaff && selected && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                <GenderIcon className="h-4 w-4" />
              </div>
              <CardTitle className="text-lg">Gender-based Attendance</CardTitle>
            </div>
            <Badge variant="secondary">{maleStats.total} males / {femaleStats.total} females</Badge>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <GenderCard label="Male Attendance" sub="Attendance statistics for male members" color="blue" total={maleStats.total} present={maleStats.present} absent={maleStats.absent} />
            <GenderCard label="Female Attendance" sub="Attendance statistics for female members" color="pink" total={femaleStats.total} present={femaleStats.present} absent={femaleStats.absent} />
          </CardContent>
          {unspecifiedGenderCount > 0 && (
            <CardContent className="pt-0">
              <p className="text-xs text-muted-foreground">
                {unspecifiedGenderCount} active member(s) have no gender set, so they aren't counted above. Set a member's gender from their profile to include them.
              </p>
            </CardContent>
          )}
        </Card>
      )}

      {isStaff && deptSummary.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Users2 className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-lg">Department Attendance</CardTitle>
                {deptEvent && (
                  <p className="text-xs text-muted-foreground">
                    For {deptEvent.title} · {format(new Date(deptEvent.startTime), "d MMM yyyy")}
                  </p>
                )}
              </div>
            </div>
            <Button asChild size="sm" variant="secondary">
              <Link to="/groups">View all departments <ArrowRight className="h-3.5 w-3.5 ml-1" /></Link>
            </Button>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {deptSummary.slice(0, 6).map((d) => {
              const pct = d.totalMembers ? Math.round((d.present / d.totalMembers) * 100) : 0;
              return (
                <div key={d.groupId} className="rounded-xl border border-border/60 p-4 space-y-3 bg-rose-50/40">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-600">
                        <Users2 className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium truncate">{d.name}</div>
                        <div className="text-xs text-muted-foreground">Total: {d.totalMembers} members</div>
                      </div>
                    </div>
                    <div className="text-sm font-semibold text-rose-600 shrink-0">{pct}%</div>
                  </div>
                  <Progress value={pct} className="h-1.5 [&>div]:bg-rose-500" />
                  <div className="grid grid-cols-2 gap-2 text-center text-xs">
                    <div className="rounded-md bg-background border border-border/60 py-1.5">
                      <div className="font-semibold text-green-600">{d.present}</div>
                      <div className="text-muted-foreground">Present</div>
                    </div>
                    <div className="rounded-md bg-background border border-border/60 py-1.5">
                      <div className="font-semibold text-red-600">{d.absent}</div>
                      <div className="text-muted-foreground">Absent</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Attendance Marking wizard: recurring Service + Date -> Members */}
      <Dialog open={wizardOpen} onOpenChange={setWizardOpen}>
        <DialogContent className={`max-h-[85vh] overflow-y-auto ${wizardStep === "members" ? "sm:max-w-3xl" : "sm:max-w-lg"}`}>
          <DialogHeader>
            <DialogTitle>Attendance Marking</DialogTitle>
            <DialogDescription>
              {wizardStep === "service" ? "Select service, date and default status" : `Members — ${wizardEvent?.title}`}
            </DialogDescription>
          </DialogHeader>

          {wizardStep === "service" ? (
            <div className="space-y-4">
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1.5">
                  <Label>Service *</Label>
                  <Select value={wizardServiceId} onValueChange={setWizardServiceId}>
                    <SelectTrigger><SelectValue placeholder="Select service" /></SelectTrigger>
                    <SelectContent>
                      {services.map((s) => (
                        <SelectItem key={s._id} value={s._id}>{s.name} ({DAYS[s.dayOfWeek]} - {s.time})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button type="button" variant="outline" size="icon" onClick={() => { setWizardOpen(false); openManage(); }} title="Manage services">
                  <Settings className="h-4 w-4" />
                </Button>
              </div>
              {services.length === 0 && (
                <p className="text-xs text-muted-foreground">No recurring services yet — use the gear icon to add one.</p>
              )}
              <div className="space-y-1.5">
                <Label>Attendance Date *</Label>
                <Input type="date" max={todayStr()} value={wizardDate} onChange={(e) => setWizardDate(e.target.value)} />
                <p className="text-xs text-muted-foreground">Attendance can only be marked once the event date arrives.</p>
              </div>
              <div className="space-y-1.5">
                <Label>Default status</Label>
                <RadioGroup value={wizardDefaultStatus} onValueChange={(v) => setWizardDefaultStatus(v as "present" | "absent")} className="flex gap-4">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <RadioGroupItem value="present" /> Present
                  </label>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <RadioGroupItem value="absent" /> Absent
                  </label>
                </RadioGroup>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input className="pl-9" placeholder="Search by name…" value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} />
                </div>
                <Select value={memberDeptFilter} onValueChange={setMemberDeptFilter}>
                  <SelectTrigger><SelectValue placeholder="Department" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All departments</SelectItem>
                    {allGroups.map((g) => <SelectItem key={g._id} value={g._id}>{g.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={memberStatusFilter} onValueChange={setMemberStatusFilter}>
                  <SelectTrigger><SelectValue placeholder="Status" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    {MEMBER_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 p-2">
                <div className="flex items-center gap-2 text-sm">
                  <Users2 className="h-4 w-4 text-muted-foreground" />
                  <span className="font-medium">{wizardFilteredMembers.length} of {members.length} members</span>
                  <Badge variant="secondary">{wizardSelected.size} selected</Badge>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant="outline" onClick={selectAllFiltered}>Select All</Button>
                  <Button size="sm" variant="outline" onClick={deselectAllFiltered}>Deselect All</Button>
                  <Button size="sm" className="bg-green-600 hover:bg-green-700 text-white" onClick={() => applyBulkStatus(true)}>Present</Button>
                  <Button size="sm" variant="destructive" onClick={() => applyBulkStatus(false)}>Absent</Button>
                </div>
              </div>

              <div className="divide-y border rounded-md max-h-[45vh] overflow-y-auto">
                {wizardFilteredMembers.length === 0 ? (
                  <p className="text-sm text-muted-foreground p-4 text-center">No members match these filters.</p>
                ) : wizardFilteredMembers.map((m) => {
                  const initials = `${m.firstName[0] ?? ""}${m.lastName[0] ?? ""}`.toUpperCase();
                  const depts = memberDeptMap.get(m._id) ?? [];
                  const present = wizardMarks[m._id];
                  return (
                    <div key={m._id} className="flex items-center gap-3 p-3">
                      <Checkbox checked={wizardSelected.has(m._id)} onCheckedChange={() => toggleWizardSelect(m._id)} />
                      <Avatar className="h-8 w-8 shrink-0"><AvatarFallback className="text-xs">{initials}</AvatarFallback></Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-sm truncate">{m.firstName} {m.lastName}</div>
                        {m.phoneNumber && <div className="text-xs text-muted-foreground">{m.phoneNumber}</div>}
                      </div>
                      <Badge variant="outline" className="shrink-0">{depts[0] ?? "None"}</Badge>
                      <div className="flex gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          variant={present === true ? "default" : "outline"}
                          className={present === true ? "bg-green-600 hover:bg-green-700 text-white" : ""}
                          onClick={() => setWizardMarks((s) => ({ ...s, [m._id]: true }))}
                        >
                          Present
                        </Button>
                        <Button
                          size="sm"
                          variant={present === false ? "destructive" : "outline"}
                          onClick={() => setWizardMarks((s) => ({ ...s, [m._id]: false }))}
                        >
                          Absent
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <DialogFooter>
            {wizardStep === "service" ? (
              <>
                <Button variant="outline" onClick={() => setWizardOpen(false)}>Cancel</Button>
                <Button onClick={continueToMembers} disabled={wizardBusy || !wizardServiceId || isFutureEvent(wizardDate)}>
                  {wizardBusy ? "Loading…" : "Continue"}
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" onClick={() => setWizardStep("service")}>Back</Button>
                <Button onClick={saveWizardMarks} disabled={wizardBusy}>{wizardBusy ? "Saving…" : "Save"}</Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manage recurring services */}
      <Dialog open={manageOpen} onOpenChange={setManageOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Manage Services</DialogTitle></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-[1fr_140px_120px_auto] items-end">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input placeholder="Sunday Morning Service" value={serviceForm.name} onChange={(e) => setServiceForm({ ...serviceForm, name: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Day</Label>
              <Select value={serviceForm.dayOfWeek} onValueChange={(v) => setServiceForm({ ...serviceForm, dayOfWeek: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DAYS.map((d, i) => <SelectItem key={d} value={String(i)}>{d}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Time</Label>
              <Input type="time" value={serviceForm.time} onChange={(e) => setServiceForm({ ...serviceForm, time: e.target.value })} />
            </div>
            <Button onClick={saveService}>
              {editingService ? <Pencil className="h-4 w-4 mr-1" /> : <Plus className="h-4 w-4 mr-1" />}
              {editingService ? "Save" : "Add"}
            </Button>
          </div>

          <div className="divide-y border rounded-md mt-2">
            {services.length === 0 && <div className="p-4 text-sm text-muted-foreground">No recurring services yet.</div>}
            {services.map((s) => (
              <div key={s._id} className="flex items-center justify-between p-3">
                <div>
                  <div className="font-medium">{s.name}</div>
                  <div className="text-xs text-muted-foreground">{DAYS[s.dayOfWeek]} · {s.time}</div>
                </div>
                <div className="flex gap-1">
                  <Button size="icon" variant="ghost" onClick={() => openEditService(s)}><Pencil className="h-4 w-4" /></Button>
                  <Button size="icon" variant="ghost" onClick={() => removeService(s._id)}><Trash2 className="h-4 w-4 text-destructive" /></Button>
                </div>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setManageOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Weekly Reports */}
      <Dialog open={reportOpen} onOpenChange={setReportOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Weekly Reports</DialogTitle>
            <DialogDescription>Present vs. absent totals for the last 8 weeks.</DialogDescription>
          </DialogHeader>
          {reportLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">Loading…</div>
          ) : reportWeeks.every((w) => w.events === 0) ? (
            <div className="py-12 text-center text-sm text-muted-foreground">No attendance recorded in this period yet.</div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={reportChartData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="week" fontSize={12} />
                  <YAxis allowDecimals={false} fontSize={12} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="Present" fill="hsl(150 60% 40%)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Absent" fill="hsl(0 72% 55%)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setReportOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Tile({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border/60 p-4 flex items-center gap-3">
      <div className="rounded-lg bg-muted p-2">{icon}</div>
      <div>
        <div className="text-2xl font-semibold">{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </div>
    </div>
  );
}

const GENDER_COLORS = {
  blue: { bg: "bg-blue-50/60 dark:bg-blue-950/30", icon: "bg-blue-500" },
  pink: { bg: "bg-pink-50/60 dark:bg-pink-950/30", icon: "bg-pink-500" },
} as const;

function GenderCard({
  label, sub, color, total, present, absent,
}: {
  label: string; sub: string; color: keyof typeof GENDER_COLORS; total: number; present: number; absent: number;
}) {
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const c = GENDER_COLORS[color];
  return (
    <div className={`rounded-xl border border-border/60 p-4 space-y-4 ${c.bg}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${c.icon}`}>
            <GenderIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="font-medium truncate">{label}</div>
            <div className="text-xs text-muted-foreground truncate">{sub}</div>
          </div>
        </div>
        <div className="text-sm font-semibold shrink-0">{total}</div>
      </div>
      <div className="space-y-2 text-sm">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-green-600" /> Present</span>
          <span><span className="font-semibold">{present}</span> <span className="text-muted-foreground text-xs">{pct(present)}%</span></span>
        </div>
        <Progress value={pct(present)} className="h-1.5 [&>div]:bg-green-500" />
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5"><XCircle className="h-3.5 w-3.5 text-red-600" /> Absent</span>
          <span><span className="font-semibold">{absent}</span> <span className="text-muted-foreground text-xs">{pct(absent)}%</span></span>
        </div>
        <Progress value={pct(absent)} className="h-1.5 [&>div]:bg-red-500" />
      </div>
    </div>
  );
}
