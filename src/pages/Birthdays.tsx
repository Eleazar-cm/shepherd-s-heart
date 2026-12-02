import { useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { api, ApiError, resolveUploadUrl } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { Cake, PartyPopper, MessageCircle, Mail } from "lucide-react";
import { format } from "date-fns";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

interface Member {
  _id: string;
  firstName: string;
  lastName: string;
  status: string;
  dateOfBirth: string | null;
  phoneNumber: string | null;
  email: string | null;
  photoUrl: string | null;
  family: string | null;
}

const UPCOMING_WINDOW_DAYS = 30;

function nextBirthday(dateOfBirth: string, today: Date) {
  const [birthYear, month, day] = dateOfBirth.slice(0, 10).split("-").map(Number);
  let next = new Date(today.getFullYear(), month - 1, day);
  next.setHours(0, 0, 0, 0);
  if (next < today) next = new Date(today.getFullYear() + 1, month - 1, day);
  const daysUntil = Math.round((next.getTime() - today.getTime()) / 86_400_000);
  const turningAge = next.getFullYear() - birthYear;
  return { daysUntil, turningAge };
}

export default function Birthdays() {
  const { roles, loading, rolesLoading } = useAuth();
  const isAdmin = roles.includes("admin");
  const [birthdayMembers, setBirthdayMembers] = useState<Member[]>([]);
  const [fetching, setFetching] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());

  const load = async () => {
    setFetching(true);
    try {
      const { members } = await api.get<{ members: Member[] }>("/members");
      setBirthdayMembers(members.filter((m) => m.status === "Active" && m.dateOfBirth));
    } catch (e) {
      toast({ title: "Failed to load", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
    setFetching(false);
  };

  useEffect(() => { if (isAdmin) void load(); }, [isAdmin]);

  const { todayBirthdays, upcomingBirthdays } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const withDates = birthdayMembers.map((m) => ({ ...m, ...nextBirthday(m.dateOfBirth!, today) }));
    return {
      todayBirthdays: withDates.filter((m) => m.daysUntil === 0),
      upcomingBirthdays: withDates
        .filter((m) => m.daysUntil > 0 && m.daysUntil <= UPCOMING_WINDOW_DAYS)
        .sort((a, b) => a.daysUntil - b.daysUntil),
    };
  }, [birthdayMembers]);

  // Browse everyone with a birthday in a chosen calendar month, not just what's coming up next —
  // shows the age they turn (or turned) this year for that month, past or future.
  const monthBirthdays = useMemo(() => {
    const year = new Date().getFullYear();
    return birthdayMembers
      .map((m) => {
        const [birthYear, month, day] = m.dateOfBirth!.slice(0, 10).split("-").map(Number);
        return { ...m, month: month - 1, day, turningAge: year - birthYear };
      })
      .filter((m) => m.month === selectedMonth)
      .sort((a, b) => a.day - b.day);
  }, [birthdayMembers, selectedMonth]);

  if (loading || rolesLoading) return <div className="p-6 text-muted-foreground">Loading…</div>;
  if (!isAdmin) return <Navigate to="/" replace />;

  return (
    <div className="space-y-6 p-6 max-w-6xl mx-auto">
      <div className="flex items-center gap-3">
        <Cake className="h-6 w-6 text-primary" />
        <div>
          <h1 className="font-display text-2xl">Birthdays</h1>
          <p className="text-sm text-muted-foreground">See who's celebrating today and coming up this month.</p>
        </div>
      </div>

      {fetching ? <div className="text-muted-foreground">Loading birthdays…</div> : (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="border-none bg-gradient-to-br from-pink-500 to-rose-500 text-white shadow-elevated">
              <CardContent className="p-5 flex items-center gap-4">
                <PartyPopper className="h-8 w-8" />
                <div>
                  <div className="text-3xl font-semibold">{todayBirthdays.length}</div>
                  <div className="text-sm text-white/90">Birthday{todayBirthdays.length === 1 ? "" : "s"} today</div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-5 flex items-center gap-4">
                <Cake className="h-8 w-8 text-primary" />
                <div>
                  <div className="text-3xl font-semibold">{upcomingBirthdays.length}</div>
                  <div className="text-sm text-muted-foreground">Coming up in the next {UPCOMING_WINDOW_DAYS} days</div>
                </div>
              </CardContent>
            </Card>
          </div>

          {todayBirthdays.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <PartyPopper className="h-5 w-5 text-rose-500" /> Celebrating today
                </CardTitle>
              </CardHeader>
              <CardContent className="divide-y">
                {todayBirthdays.map((m) => (
                  <BirthdayRow key={m._id} member={m} celebrateToday />
                ))}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader><CardTitle>Upcoming (next {UPCOMING_WINDOW_DAYS} days)</CardTitle></CardHeader>
            <CardContent className="divide-y">
              {upcomingBirthdays.length === 0
                ? <div className="text-muted-foreground py-6 text-center">No birthdays coming up.</div>
                : upcomingBirthdays.map((m) => <BirthdayRow key={m._id} member={m} />)}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3 flex-wrap">
              <CardTitle>Browse by month</CardTitle>
              <Select value={String(selectedMonth)} onValueChange={(v) => setSelectedMonth(Number(v))}>
                <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MONTHS.map((name, i) => (
                    <SelectItem key={name} value={String(i)}>{name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </CardHeader>
            <CardContent className="divide-y">
              {monthBirthdays.length === 0
                ? <div className="text-muted-foreground py-6 text-center">No birthdays in {MONTHS[selectedMonth]}.</div>
                : monthBirthdays.map((m) => <MonthBirthdayRow key={m._id} member={m} />)}
            </CardContent>
          </Card>

          <Button variant="outline" size="sm" onClick={load} disabled={fetching}>Refresh</Button>
        </div>
      )}
    </div>
  );
}

function BirthdayRow({
  member, celebrateToday,
}: {
  member: Member & { daysUntil: number; turningAge: number };
  celebrateToday?: boolean;
}) {
  const [sendingEmail, setSendingEmail] = useState(false);
  const name = `${member.firstName} ${member.lastName}`;
  const initials = `${member.firstName[0] ?? ""}${member.lastName[0] ?? ""}`.toUpperCase();
  const [, month, day] = member.dateOfBirth!.slice(0, 10).split("-").map(Number);
  const dateLabel = format(new Date(2000, month - 1, day), "MMM d");
  const wishMessage = `Happy birthday, ${member.firstName}! 🎉 Wishing you a joyful year ahead from all of us at church.`;
  const wishText = encodeURIComponent(wishMessage);

  const sendEmailWish = async () => {
    if (!member.email) return;
    setSendingEmail(true);
    try {
      await api.post("/email/send", { to: member.email, subject: `Happy Birthday, ${member.firstName}!`, text: wishMessage });
      toast({ title: "Birthday email sent", description: `Sent to ${member.firstName}.` });
    } catch (e) {
      toast({ title: "Failed to send", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
    setSendingEmail(false);
  };

  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3 min-w-0">
        <Avatar>
          {member.photoUrl && <AvatarImage src={resolveUploadUrl(member.photoUrl)} alt={name} />}
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className="font-medium truncate">{name}</div>
          <div className="text-xs text-muted-foreground">{member.family ?? "No Family"} · Turning {member.turningAge}</div>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Badge variant={celebrateToday ? "default" : "outline"} className="whitespace-nowrap">
          {celebrateToday ? "Today!" : member.daysUntil === 1 ? "Tomorrow" : `${dateLabel} · in ${member.daysUntil}d`}
        </Badge>
        {member.phoneNumber && (
          <Button size="icon" variant="ghost" title="Send birthday wishes by SMS" asChild>
            <a href={`sms:${member.phoneNumber}?body=${wishText}`}>
              <MessageCircle className="h-4 w-4" />
            </a>
          </Button>
        )}
        {member.email && (
          <Button size="icon" variant="ghost" title="Send birthday wishes by email" disabled={sendingEmail} onClick={sendEmailWish}>
            <Mail className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

// Used by the "Browse by month" list — no countdown badge, since a chosen month can be
// entirely in the past (this year) or entirely upcoming, unlike the rolling 30-day view.
function MonthBirthdayRow({ member }: { member: Member & { day: number; turningAge: number } }) {
  const [sendingEmail, setSendingEmail] = useState(false);
  const name = `${member.firstName} ${member.lastName}`;
  const initials = `${member.firstName[0] ?? ""}${member.lastName[0] ?? ""}`.toUpperCase();
  const [, month] = member.dateOfBirth!.slice(0, 10).split("-").map(Number);
  const dateLabel = format(new Date(2000, month - 1, member.day), "MMM d");
  const wishMessage = `Happy birthday, ${member.firstName}! 🎉 Wishing you a joyful year ahead from all of us at church.`;
  const wishText = encodeURIComponent(wishMessage);

  const sendEmailWish = async () => {
    if (!member.email) return;
    setSendingEmail(true);
    try {
      await api.post("/email/send", { to: member.email, subject: `Happy Birthday, ${member.firstName}!`, text: wishMessage });
      toast({ title: "Birthday email sent", description: `Sent to ${member.firstName}.` });
    } catch (e) {
      toast({ title: "Failed to send", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
    setSendingEmail(false);
  };

  return (
    <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3 min-w-0">
        <Avatar>
          {member.photoUrl && <AvatarImage src={resolveUploadUrl(member.photoUrl)} alt={name} />}
          <AvatarFallback>{initials}</AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <div className="font-medium truncate">{name}</div>
          <div className="text-xs text-muted-foreground">{member.family ?? "No Family"} · Turning {member.turningAge}</div>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Badge variant="outline" className="whitespace-nowrap">{dateLabel}</Badge>
        {member.phoneNumber && (
          <Button size="icon" variant="ghost" title="Send birthday wishes by SMS" asChild>
            <a href={`sms:${member.phoneNumber}?body=${wishText}`}>
              <MessageCircle className="h-4 w-4" />
            </a>
          </Button>
        )}
        {member.email && (
          <Button size="icon" variant="ghost" title="Send birthday wishes by email" disabled={sendingEmail} onClick={sendEmailWish}>
            <Mail className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
