import { useEffect, useMemo, useState } from "react";
import {
  addMonths, subMonths, startOfMonth, endOfMonth, startOfWeek, endOfWeek,
  eachDayOfInterval, isSameMonth, isToday, format, parseISO,
  isWithinInterval, startOfDay, endOfDay,
} from "date-fns";
import { ChevronLeft, ChevronRight, MapPin, User as UserIcon, Plus } from "lucide-react";
import { z } from "zod";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

type Event = {
  _id: string; title: string; description: string | null; location: string | null;
  category: string | null; startTime: string; endTime: string | null; leader: string | null;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const schema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  startTime: z.string().min(1, "Start time required"),
});

const emptyForm = { title: "", description: "", location: "", category: "", startTime: "", endTime: "", leader: "", repeatUntil: "" };
const MAX_OCCURRENCES = 52;

function computeWeeklyOccurrences(startTime: string, repeatUntil: string): Date[] {
  if (!startTime || !repeatUntil) return [];
  const start = new Date(startTime);
  const until = new Date(`${repeatUntil}T23:59:59`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(until.getTime()) || until < start) return [];
  const dates: Date[] = [];
  let cur = start;
  while (cur <= until && dates.length < MAX_OCCURRENCES) {
    dates.push(cur);
    cur = new Date(cur.getTime() + 7 * 24 * 60 * 60 * 1000);
  }
  return dates;
}

export default function CalendarPage() {
  const { isStaff } = useAuth();
  const [events, setEvents] = useState<Event[]>([]);
  const [month, setMonth] = useState(() => new Date());
  const [dayDialogDate, setDayDialogDate] = useState<Date | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [excludedDates, setExcludedDates] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const { events: ev } = await api.get<{ events: Event[] }>("/events");
      // Keep the Calendar for special programs — Sunday Schedule's auto-created "Preaching"
      // events and the recurring Youth Meeting are routine and shown on their own pages instead.
      setEvents(ev.filter((e) => e.category !== "Preaching" && e.title !== "Youth Meeting"));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to load events");
    }
  };
  useEffect(() => { load(); }, []);

  const days = useMemo(() => {
    const gridStart = startOfWeek(startOfMonth(month));
    const gridEnd = endOfWeek(endOfMonth(month));
    return eachDayOfInterval({ start: gridStart, end: gridEnd });
  }, [month]);

  const eventsFor = (day: Date) => events.filter((e) => {
    const start = startOfDay(parseISO(e.startTime));
    const end = endOfDay(parseISO(e.endTime ?? e.startTime));
    return isWithinInterval(day, { start, end });
  }).sort((a, b) => a.startTime.localeCompare(b.startTime));

  const now = new Date();
  const todaysEvents = useMemo(() => eventsFor(now).sort((a, b) => a.startTime.localeCompare(b.startTime)), [events]);
  const upcomingEvents = useMemo(
    () => events.filter((e) => parseISO(e.startTime) > now && !isToday(parseISO(e.startTime)))
      .sort((a, b) => a.startTime.localeCompare(b.startTime)).slice(0, 5),
    [events],
  );
  const thisMonthCount = useMemo(
    () => events.filter((e) => isSameMonth(parseISO(e.startTime), month)).length,
    [events, month],
  );
  const upcomingCount = useMemo(() => events.filter((e) => parseISO(e.startTime) > now).length, [events]);

  const occurrences = useMemo(() => computeWeeklyOccurrences(form.startTime, form.repeatUntil), [form.startTime, form.repeatUntil]);

  const openNewEvent = (day?: Date) => {
    setForm({ ...emptyForm, startTime: day ? format(day, "yyyy-MM-dd'T'HH:mm") : "" });
    setExcludedDates(new Set());
    setNewOpen(true);
  };

  const toggleOccurrence = (key: string) => {
    setExcludedDates((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const saveNewEvent = async () => {
    const parsed = schema.safeParse(form);
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);

    const start = new Date(form.startTime);
    const durationMs = form.endTime ? new Date(form.endTime).getTime() - start.getTime() : null;
    const targets = form.repeatUntil
      ? occurrences.filter((d) => !excludedDates.has(format(d, "yyyy-MM-dd")))
      : [start];
    if (targets.length === 0) return toast.error("Select at least one date to create");

    const basePayload = {
      title: form.title.trim(),
      description: form.description || null,
      location: form.location || null,
      category: form.category || null,
      leader: form.leader || null,
    };

    setSaving(true);
    try {
      const results = await Promise.allSettled(
        targets.map((occStart) => {
          const endTime = durationMs !== null ? new Date(occStart.getTime() + durationMs) : null;
          return api.post("/events", {
            ...basePayload,
            startTime: occStart.toISOString(),
            endTime: endTime ? endTime.toISOString() : null,
          });
        }),
      );
      const failed = results.filter((r) => r.status === "rejected").length;
      if (failed === 0) toast.success(targets.length > 1 ? `${targets.length} events created` : "Event created");
      else toast.error(`${targets.length - failed} created, ${failed} failed`);
      setNewOpen(false);
      load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">Calendar</h1>
          <p className="text-muted-foreground">View and manage church events.</p>
        </div>
        <div className="flex items-center gap-2">
          {isStaff && (
            <Button onClick={() => openNewEvent()}>
              <Plus className="h-4 w-4 mr-1" /> New event
            </Button>
          )}
          <Button variant="outline" onClick={() => setMonth(new Date())}>Today</Button>
          <Button size="icon" variant="outline" onClick={() => setMonth((m) => subMonths(m, 1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button size="icon" variant="outline" onClick={() => setMonth((m) => addMonths(m, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card className="border-border/60 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-border/60">
            <h2 className="font-display text-xl">{format(month, "MMMM yyyy")}</h2>
          </div>
          <div className="grid grid-cols-7 border-b border-border/60 bg-secondary/40">
            {WEEKDAYS.map((d) => (
              <div key={d} className="px-2 py-2 text-xs font-medium text-muted-foreground text-center">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day) => {
              const dayEvents = eventsFor(day);
              const inMonth = isSameMonth(day, month);
              const visible = dayEvents.slice(0, 3);
              const overflow = dayEvents.length - visible.length;
              return (
                <button
                  key={day.toISOString()}
                  onClick={() => setDayDialogDate(day)}
                  className={`min-h-[100px] border-b border-r border-border/60 p-1.5 text-left align-top hover:bg-secondary/40 transition ${!inMonth ? "bg-secondary/20 text-muted-foreground" : ""}`}
                >
                  <div className={`text-sm mb-1 inline-flex h-6 w-6 items-center justify-center rounded-full ${isToday(day) ? "bg-primary text-primary-foreground font-semibold" : ""}`}>
                    {format(day, "d")}
                  </div>
                  <div className="space-y-1">
                    {visible.map((e) => (
                      <div key={e._id} className="truncate rounded bg-primary/15 text-primary text-[11px] px-1.5 py-0.5">
                        {e.title}
                      </div>
                    ))}
                    {overflow > 0 && <div className="text-[11px] text-muted-foreground px-1.5">+{overflow} more</div>}
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="overflow-hidden border-border/60">
            <div className="bg-primary text-primary-foreground px-4 py-2.5 font-medium">Today's Events</div>
            <CardContent className="p-4 space-y-2">
              {todaysEvents.length === 0
                ? <div className="text-sm text-muted-foreground text-center py-2">No events today</div>
                : todaysEvents.map((e) => (
                  <div key={e._id} className="text-sm border-b border-border/60 last:border-0 pb-2 last:pb-0">
                    <div className="font-medium">{e.title}</div>
                    <div className="text-muted-foreground">{format(parseISO(e.startTime), "p")}</div>
                  </div>
                ))}
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-border/60">
            <div className="bg-green-600 text-white px-4 py-2.5 font-medium">Upcoming Events</div>
            <CardContent className="p-4 space-y-2">
              {upcomingEvents.length === 0
                ? <div className="text-sm text-muted-foreground text-center py-2">No upcoming events</div>
                : upcomingEvents.map((e) => (
                  <div key={e._id} className="text-sm border-b border-border/60 last:border-0 pb-2 last:pb-0">
                    <div className="font-medium">{e.title}</div>
                    <div className="text-muted-foreground">{format(parseISO(e.startTime), "EEE, MMM d · p")}</div>
                  </div>
                ))}
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-border/60">
            <div className="bg-sky-500 text-white px-4 py-2.5 font-medium">Quick Stats</div>
            <CardContent className="p-4 grid grid-cols-2 gap-2 text-center">
              <div>
                <div className="text-2xl font-semibold">{thisMonthCount}</div>
                <div className="text-xs text-muted-foreground">This Month</div>
              </div>
              <div>
                <div className="text-2xl font-semibold text-green-600">{upcomingCount}</div>
                <div className="text-xs text-muted-foreground">Upcoming</div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={!!dayDialogDate} onOpenChange={(o) => !o && setDayDialogDate(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dayDialogDate ? format(dayDialogDate, "EEEE, MMMM d, yyyy") : ""}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 max-h-[60vh] overflow-y-auto">
            {dayDialogDate && eventsFor(dayDialogDate).length === 0 && (
              <div className="text-sm text-muted-foreground text-center py-6">No events on this day.</div>
            )}
            {dayDialogDate && eventsFor(dayDialogDate).map((e) => (
              <div key={e._id} className="rounded-md border border-border/60 p-3 space-y-1">
                <div className="font-medium">{e.title}</div>
                <div className="text-sm text-muted-foreground">{format(parseISO(e.startTime), "p")}{e.endTime ? ` – ${format(parseISO(e.endTime), "p")}` : ""}</div>
                {e.location && <div className="text-sm text-muted-foreground flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{e.location}</div>}
                {e.leader && <div className="text-sm text-muted-foreground flex items-center gap-1.5"><UserIcon className="h-3.5 w-3.5" />{e.leader}</div>}
              </div>
            ))}
          </div>
          {isStaff && dayDialogDate && (
            <DialogFooter>
              <Button variant="outline" onClick={() => { const d = dayDialogDate; setDayDialogDate(null); openNewEvent(d); }}>
                <Plus className="h-4 w-4 mr-1" /> Add event on this day
              </Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New event</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Title *</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Description</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Start *</Label><Input type="datetime-local" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>End</Label><Input type="datetime-local" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Location</Label><Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Category</Label><Input placeholder="Service, Prayer, …" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></div>
            </div>
            <div className="space-y-1.5"><Label>Leader</Label><Input value={form.leader} onChange={(e) => setForm({ ...form, leader: e.target.value })} /></div>
            <div className="space-y-1.5">
              <Label>Repeat weekly until</Label>
              <Input type="date" value={form.repeatUntil} onChange={(e) => setForm({ ...form, repeatUntil: e.target.value })} />
              <p className="text-xs text-muted-foreground">
                {form.startTime
                  ? `Leave blank for a one-time event. Otherwise repeats every ${format(new Date(form.startTime), "EEEE")}.`
                  : "Leave blank for a one-time event."}
              </p>
            </div>
            {form.repeatUntil && (
              <div className="space-y-1.5">
                <Label>
                  {occurrences.length === 0
                    ? "No dates in range"
                    : `Occurrences (${occurrences.filter((d) => !excludedDates.has(format(d, "yyyy-MM-dd"))).length} of ${occurrences.length} selected)`}
                </Label>
                <div className="max-h-40 overflow-y-auto rounded-md border border-border/60 divide-y divide-border/60">
                  {occurrences.map((d) => {
                    const key = format(d, "yyyy-MM-dd");
                    const checked = !excludedDates.has(key);
                    return (
                      <label key={key} className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-secondary/40">
                        <input type="checkbox" checked={checked} onChange={() => toggleOccurrence(key)} />
                        {format(d, "EEEE, MMM d, yyyy")}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button onClick={saveNewEvent} disabled={saving}>
              {saving ? "Creating…" : occurrences.length > 0 && form.repeatUntil ? `Create ${occurrences.filter((d) => !excludedDates.has(format(d, "yyyy-MM-dd"))).length} events` : "Create event"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
