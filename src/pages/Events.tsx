import { useEffect, useMemo, useState } from "react";
import { Plus, MapPin, Calendar as CalIcon, Pencil, Trash2, User as UserIcon, ChevronLeft, ChevronRight } from "lucide-react";
import { z } from "zod";
import { format, addMonths, subMonths, isSameMonth } from "date-fns";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

const schema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional().or(z.literal("")),
  location: z.string().trim().max(200).optional().or(z.literal("")),
  category: z.string().trim().max(60).optional().or(z.literal("")),
  startTime: z.string().min(1, "Start time required"),
  endTime: z.string().optional().or(z.literal("")),
  leader: z.string().trim().max(120).optional().or(z.literal("")),
});

type Event = {
  _id: string; title: string; description: string | null; location: string | null;
  category: string | null; startTime: string; endTime: string | null; leader: string | null;
};

const empty = { title: "", description: "", location: "", category: "", startTime: "", endTime: "", leader: "" };

export default function Events() {
  const { isStaff } = useAuth();
  const [events, setEvents] = useState<Event[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [month, setMonth] = useState(() => new Date());

  const monthEvents = useMemo(
    () => events.filter((e) => isSameMonth(new Date(e.startTime), month)),
    [events, month],
  );

  const load = async () => {
    try {
      const { events: ev } = await api.get<{ events: Event[] }>("/events");
      // Sunday Schedule auto-creates a "Preaching" event behind the scenes so its own
      // Attendance button works — this page is for special programs, so hide those.
      setEvents(ev.filter((e) => e.category !== "Preaching"));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to load events");
    }
  };
  useEffect(() => { load(); }, []);

  const openNew = () => { setForm(empty); setEditing(null); setOpen(true); };
  const openEdit = (e: Event) => {
    setForm({
      title: e.title, description: e.description ?? "", location: e.location ?? "",
      category: e.category ?? "", startTime: e.startTime.slice(0, 16),
      endTime: e.endTime ? e.endTime.slice(0, 16) : "", leader: e.leader ?? "",
    });
    setEditing(e._id); setOpen(true);
  };

  const save = async () => {
    const parsed = schema.safeParse(form);
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    const payload = {
      title: form.title.trim(),
      description: form.description || null,
      location: form.location || null,
      category: form.category || null,
      startTime: new Date(form.startTime).toISOString(),
      endTime: form.endTime ? new Date(form.endTime).toISOString() : null,
      leader: form.leader || null,
    };
    try {
      if (editing) await api.patch(`/events/${editing}`, payload);
      else await api.post("/events", payload);
      toast.success(editing ? "Event updated" : "Event created");
      setOpen(false); load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to save event");
    }
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this event?")) return;
    try {
      await api.delete(`/events/${id}`);
      toast.success("Event deleted"); load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to delete event");
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">Events & Attendance</h1>
          <p className="text-muted-foreground">Plan services, gatherings, and track who joined.</p>
        </div>
        {isStaff && (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild><Button onClick={openNew}><Plus className="h-4 w-4 mr-1" /> New event</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>{editing ? "Edit event" : "New event"}</DialogTitle></DialogHeader>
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
                <div className="space-y-1.5"><Label>Leader</Label><Input placeholder="Who is leading this event" value={form.leader} onChange={(e) => setForm({ ...form, leader: e.target.value })} /></div>
              </div>
              <DialogFooter><Button onClick={save}>{editing ? "Save changes" : "Create event"}</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Button size="icon" variant="outline" onClick={() => setMonth((m) => subMonths(m, 1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <div className="rounded-full bg-secondary px-4 py-1.5 text-sm font-medium min-w-[140px] text-center">
          {format(month, "MMMM yyyy")}
        </div>
        <Button size="icon" variant="outline" onClick={() => setMonth((m) => addMonths(m, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
        {!isSameMonth(month, new Date()) && (
          <Button variant="ghost" size="sm" onClick={() => setMonth(new Date())}>Today</Button>
        )}
      </div>

      {monthEvents.length === 0 ? (
        <Card className="border-dashed border-border/70 bg-background/40">
          <CardContent className="p-10 text-center text-muted-foreground">No events in {format(month, "MMMM yyyy")}.</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {monthEvents.map((e) => {
            const upcoming = new Date(e.startTime) >= new Date();
            return (
              <Card key={e._id} className="border-border/60 hover:shadow-soft transition">
                <CardContent className="p-6 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-display text-xl">{e.title}</h3>
                        <Badge variant={upcoming ? "default" : "secondary"}>{upcoming ? "Upcoming" : "Past"}</Badge>
                        {e.category && <Badge variant="outline">{e.category}</Badge>}
                      </div>
                    </div>
                    {isStaff && (
                      <div className="flex gap-1">
                        <Button size="icon" variant="ghost" onClick={() => openEdit(e)}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" onClick={() => remove(e._id)}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    )}
                  </div>
                  <div className="text-sm space-y-1 text-muted-foreground">
                    <div className="flex items-center gap-2"><CalIcon className="h-3.5 w-3.5" />{format(new Date(e.startTime), "EEE, MMM d")}</div>
                    {e.location && <div className="flex items-center gap-2"><MapPin className="h-3.5 w-3.5" />{e.location}</div>}
                    {e.leader && <div className="flex items-center gap-2"><UserIcon className="h-3.5 w-3.5" />Leader: {e.leader}</div>}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
