import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, resolveUploadUrl } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { CalendarDays, Plus, Trash2, Pencil, UserCheck } from "lucide-react";

type Audience = "youth_service" | "main_service";

const AUDIENCES: { value: Audience; label: string }[] = [
  { value: "youth_service", label: "Youth" },
  { value: "main_service", label: "Adult" },
];

type Sermon = {
  _id: string;
  serviceDate: string;
  audience: Audience;
  serviceLabel: string | null;
  topic: string;
  scripture: string | null;
  preacherName: string;
  preacherUserId: string | null;
  isGuest: boolean;
  family: string | null;
  leader: string | null;
  leaderMemberId: string | null;
  preacherMemberId: string | null;
  gaReader: string | null;
  gaReaderMemberId: string | null;
  notes: string | null;
  eventId: string | null;
  materialUrl: string | null;
};

type GuestPreacherUser = { id: string; username: string; displayName: string | null };

const FAMILIES = ["shalom", "jireh", "mysterio", "rapha"];
const CLOSE_BY_DAYS = 30;
const isCloseBy = (iso: string) => Math.abs(new Date(iso).getTime() - Date.now()) <= CLOSE_BY_DAYS * 24 * 60 * 60 * 1000;

export default function Liturgy() {
  const { isPastor, loading, rolesLoading } = useAuth();
  if (loading || rolesLoading) return <div className="p-6 text-muted-foreground">Loading…</div>;

  return (
    <div className="max-w-7xl mx-auto p-6 space-y-6">
      <header className="rounded-2xl bg-gradient-to-br from-indigo-700 to-violet-500 text-white p-6 shadow-elevated">
        <h1 className="font-display text-3xl flex items-center gap-2">
          <CalendarDays className="h-7 w-7" /> Sunday Schedule
        </h1>
        <p className="text-white/85 mt-1 max-w-2xl">
          Plan the preaching schedule. Grant guest preachers time-bound access to their assignment.
        </p>
      </header>

      <ScheduleTab canEdit={isPastor} />
    </div>
  );
}

const emptySermon = (audience: Audience): Partial<Sermon> => ({
  serviceDate: new Date().toISOString().slice(0, 10),
  audience, topic: "", preacherName: "", leader: "", leaderMemberId: null, preacherMemberId: null,
  gaReader: "", gaReaderMemberId: null, isGuest: false,
});

function ScheduleTab({ canEdit }: { canEdit: boolean }) {
  const { user, isGuestPreacher, isStaff, isFinance, isFamilyHead, isAuxSecretary } = useAuth();
  const canMarkAttendance = isStaff || isFinance || isFamilyHead || isAuxSecretary;
  const [items, setItems] = useState<Sermon[]>([]);
  const [members, setMembers] = useState<{ id: string; full_name: string }[]>([]);
  const [guestUsers, setGuestUsers] = useState<GuestPreacherUser[]>([]);
  const [open, setOpen] = useState(false);
  const [audienceTab, setAudienceTab] = useState<Audience>("youth_service");
  const [form, setForm] = useState<Partial<Sermon> & { _id?: string }>(emptySermon(audienceTab));
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const load = async () => {
    try {
      const [{ schedule }, { members: mem }] = await Promise.all([
        api.get<{ schedule: Sermon[] }>("/liturgy/preaching-schedule"),
        api.get<{ members: { _id: string; firstName: string; lastName: string; status: string }[] }>("/members"),
      ]);
      setItems(schedule);
      setMembers(
        mem.filter((r) => r.status === "Active").map((r) => ({ id: r._id, full_name: `${r.firstName} ${r.lastName}` })),
      );
      if (canEdit) {
        const { users } = await api.get<{ users: GuestPreacherUser[] }>("/liturgy/preaching-schedule/guest-preacher-users");
        setGuestUsers(users);
      }
    } catch (e) {
      toast({ title: "Failed to load schedule", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
  };
  useEffect(() => { load(); }, []);

  const uploadMaterial = async (sermonId: string, file: File) => {
    setUploadingId(sermonId);
    try {
      await api.upload(`/sermon-materials/${sermonId}`, file);
      toast({ title: "Sermon material uploaded" });
      load();
    } catch (e) {
      toast({ title: "Upload failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
    setUploadingId(null);
  };

  const canUploadMaterial = (s: Sermon) =>
    isGuestPreacher && s.isGuest && s.preacherUserId === user?.id && new Date(s.serviceDate) >= new Date(new Date().toDateString());

  const openNew = () => { setForm(emptySermon(audienceTab)); setOpen(true); };
  const openEdit = (s: Sermon) => { setForm({ ...s }); setOpen(true); };

  const save = async () => {
    if (!form.topic || !form.preacherName || !form.serviceDate) {
      return toast({ title: "Topic, preacher and date required" });
    }
    const payload = {
      serviceDate: form.serviceDate,
      audience: form.audience ?? audienceTab,
      serviceLabel: form.serviceLabel || null,
      topic: form.topic,
      scripture: form.scripture || null,
      preacherName: form.preacherName,
      preacherUserId: form.isGuest ? form.preacherUserId || null : null,
      preacherMemberId: form.isGuest ? null : form.preacherMemberId || null,
      leader: form.leader || null,
      leaderMemberId: form.leaderMemberId || null,
      gaReader: form.gaReader || null,
      gaReaderMemberId: form.gaReaderMemberId || null,
      isGuest: !!form.isGuest,
      family: (form.family as any) || null,
      notes: form.notes || null,
    };
    try {
      if (form._id) await api.patch(`/liturgy/preaching-schedule/${form._id}`, payload);
      else await api.post("/liturgy/preaching-schedule", payload);
      toast({ title: form._id ? "Sermon updated" : "Sermon scheduled" });
      setOpen(false);
      setForm(emptySermon(audienceTab));
      load();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
  };

  const remove = async (id: string) => {
    try {
      await api.delete(`/liturgy/preaching-schedule/${id}`);
      load();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
  };

  const today = new Date(new Date().toDateString());
  // Keep this page to what's close by — the full schedule can stretch a year out, which is
  // too much to browse here at once (mirrors the Attendance page's Recent Records window).
  const visibleItems = useMemo(
    () => items.filter((i) => i.audience === audienceTab && isCloseBy(i.serviceDate)),
    [items, audienceTab],
  );
  const upcoming = useMemo(() => visibleItems.filter((i) => new Date(i.serviceDate) >= today), [visibleItems]);
  const past = useMemo(() => visibleItems.filter((i) => new Date(i.serviceDate) < today), [visibleItems]);

  return (
    <div className="space-y-6">
      <div className="flex gap-2">
        {AUDIENCES.map((a) => (
          <Button
            key={a.value}
            size="sm"
            variant={audienceTab === a.value ? "default" : "outline"}
            onClick={() => setAudienceTab(a.value)}
          >
            {a.label}
          </Button>
        ))}
      </div>

      <div className="flex justify-between items-center">
        <h3 className="font-semibold">Preaching Schedule</h3>
        {canEdit && <Button onClick={openNew}><Plus className="h-4 w-4 mr-1" /> Schedule Sermon</Button>}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{form._id ? "Edit Sermon" : "Schedule Sermon"}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Date</Label><Input type="date" value={form.serviceDate} onChange={(e) => setForm({ ...form, serviceDate: e.target.value })} /></div>
              <div>
                <Label>Audience</Label>
                <Select value={form.audience ?? audienceTab} onValueChange={(v) => setForm({ ...form, audience: v as Audience })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {AUDIENCES.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div><Label>Service Label</Label><Input value={form.serviceLabel ?? ""} onChange={(e) => setForm({ ...form, serviceLabel: e.target.value })} placeholder="e.g. Sunday 1st" /></div>

            <div><Label>Topic</Label><Input value={form.topic ?? ""} onChange={(e) => setForm({ ...form, topic: e.target.value })} /></div>
            <div><Label>Scripture</Label><Input value={form.scripture ?? ""} onChange={(e) => setForm({ ...form, scripture: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Preacher Name</Label><Input value={form.preacherName ?? ""} onChange={(e) => setForm({ ...form, preacherName: e.target.value })} /></div>
              <div>
                <Label>Leader</Label>
                <Select
                  value={form.leaderMemberId ?? "none"}
                  onValueChange={(v) => {
                    const m = v === "none" ? null : members.find((x) => x.id === v);
                    setForm({ ...form, leaderMemberId: m ? m.id : null, leader: m ? m.full_name : null });
                  }}
                >
                  <SelectTrigger><SelectValue placeholder="Select leader" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {members.map((m) => <SelectItem key={m.id} value={m.id}>{m.full_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {form.audience === "main_service" && (
            <div>
              <Label>GA Reader</Label>
              <Select
                value={form.gaReaderMemberId ?? "none"}
                onValueChange={(v) => {
                  const m = v === "none" ? null : members.find((x) => x.id === v);
                  setForm({ ...form, gaReaderMemberId: m ? m.id : null, gaReader: m ? m.full_name : null });
                }}
              >
                <SelectTrigger><SelectValue placeholder="Select GA reader" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {members.map((m) => <SelectItem key={m.id} value={m.id}>{m.full_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            )}
            {!form.isGuest && (
              <div>
                <Label>Preacher (pick from members, optional)</Label>
                <Select
                  value={form.preacherMemberId ?? "none"}
                  onValueChange={(v) => {
                    const m = v === "none" ? null : members.find((x) => x.id === v);
                    setForm({ ...form, preacherMemberId: m ? m.id : null, preacherName: m ? m.full_name : form.preacherName });
                  }}
                >
                  <SelectTrigger><SelectValue placeholder="Select member" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {members.map((m) => <SelectItem key={m.id} value={m.id}>{m.full_name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-1">
                  Selecting a member auto-fills the name above and lets them be notified/shown on the Dashboard. Leave unselected for outside speakers.
                </p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Family Pillar</Label>
                <Select value={(form.family as string) ?? "none"} onValueChange={(v) => setForm({ ...form, family: v === "none" ? null : v })}>
                  <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {FAMILIES.map((f) => <SelectItem key={f} value={f} className="capitalize">{f}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end gap-2">
                <Switch checked={!!form.isGuest} onCheckedChange={(v) => setForm({ ...form, isGuest: v })} />
                <Label>Guest preacher</Label>
              </div>
            </div>
            {form.isGuest && (
              <div>
                <Label>Guest preacher account (optional)</Label>
                <Select
                  value={form.preacherUserId ?? "none"}
                  onValueChange={(v) => setForm({ ...form, preacherUserId: v === "none" ? null : v })}
                >
                  <SelectTrigger><SelectValue placeholder="Select account" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {guestUsers.map((u) => (
                      <SelectItem key={u.id} value={u.id}>{u.displayName ?? u.username}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground mt-1">
                  Linking an account lets that guest preacher upload their own sermon materials until the service date.
                </p>
              </div>
            )}
            <div><Label>Notes</Label><Textarea value={form.notes ?? ""} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          </div>
          <DialogFooter><Button onClick={save}>Save</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Card>
        <CardHeader><CardTitle className="text-lg flex items-center gap-2"><CalendarDays className="h-5 w-5" /> Master Calendar</CardTitle></CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Preacher</TableHead>
                <TableHead>Topic</TableHead>
                <TableHead>Leader</TableHead>
                {audienceTab === "main_service" && <TableHead>GA Reader</TableHead>}
                <TableHead>Scripture</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleItems.length === 0 && (
                <TableRow><TableCell colSpan={audienceTab === "main_service" ? 7 : 6} className="text-center text-muted-foreground">No sermons scheduled.</TableCell></TableRow>
              )}
              {visibleItems.map((s) => (
                <TableRow key={s._id}>
                  <TableCell className="whitespace-nowrap">{new Date(s.serviceDate).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</TableCell>
                  <TableCell>{s.preacherName}{s.isGuest && <Badge className="ml-2 bg-amber-500 hover:bg-amber-500/90">Guest</Badge>}</TableCell>
                  <TableCell>{s.topic}</TableCell>
                  <TableCell>{s.leader ?? "—"}</TableCell>
                  {audienceTab === "main_service" && <TableCell>{s.gaReader ?? "—"}</TableCell>}
                  <TableCell>{s.scripture ?? "—"}</TableCell>
                  <TableCell>
                    {canMarkAttendance && s.eventId && (
                      <Button size="sm" variant="ghost" asChild>
                        <Link to={`/attendance?eventId=${s.eventId}`}><UserCheck className="h-4 w-4" /></Link>
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <SermonList
        title="Upcoming" rows={upcoming} canEdit={canEdit} onEdit={openEdit} onRemove={remove}
        canUploadMaterial={canUploadMaterial} onUpload={uploadMaterial} uploadingId={uploadingId}
        canMarkAttendance={canMarkAttendance}
      />
      <SermonList
        title="Past" rows={past} canEdit={canEdit} onEdit={openEdit} onRemove={remove}
        canUploadMaterial={canUploadMaterial} onUpload={uploadMaterial} uploadingId={uploadingId}
        canMarkAttendance={canMarkAttendance}
      />
    </div>
  );
}

function SermonList({
  title, rows, canEdit, onEdit, onRemove, canUploadMaterial, onUpload, uploadingId, canMarkAttendance,
}: {
  title: string; rows: Sermon[]; canEdit: boolean;
  onEdit: (s: Sermon) => void;
  onRemove: (id: string) => void;
  canUploadMaterial: (s: Sermon) => boolean;
  onUpload: (sermonId: string, file: File) => void;
  uploadingId: string | null;
  canMarkAttendance: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-medium text-muted-foreground">{title}</h4>
      <div className="grid gap-2">
        {rows.map((s) => (
          <Card key={s._id}>
            <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex-1 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm text-muted-foreground">{new Date(s.serviceDate).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
                  {s.serviceLabel && <Badge variant="secondary">{s.serviceLabel}</Badge>}
                  {s.isGuest && <Badge className="bg-amber-500 hover:bg-amber-500/90">Guest</Badge>}
                  {s.family && <Badge variant="outline" className="capitalize">{s.family}</Badge>}
                </div>
                <div className="font-semibold text-base leading-snug">{s.topic}</div>
                <div className="text-sm text-muted-foreground leading-snug">{s.preacherName}{s.scripture ? ` • ${s.scripture}` : ""}</div>
                {s.leader && <div className="text-xs text-muted-foreground">Leader: {s.leader}</div>}
                {s.gaReader && <div className="text-xs text-muted-foreground">GA Reader: {s.gaReader}</div>}
                {s.materialUrl && (
                  <a
                    href={resolveUploadUrl(s.materialUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-primary underline block"
                  >
                    View sermon material
                  </a>
                )}
                {canUploadMaterial(s) && (
                  <div className="pt-1">
                    <Label className="text-xs">Upload sermon material</Label>
                    <Input
                      type="file"
                      accept=".pdf,.doc,.docx,.ppt,.pptx,image/*"
                      disabled={uploadingId === s._id}
                      onChange={(e) => e.target.files?.[0] && onUpload(s._id, e.target.files[0])}
                    />
                  </div>
                )}
              </div>
              <div className="flex gap-1 items-start shrink-0">
                {canMarkAttendance && s.eventId && (
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`/attendance?eventId=${s.eventId}`}><UserCheck className="h-4 w-4 mr-1" /> Attendance</Link>
                  </Button>
                )}
                {canEdit && (
                  <>
                    <Button size="icon" variant="ghost" onClick={() => onEdit(s)}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => onRemove(s._id)}><Trash2 className="h-4 w-4" /></Button>
                  </>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
