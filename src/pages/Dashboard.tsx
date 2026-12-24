import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Users, UserPlus, Wallet, CalendarDays, ClipboardCheck, MessageSquare, ArrowRight, BookOpen, Cake, Phone, Mic, UserCheck,
} from "lucide-react";
import { api, resolveUploadUrl } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { format, isAfter, subDays } from "date-fns";

type Member = {
  _id: string;
  firstName: string;
  lastName: string;
  family: string | null;
  status: string;
  createdAt: string;
  dateOfBirth: string | null;
  phoneNumber: string | null;
};

type Ledger = { amount: number; type: "income" | "expense"; streamType: string | null };

type YearlyTheme = { _id: string; year: number; theme: string; scripture: string | null; description: string | null; imageUrl: string | null };

type Sermon = {
  _id: string;
  serviceDate: string;
  serviceLabel: string | null;
  topic: string;
  scripture: string | null;
  preacherName: string;
  leader: string | null;
};

const FAMILIES = ["SHALOM", "JIREH", "MYSTERIO", "RAPHA"];

export default function Dashboard() {
  const { isStaff, isFinance, isPastor, isFamilyHead, isAuxSecretary, isElevated, isAdmin, roles } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [ledger, setLedger] = useState<Ledger[]>([]);
  const [theme, setTheme] = useState<YearlyTheme | null>(null);
  const [schedule, setSchedule] = useState<Sermon[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const canSeeFinance = isFinance || isPastor;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const ledgerRequest = canSeeFinance
          ? api.get<{ entries: Ledger[] }>("/finance/ledger")
          : Promise.resolve({ entries: [] as Ledger[] });
        const [{ members: mem }, { entries: led }, { themes }, { schedule: sched }] = await Promise.all([
          api.get<{ members: Member[] }>("/members"),
          ledgerRequest,
          api.get<{ themes: YearlyTheme[] }>("/liturgy/themes"),
          api.get<{ schedule: Sermon[] }>("/liturgy/preaching-schedule"),
        ]);
        if (cancelled) return;
        setMembers(mem);
        setLedger(led);
        setTheme(themes.find((t) => t.year === new Date().getFullYear()) ?? null);
        setSchedule(sched);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error && err.message ? err.message : "Could not load dashboard data.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [canSeeFinance, reloadKey]);

  const today = new Date();
  const totalMembers = members.filter((m) => m.status === "Active").length;
  const totalFamilyMembers = members.length;
  const newMembers = members.filter((m) => isAfter(new Date(m.createdAt), subDays(today, 30))).length;

  const balance = useMemo(
    () => ledger.reduce((s, r) => s + (r.type === "expense" ? -Number(r.amount || 0) : Number(r.amount || 0)), 0),
    [ledger],
  );

  const byFamily = useMemo(() => {
    const m = new Map<string, number>();
    FAMILIES.forEach((f) => m.set(f, 0));
    members.forEach((mm) => { if (mm.family) m.set(mm.family, (m.get(mm.family) ?? 0) + 1); });
    return Array.from(m.entries());
  }, [members]);

  const byStream = useMemo(() => {
    const m = new Map<string, number>();
    ledger
      .filter((l) => l.type === "income" && l.streamType)
      .forEach((l) => m.set(l.streamType as string, (m.get(l.streamType as string) ?? 0) + Number(l.amount || 0)));
    return Array.from(m.entries());
  }, [ledger]);

  const totalIncomeByStream = useMemo(
    () => byStream.reduce((s, [, amt]) => s + amt, 0),
    [byStream],
  );

  const birthdaysThisMonth = useMemo(() => {
    return members
      .filter((m) => m.dateOfBirth)
      .map((m) => {
        const dob = new Date(m.dateOfBirth as string);
        return { ...m, day: dob.getUTCDate(), month: dob.getUTCMonth() };
      })
      .filter((m) => m.month === today.getMonth())
      .sort((a, b) => a.day - b.day);
  }, [members]); // eslint-disable-line react-hooks/exhaustive-deps

  const nextService = useMemo(() => {
    const todayStart = new Date(today.toDateString());
    return schedule
      .filter((s) => new Date(s.serviceDate) >= todayStart)
      .sort((a, b) => new Date(a.serviceDate).getTime() - new Date(b.serviceDate).getTime())[0] ?? null;
  }, [schedule]); // eslint-disable-line react-hooks/exhaustive-deps

  const canMarkAttendance = isStaff || isFinance || isFamilyHead || isAuxSecretary;
  const canWriteFinance = isFinance || roles.includes("staff");

  const quickActions = [
    isStaff && { label: "Add Member", icon: UserPlus, to: "/members" },
    canMarkAttendance && { label: "Mark Attendance", icon: ClipboardCheck, to: "/attendance" },
    canWriteFinance && { label: "Add Transaction", icon: Wallet, to: "/finance" },
    (isStaff || isFamilyHead) && { label: "Send SMS", icon: MessageSquare, to: "/sms" },
  ].filter((a): a is { label: string; icon: typeof UserPlus; to: string } => !!a);

  const stats = [
    isElevated && { label: "Total Members", value: totalMembers.toLocaleString(), sub: "Active members", icon: Users, gradient: "from-[hsl(215_85%_55%)] to-[hsl(220_80%_45%)]", to: "/members" },
    isElevated && { label: "New Members", value: newMembers.toLocaleString(), sub: "Last 30 days", icon: UserPlus, gradient: "from-[hsl(38_95%_55%)] to-[hsl(28_92%_50%)]", to: "/members" },
    canSeeFinance && { label: "Ledger Balance", value: `GH₵ ${balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}`, sub: "Total recorded", icon: Wallet, gradient: "from-[hsl(150_70%_38%)] to-[hsl(155_75%_28%)]", to: "/finance" },
    { label: "Birthdays", value: birthdaysThisMonth.length.toString(), sub: "This month", icon: Cake, gradient: "from-[hsl(275_65%_55%)] to-[hsl(285_60%_45%)]", to: isAdmin ? "/birthdays" : "/" },
  ].filter((s): s is { label: string; value: string; sub: string; icon: typeof Users; gradient: string; to: string } => !!s);

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl md:text-4xl text-primary">Dashboard</h1>
          <p className="text-muted-foreground mt-1">Welcome to CBC AKOTOLANTE</p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 shadow-soft">
          <CalendarDays className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">{format(today, "EEEE, MMMM d, yyyy")}</span>
        </div>
      </div>

      {loading ? (
        <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">Loading dashboard…</div>
      ) : error ? (
        <div className="rounded-lg border border-destructive/40 bg-card p-6 space-y-3">
          <p className="text-sm text-destructive">Could not load the dashboard. {error}</p>
          <Button variant="outline" size="sm" onClick={() => setReloadKey((k) => k + 1)}>Try again</Button>
        </div>
      ) : (
        <>
      {theme && (
        <Card className="overflow-hidden border-primary/30 shadow-elevated">
          <div className="grid md:grid-cols-[240px_1fr]">
            {theme.imageUrl ? (
              <img src={resolveUploadUrl(theme.imageUrl)} alt={`Theme for ${theme.year}`} className="h-44 md:h-full w-full object-cover" />
            ) : (
              <div className="h-44 md:h-full bg-gradient-to-br from-primary to-primary/60 flex items-center justify-center text-primary-foreground font-display text-4xl">
                {theme.year}
              </div>
            )}
            <div className="p-5">
              <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
                <BookOpen className="h-3.5 w-3.5" /> Yearly Theme · {theme.year}
              </div>
              <div className="font-display text-2xl mt-1">{theme.theme}</div>
              {theme.scripture && <div className="text-sm text-primary mt-1">{theme.scripture}</div>}
              {theme.description && <p className="text-sm text-muted-foreground mt-2 line-clamp-3">{theme.description}</p>}
            </div>
          </div>
        </Card>
      )}

      <Card className="border-border/60 shadow-soft">
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle className="font-display text-xl flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-primary" /> Next Service
          </CardTitle>
          <Link to="/liturgy" className="text-xs text-primary hover:underline flex items-center gap-1">
            Sunday Schedule <ArrowRight className="h-3 w-3" />
          </Link>
        </CardHeader>
        <CardContent>
          {nextService ? (
            <div className="space-y-2">
              <div className="text-xs uppercase tracking-wider text-muted-foreground">
                {format(new Date(nextService.serviceDate), "EEEE, MMMM d, yyyy")}
                {nextService.serviceLabel ? ` · ${nextService.serviceLabel}` : ""}
              </div>
              <div className="font-display text-2xl">{nextService.topic}</div>
              {nextService.scripture && <div className="text-sm text-primary">{nextService.scripture}</div>}
              <div className="flex flex-wrap gap-4 pt-1 text-sm">
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <Mic className="h-3.5 w-3.5" /> Preacher: <span className="font-medium text-foreground">{nextService.preacherName}</span>
                </div>
                <div className="flex items-center gap-1.5 text-muted-foreground">
                  <UserCheck className="h-3.5 w-3.5" /> Leader: <span className="font-medium text-foreground">{nextService.leader ?? "—"}</span>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No upcoming service scheduled.</p>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-3">
        {quickActions.map((a) => (
          <Button key={a.label} asChild variant="outline" className="h-11 gap-2 rounded-full border-border bg-card pl-2 pr-4 hover:bg-secondary">
            <Link to={a.to}>
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary">
                <a.icon className="h-4 w-4" />
              </span>
              {a.label}
            </Link>
          </Button>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <Link key={s.label} to={s.to} className="group">
            <div className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${s.gradient} p-5 text-white shadow-elevated transition-transform group-hover:-translate-y-0.5`}>
              <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-white/10 blur-xl" />
              <div className="relative">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/20 backdrop-blur">
                  <s.icon className="h-5 w-5" />
                </div>
                <div className="mt-6 text-xs uppercase tracking-wider text-white/80">{s.label}</div>
                <div className="mt-1 font-display text-3xl">{s.value}</div>
                <div className="mt-1 text-xs text-white/80">{s.sub}</div>
                <div className="mt-3 flex items-center justify-end text-xs text-white/90">View <ArrowRight className="ml-1 h-3 w-3" /></div>
              </div>
            </div>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {isElevated && (
          <Card className="border-border/60 shadow-soft">
            <CardHeader><CardTitle className="font-display text-xl">Members by Family</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {byFamily.map(([fam, count]) => {
                const pct = totalFamilyMembers ? Math.round((count / totalFamilyMembers) * 100) : 0;
                return <BarRow key={fam} label={fam} value={pct} subtext={`${count}`} />;
              })}
            </CardContent>
          </Card>
        )}
        {canSeeFinance && (
          <Card className="border-border/60 shadow-soft">
            <CardHeader><CardTitle className="font-display text-xl">Income by Stream</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {byStream.length === 0 ? (
                <p className="text-sm text-muted-foreground">No entries yet.</p>
              ) : byStream.map(([stream, amt]) => {
                const pct = totalIncomeByStream ? Math.round((amt / totalIncomeByStream) * 100) : 0;
                return <BarRow key={stream} label={stream} value={pct} subtext={`GH₵ ${amt.toLocaleString()}`} />;
              })}
            </CardContent>
          </Card>
        )}
        <Card className="border-border/60 shadow-soft">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="font-display text-xl">Birthdays This Month</CardTitle>
            {isAdmin && (
              <Link to="/birthdays" className="text-xs text-primary hover:underline flex items-center gap-1">
                View all <ArrowRight className="h-3 w-3" />
              </Link>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            {birthdaysThisMonth.length === 0 ? (
              <p className="text-sm text-muted-foreground">No birthdays this month.</p>
            ) : birthdaysThisMonth.slice(0, 5).map((m) => (
              <div key={m._id} className="flex items-start gap-3 border-l-2 border-accent pl-3">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-sm truncate">{m.firstName} {m.lastName}</div>
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <CalendarDays className="h-3 w-3" /> {format(new Date(m.dateOfBirth as string), "MMM d")}
                  </div>
                  {m.phoneNumber && (
                    <div className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Phone className="h-3 w-3" /> {m.phoneNumber}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
        </>
      )}
    </div>
  );
}

function BarRow({ label, value, subtext }: { label: string; value: number; subtext?: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-24 text-sm text-muted-foreground truncate">{label}</div>
      <div className="flex-1 h-2 rounded-full bg-muted overflow-hidden">
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
      </div>
      <div className="w-20 text-right text-xs font-medium text-muted-foreground">{subtext ?? `${value}%`}</div>
    </div>
  );
}
