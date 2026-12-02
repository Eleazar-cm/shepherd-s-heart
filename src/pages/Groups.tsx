import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { Plus, MapPin, Clock, User, Pencil, Trash2, Users } from "lucide-react";
import { z } from "zod";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import type { ScopeContext } from "@/lib/scope";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

type Member = { _id: string; firstName: string; lastName: string; status: string };

const AUXILIARIES: { value: string; label: string }[] = [
  { value: "none", label: "None" },
  { value: "choir", label: "Choir" },
  { value: "ushering_hospitality", label: "Ushering and Hospitality" },
  { value: "media_publicity", label: "Media & Publicity" },
  { value: "prayer_force", label: "Prayer Force" },
  { value: "protocol", label: "Protocol" },
  { value: "evangelism_followup", label: "Evangelism & Follow-up" },
  { value: "church_pillars", label: "Church Pillars" },
  { value: "welfare", label: "Welfare" },
  { value: "golden_age", label: "Golden Age" },
  { value: "lydia_ladies", label: "Lydia Ladies" },
  { value: "bible_study_teacher", label: "Bible Study Teacher" },
];

const SERVICES: { value: string; label: string }[] = [
  { value: "youth_service", label: "Youth Service" },
  { value: "main_service", label: "Main Service" },
  { value: "general", label: "General (both services)" },
];

const schema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional().or(z.literal("")),
  category: z.string().trim().max(60).optional().or(z.literal("")),
  leader: z.string().trim().max(100).optional().or(z.literal("")),
  meetingDay: z.string().trim().max(40).optional().or(z.literal("")),
  meetingTime: z.string().trim().max(40).optional().or(z.literal("")),
  location: z.string().trim().max(200).optional().or(z.literal("")),
  auxiliary: z.string().optional(),
  service: z.enum(["youth_service", "main_service", "general"]),
});

type Group = {
  _id: string; name: string; description: string | null; category: string | null;
  leader: string | null; meetingDay: string | null; meetingTime: string | null; location: string | null;
  auxiliary: string | null; service: "youth_service" | "main_service" | "general";
};

const empty = {
  name: "", description: "", category: "", leader: "", meetingDay: "", meetingTime: "", location: "", auxiliary: "none",
  service: "general" as "youth_service" | "main_service" | "general",
};

export default function Groups() {
  const { isStaff, isAuxSecretary, isElevated, isMediaPublicity } = useAuth();
  const [groups, setGroups] = useState<Group[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [scope, setScope] = useState<ScopeContext | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [serviceFilter, setServiceFilter] = useState<"all" | "youth_service" | "main_service">("all");

  const [membersOpen, setMembersOpen] = useState(false);
  const [membersGroup, setMembersGroup] = useState<Group | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<Set<string>>(new Set());
  const [savingMembers, setSavingMembers] = useState(false);

  const load = async () => {
    try {
      const [{ groups: list }, { members: memberList }, { scope: myScope }] = await Promise.all([
        api.get<{ groups: Group[] }>("/groups"),
        api.get<{ members: Member[] }>("/members"),
        api.get<{ scope: ScopeContext }>("/auth/me/scope"),
      ]);
      setGroups(list);
      setMembers(memberList);
      setScope(myScope);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to load groups");
    }
  };
  useEffect(() => { load(); }, []);

  const canManageThisGroup = (g: Group) =>
    isStaff || (isAuxSecretary && scope?.kind === "auxiliary" && scope.groupId === g._id);

  const openMembers = async (g: Group) => {
    setMembersGroup(g);
    try {
      const { memberIds } = await api.get<{ memberIds: string[] }>(`/groups/${g._id}/members`);
      setSelectedMemberIds(new Set(memberIds));
      setMembersOpen(true);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to load group members");
    }
  };

  const toggleMember = (id: string) => {
    setSelectedMemberIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const saveMembers = async () => {
    if (!membersGroup) return;
    setSavingMembers(true);
    try {
      await api.put(`/groups/${membersGroup._id}/members`, { memberIds: Array.from(selectedMemberIds) });
      toast.success("Members updated");
      setMembersOpen(false);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to save members");
    }
    setSavingMembers(false);
  };

  const openNew = () => { setForm(empty); setEditing(null); setOpen(true); };
  const openEdit = (g: Group) => {
    setForm({
      name: g.name, description: g.description ?? "", category: g.category ?? "",
      leader: g.leader ?? "", meetingDay: g.meetingDay ?? "", meetingTime: g.meetingTime ?? "", location: g.location ?? "",
      auxiliary: g.auxiliary ?? "none", service: g.service,
    });
    setEditing(g._id); setOpen(true);
  };

  const save = async () => {
    const parsed = schema.safeParse(form);
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    const commonFields = {
      description: form.description || null,
      leader: form.leader || null,
      meetingDay: form.meetingDay || null,
      meetingTime: form.meetingTime || null,
      location: form.location || null,
    };
    // Auxiliary Secretaries editing their own group may only send the fields above —
    // name/category/service/auxiliary are staff-only reclassification fields.
    const payload = isStaff
      ? {
          ...commonFields,
          name: form.name.trim(),
          category: form.category || null,
          auxiliary: form.auxiliary === "none" ? null : form.auxiliary,
          service: form.service,
        }
      : commonFields;
    try {
      if (editing) await api.patch(`/groups/${editing}`, payload);
      else await api.post("/groups", payload);
      toast.success(editing ? "Group updated" : "Group created");
      setOpen(false); load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to save group");
    }
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this group?")) return;
    try {
      await api.delete(`/groups/${id}`);
      toast.success("Group deleted"); load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to delete group");
    }
  };

  const filteredGroups = groups.filter((g) => serviceFilter === "all" || g.service === serviceFilter || g.service === "general");

  if (!isElevated && !isMediaPublicity) return <Navigate to="/" replace />;

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">Groups & Ministries</h1>
          <p className="text-muted-foreground">Small groups, ministries, and serving teams.</p>
        </div>
        {(isStaff || isAuxSecretary) && (
          <Dialog open={open} onOpenChange={setOpen}>
            {isStaff && (
              <DialogTrigger asChild><Button onClick={openNew}><Plus className="h-4 w-4 mr-1" /> New group</Button></DialogTrigger>
            )}
            <DialogContent>
              <DialogHeader><DialogTitle>{editing ? "Edit group" : "New group"}</DialogTitle></DialogHeader>
              <div className="space-y-3">
                {isStaff && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5"><Label>Name *</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
                    <div className="space-y-1.5"><Label>Category</Label><Input placeholder="Worship, Youth, …" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></div>
                  </div>
                )}
                <div className="space-y-1.5"><Label>Description</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
                <div className="space-y-1.5">
                  <Label>Leader</Label>
                  <Select value={form.leader || "none"} onValueChange={(v) => setForm({ ...form, leader: v === "none" ? "" : v })}>
                    <SelectTrigger><SelectValue placeholder="Select a leader" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {members.filter((m) => m.status === "Active").map((m) => (
                        <SelectItem key={m._id} value={`${m.firstName} ${m.lastName}`}>{m.firstName} {m.lastName}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5"><Label>Meeting day</Label><Input placeholder="Wednesdays" value={form.meetingDay} onChange={(e) => setForm({ ...form, meetingDay: e.target.value })} /></div>
                  <div className="space-y-1.5"><Label>Meeting time</Label><Input placeholder="7:00 PM" value={form.meetingTime} onChange={(e) => setForm({ ...form, meetingTime: e.target.value })} /></div>
                </div>
                <div className="space-y-1.5"><Label>Location</Label><Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></div>
                {isStaff && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label>Service *</Label>
                        <Select value={form.service} onValueChange={(v) => setForm({ ...form, service: v as typeof form.service })}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {SERVICES.map((s) => (<SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label>Auxiliary</Label>
                        <Select value={form.auxiliary} onValueChange={(v) => setForm({ ...form, auxiliary: v })}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {AUXILIARIES.map((a) => (<SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Every group belongs to Youth Service or Main Service — tag it General if it runs in both.
                      Tag it as one of the auxiliaries so its Auxiliary Secretary can manage its roster.
                    </p>
                  </>
                )}
              </div>
              <DialogFooter><Button onClick={save}>{editing ? "Save changes" : "Create group"}</Button></DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={serviceFilter === "all" ? "default" : "outline"} onClick={() => setServiceFilter("all")}>All</Button>
        <Button size="sm" variant={serviceFilter === "youth_service" ? "default" : "outline"} onClick={() => setServiceFilter("youth_service")}>Youth Service</Button>
        <Button size="sm" variant={serviceFilter === "main_service" ? "default" : "outline"} onClick={() => setServiceFilter("main_service")}>Main Service</Button>
      </div>

      {filteredGroups.length === 0 ? (
        <Card className="border-dashed border-border/70 bg-background/40">
          <CardContent className="p-10 text-center text-muted-foreground">No groups yet.</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredGroups.map((g) => (
            <Card key={g._id} className="border-border/60 hover:shadow-soft transition">
              <CardContent className="p-6 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-xl">{g.name}</h3>
                    <div className="flex flex-wrap gap-1 mt-1">
                      <Badge variant="outline">{SERVICES.find((s) => s.value === g.service)?.label ?? g.service}</Badge>
                      {g.category && <Badge variant="secondary">{g.category}</Badge>}
                    </div>
                  </div>
                  {canManageThisGroup(g) && (
                    <div className="flex gap-1">
                      <Button size="icon" variant="ghost" onClick={() => openEdit(g)}><Pencil className="h-4 w-4" /></Button>
                      {isStaff && <Button size="icon" variant="ghost" onClick={() => remove(g._id)}><Trash2 className="h-4 w-4" /></Button>}
                    </div>
                  )}
                </div>
                {g.description && <p className="text-sm text-muted-foreground">{g.description}</p>}
                <div className="text-sm space-y-1 text-muted-foreground">
                  {g.leader && <div className="flex items-center gap-2"><User className="h-3.5 w-3.5" />{g.leader}</div>}
                  {(g.meetingDay || g.meetingTime) && <div className="flex items-center gap-2"><Clock className="h-3.5 w-3.5" />{[g.meetingDay, g.meetingTime].filter(Boolean).join(" · ")}</div>}
                  {g.location && <div className="flex items-center gap-2"><MapPin className="h-3.5 w-3.5" />{g.location}</div>}
                </div>
                {canManageThisGroup(g) && (
                  <Button variant="secondary" size="sm" onClick={() => openMembers(g)}>
                    <Users className="h-4 w-4 mr-1" /> Manage members
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={membersOpen} onOpenChange={setMembersOpen}>
        <DialogContent className="max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>Members — {membersGroup?.name}</DialogTitle></DialogHeader>
          {members.length === 0 ? (
            <p className="text-sm text-muted-foreground">Add members first.</p>
          ) : (
            <div className="space-y-2">
              {members.map((m) => (
                <label key={m._id} className="flex items-center gap-3 p-2 rounded-md hover:bg-muted/50 cursor-pointer">
                  <Checkbox checked={selectedMemberIds.has(m._id)} onCheckedChange={() => toggleMember(m._id)} />
                  <span>{m.firstName} {m.lastName}</span>
                </label>
              ))}
            </div>
          )}
          <DialogFooter>
            <div className="text-sm text-muted-foreground mr-auto self-center">{selectedMemberIds.size} member(s)</div>
            <Button onClick={saveMembers} disabled={savingMembers}>{savingMembers ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
