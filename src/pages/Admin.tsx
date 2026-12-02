import { useEffect, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { api, ApiError } from "@/lib/api";
import { useAuth, type Role } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import { ShieldCheck, Trash2, Plus, KeyRound, Pencil, UserPlus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { format } from "date-fns";

type AuxValue =
  | "choir" | "ushering_hospitality" | "media_publicity" | "prayer_force" | "protocol"
  | "evangelism_followup" | "church_pillars" | "welfare" | "golden_age" | "lydia_ladies" | "bible_study_teacher";
type FamilyValue = "SHALOM" | "JIREH" | "MYSTERIO" | "RAPHA";

const AUX: { value: AuxValue; label: string }[] = [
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

const FAMILIES: FamilyValue[] = ["SHALOM", "JIREH", "MYSTERIO", "RAPHA"];

const ROLE_OPTIONS: Role[] = [
  "admin", "pastor", "finance", "family_head", "aux_secretary", "guest_preacher", "staff", "media_publicity",
];

const roleLabel = (r: Role) =>
  ({
    admin: "Admin",
    pastor: "Senior Pastor",
    finance: "Finance",
    family_head: "Family Head",
    aux_secretary: "Auxiliary Secretary",
    guest_preacher: "Guest Preacher",
    staff: "Staff",
    media_publicity: "Media & Publicity",
  } as Record<Role, string>)[r];

interface UserRow {
  id: string;
  username: string;
  displayName: string | null;
  roles: Role[];
  memberId: string | null;
}

interface AuxSec {
  _id: string;
  userId: string;
  auxiliary: AuxValue;
}

interface FamilyHeadRow {
  _id: string;
  userId: string;
  family: FamilyValue;
}

interface Sermon {
  _id: string;
  topic: string;
  serviceDate: string;
  isGuest: boolean;
}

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

export default function Admin() {
  const { roles, loading, rolesLoading } = useAuth();
  const isAdmin = roles.includes("admin");
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") ?? "roles";
  const [users, setUsers] = useState<UserRow[]>([]);
  const [pins, setPins] = useState<Record<string, string | null>>({});
  const [showPins, setShowPins] = useState(false);
  const [auxSecs, setAuxSecs] = useState<AuxSec[]>([]);
  const [familyHeads, setFamilyHeads] = useState<FamilyHeadRow[]>([]);
  const [guestSermons, setGuestSermons] = useState<Sermon[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fetching, setFetching] = useState(true);

  const [newSecUser, setNewSecUser] = useState("");
  const [newSecAux, setNewSecAux] = useState<AuxValue>("choir");

  const [newHeadUser, setNewHeadUser] = useState("");
  const [newHeadFamily, setNewHeadFamily] = useState<FamilyValue>("SHALOM");

  const [pwUser, setPwUser] = useState<UserRow | null>(null);
  const [newPw, setNewPw] = useState("");
  const [editUser, setEditUser] = useState<UserRow | null>(null);
  const [editName, setEditName] = useState("");
  const [delUser, setDelUser] = useState<UserRow | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplay, setNewDisplay] = useState("");
  const [newUserPin, setNewUserPin] = useState("");
  const [newUserRole, setNewUserRole] = useState<Role>("staff");
  const [newUserFamily, setNewUserFamily] = useState<FamilyValue>("SHALOM");
  const [newUserAux, setNewUserAux] = useState<AuxValue>("choir");
  const [newUserScheduleId, setNewUserScheduleId] = useState("");
  const [newMemberId, setNewMemberId] = useState("");

  const linkedMemberIds = useMemo(() => new Set(users.map((u) => u.memberId).filter((id): id is string => !!id)), [users]);
  const availableMembers = useMemo(
    () => members.filter((m) => m.status === "Active" && !linkedMemberIds.has(m._id)),
    [members, linkedMemberIds],
  );

  const pickMemberForAccount = (memberId: string) => {
    if (memberId === "none") { setNewMemberId(""); return; }
    const m = members.find((x) => x._id === memberId);
    if (!m) return;
    const slug = `${m.firstName}.${m.lastName}`.toLowerCase().replace(/[^a-z0-9_.-]/g, "");
    setNewMemberId(memberId);
    setNewDisplay(`${m.firstName} ${m.lastName}`);
    setNewUsername(slug);
  };

  const createAccount = async () => {
    if (!/^[a-z0-9_.-]{3,40}$/.test(newUsername.trim().toLowerCase()))
      return toast({ title: "Username must be 3-40 chars (a-z, 0-9, . _ -)" });
    if (!/^\d{4}$/.test(newUserPin))
      return toast({ title: "PIN must be exactly 4 digits" });
    setActionBusy(true);
    try {
      await api.post("/admin/users", {
        username: newUsername.trim().toLowerCase(),
        pin: newUserPin,
        displayName: newDisplay || newUsername.trim().toLowerCase(),
        role: newUserRole,
        ...(newUserRole === "family_head" ? { family: newUserFamily } : {}),
        ...(newUserRole === "aux_secretary" ? { auxiliary: newUserAux } : {}),
        ...(newUserRole === "guest_preacher" && newUserScheduleId ? { preachingScheduleId: newUserScheduleId } : {}),
        ...(newMemberId ? { memberId: newMemberId } : {}),
      });
      toast({ title: "Account created", description: `Username: ${newUsername.trim().toLowerCase()} · PIN: ${newUserPin}` });
      setCreateOpen(false);
      setNewUsername(""); setNewDisplay(""); setNewUserPin(""); setNewUserRole("staff");
      setNewUserFamily("SHALOM"); setNewUserAux("choir"); setNewUserScheduleId(""); setNewMemberId("");
      await load();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
    setActionBusy(false);
  };

  const resetPassword = async () => {
    if (!pwUser || !/^\d{4}$/.test(newPw)) return toast({ title: "PIN must be exactly 4 digits" });
    setActionBusy(true);
    try {
      await api.post(`/admin/users/${pwUser.id}/reset-pin`, { pin: newPw });
      toast({ title: "PIN reset" });
      setPwUser(null); setNewPw("");
    } catch (e) {
      toast({ title: "Failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
    setActionBusy(false);
  };

  const saveProfile = async () => {
    if (!editUser) return;
    setActionBusy(true);
    try {
      await api.patch(`/admin/users/${editUser.id}`, { displayName: editName });
      toast({ title: "Profile updated" });
      setEditUser(null);
      await load();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
    setActionBusy(false);
  };

  const deleteUser = async () => {
    if (!delUser) return;
    setActionBusy(true);
    try {
      await api.delete(`/admin/users/${delUser.id}`);
      toast({ title: "User deleted" });
      setDelUser(null);
      await load();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
    setActionBusy(false);
  };

  const load = async () => {
    setFetching(true);
    try {
      const [{ users: userRows }, { auxiliarySecretaries }, { familyHeads: headRows }, { members }, { schedule }] = await Promise.all([
        api.get<{ users: UserRow[] }>("/admin/users"),
        api.get<{ auxiliarySecretaries: AuxSec[] }>("/admin/auxiliary-secretaries"),
        api.get<{ familyHeads: FamilyHeadRow[] }>("/admin/family-heads"),
        api.get<{ members: Member[] }>("/members"),
        api.get<{ schedule: Sermon[] }>("/liturgy/preaching-schedule"),
      ]);
      setUsers(userRows);
      setAuxSecs(auxiliarySecretaries);
      setFamilyHeads(headRows);
      setGuestSermons(schedule.filter((s) => s.isGuest));
      setMembers(members);
      try {
        const { pins: pinRows } = await api.get<{ pins: { id: string; pin: string | null }[] }>("/admin/users/pins");
        const m: Record<string, string | null> = {};
        pinRows.forEach((p) => { m[p.id] = p.pin; });
        setPins(m);
      } catch { /* ignore */ }
    } catch (e) {
      toast({ title: "Failed to load", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
    setFetching(false);
  };

  useEffect(() => { if (isAdmin) void load(); }, [isAdmin]);

  if (loading || rolesLoading) return <div className="p-6 text-muted-foreground">Loading…</div>;
  if (!isAdmin) return <Navigate to="/" replace />;

  const setPrimaryRole = async (userId: string, newRole: Role) => {
    setBusyId(userId);
    try {
      await api.put(`/admin/users/${userId}/role`, { role: newRole });
      toast({ title: "Role updated", description: `User is now ${roleLabel(newRole)}.` });
      await load();
    } catch (e) {
      toast({ title: "Update failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
    setBusyId(null);
  };

  const userName = (uid: string) =>
    users.find((u) => u.id === uid)?.displayName ?? uid.slice(0, 8);

  const addAuxSec = async () => {
    if (!newSecUser) return toast({ title: "Pick a user" });
    try {
      await api.post("/admin/auxiliary-secretaries", { userId: newSecUser, auxiliary: newSecAux });
      toast({ title: "Secretary assigned" });
      setNewSecUser("");
      await load();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
  };
  const removeAuxSec = async (id: string) => {
    try {
      await api.delete(`/admin/auxiliary-secretaries/${id}`);
      await load();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
  };

  const addFamilyHead = async () => {
    if (!newHeadUser) return toast({ title: "Pick a user" });
    try {
      await api.post("/admin/family-heads", { userId: newHeadUser, family: newHeadFamily });
      toast({ title: "Family head assigned" });
      setNewHeadUser("");
      await load();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
  };
  const removeFamilyHead = async (id: string) => {
    try {
      await api.delete(`/admin/family-heads/${id}`);
      await load();
    } catch (e) {
      toast({ title: "Failed", description: e instanceof ApiError ? e.message : undefined, variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6 p-6 max-w-6xl mx-auto">
      <div className="flex items-center gap-3">
        <ShieldCheck className="h-6 w-6 text-primary" />
        <div>
          <h1 className="font-display text-2xl">Admin</h1>
          <p className="text-sm text-muted-foreground">
            Manage user accounts and role assignments.
          </p>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setSearchParams(v === "roles" ? {} : { tab: v })}>
        <TabsList>
          <TabsTrigger value="roles">User Roles</TabsTrigger>
          <TabsTrigger value="secretaries">Auxiliary Secretaries</TabsTrigger>
          <TabsTrigger value="family-heads">Family Heads</TabsTrigger>
        </TabsList>

        <TabsContent value="roles" className="mt-4">
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle>Users ({users.length})</CardTitle>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setShowPins((s) => !s)}>
                  {showPins ? "Hide PINs" : "Show PINs"}
                </Button>
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <UserPlus className="h-4 w-4 mr-1" />Create account
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {fetching ? <div className="text-muted-foreground">Loading users…</div>
                : users.length === 0 ? <div className="text-muted-foreground">No users found.</div>
                : (
                  <div className="divide-y">
                    {users.map((u) => (
                      <div key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0">
                          <div className="truncate font-medium">{u.displayName ?? "Unnamed user"}</div>
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            {u.roles.map((r) => (
                              <Badge key={r} variant="secondary" className="text-[10px]">{roleLabel(r)}</Badge>
                            ))}
                            <span className="text-[10px] text-muted-foreground ml-2">
                              PIN: <span className="font-mono">{showPins ? (pins[u.id] ?? "—") : "••••"}</span>
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            value={u.roles[0] ?? "staff"}
                            onValueChange={(v) => setPrimaryRole(u.id, v as Role)}
                            disabled={busyId === u.id}
                          >
                            <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {ROLE_OPTIONS.map((r) => (
                                <SelectItem key={r} value={r}>{roleLabel(r)}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button size="icon" variant="ghost" title="Edit name"
                            onClick={() => { setEditUser(u); setEditName(u.displayName ?? ""); }}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button size="icon" variant="ghost" title="Reset password"
                            onClick={() => { setPwUser(u); setNewPw(""); }}>
                            <KeyRound className="h-4 w-4" />
                          </Button>
                          <Button size="icon" variant="ghost" title="Delete user"
                            onClick={() => setDelUser(u)}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              <div className="mt-4">
                <Button variant="outline" size="sm" onClick={load} disabled={fetching}>Refresh</Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="secretaries" className="mt-4">
          <Card>
            <CardHeader><CardTitle>Auxiliary Secretaries</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid md:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                <div>
                  <label className="text-xs text-muted-foreground">User</label>
                  <Select value={newSecUser} onValueChange={setNewSecUser}>
                    <SelectTrigger><SelectValue placeholder="Select user" /></SelectTrigger>
                    <SelectContent>
                      {users.map((u) => (
                        <SelectItem key={u.id} value={u.id}>{u.displayName ?? u.id.slice(0, 8)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Auxiliary</label>
                  <Select value={newSecAux} onValueChange={(v) => setNewSecAux(v as AuxValue)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {AUX.map((a) => (<SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>))}
                    </SelectContent>
                  </Select>
                </div>
                <Button onClick={addAuxSec}><Plus className="h-4 w-4 mr-1" />Assign</Button>
              </div>
              <div className="divide-y border rounded-md">
                {auxSecs.length === 0 && <div className="p-4 text-sm text-muted-foreground">No assignments yet.</div>}
                {auxSecs.map((s) => (
                  <div key={s._id} className="flex items-center justify-between p-3">
                    <div>
                      <div className="font-medium">{userName(s.userId)}</div>
                      <div className="text-xs text-muted-foreground">
                        {AUX.find((a) => a.value === s.auxiliary)?.label}
                      </div>
                    </div>
                    <Button size="icon" variant="ghost" onClick={() => removeAuxSec(s._id)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="family-heads" className="mt-4">
          <Card>
            <CardHeader><CardTitle>Family Heads</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid md:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                <div>
                  <label className="text-xs text-muted-foreground">User</label>
                  <Select value={newHeadUser} onValueChange={setNewHeadUser}>
                    <SelectTrigger><SelectValue placeholder="Select user" /></SelectTrigger>
                    <SelectContent>
                      {users.map((u) => (
                        <SelectItem key={u.id} value={u.id}>{u.displayName ?? u.id.slice(0, 8)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Family</label>
                  <Select value={newHeadFamily} onValueChange={(v) => setNewHeadFamily(v as FamilyValue)}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {FAMILIES.map((f) => (<SelectItem key={f} value={f}>{f}</SelectItem>))}
                    </SelectContent>
                  </Select>
                </div>
                <Button onClick={addFamilyHead}><Plus className="h-4 w-4 mr-1" />Assign</Button>
              </div>
              <div className="divide-y border rounded-md">
                {familyHeads.length === 0 && <div className="p-4 text-sm text-muted-foreground">No assignments yet.</div>}
                {familyHeads.map((h) => (
                  <div key={h._id} className="flex items-center justify-between p-3">
                    <div>
                      <div className="font-medium">{userName(h.userId)}</div>
                      <div className="text-xs text-muted-foreground">{h.family}</div>
                    </div>
                    <Button size="icon" variant="ghost" onClick={() => removeFamilyHead(h._id)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={!!editUser} onOpenChange={(o) => !o && setEditUser(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit user</DialogTitle></DialogHeader>
          <div className="space-y-2">
            <Label>Display name</Label>
            <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditUser(null)}>Cancel</Button>
            <Button onClick={saveProfile} disabled={actionBusy}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pwUser} onOpenChange={(o) => !o && setPwUser(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reset PIN</DialogTitle></DialogHeader>
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Set a new 4-digit PIN for <span className="font-medium text-foreground">{pwUser?.displayName ?? "this user"}</span>.
            </p>
            <Label>New PIN</Label>
            <Input
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="1234"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPwUser(null)}>Cancel</Button>
            <Button onClick={resetPassword} disabled={actionBusy || newPw.length !== 4}>Reset PIN</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!delUser} onOpenChange={(o) => !o && setDelUser(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this user?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes <span className="font-medium">{delUser?.displayName ?? "the user"}</span>'s account.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={deleteUser} disabled={actionBusy}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create user account</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Link to member (optional)</Label>
              <Select value={newMemberId || "none"} onValueChange={pickMemberForAccount}>
                <SelectTrigger><SelectValue placeholder="Select a member" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">— No member link —</SelectItem>
                  {availableMembers.map((m) => (
                    <SelectItem key={m._id} value={m._id}>{m.firstName} {m.lastName}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Picking a member fills in the name/username below — you can still edit them.</p>
            </div>
            <div className="space-y-1">
              <Label>Display name</Label>
              <Input value={newDisplay} onChange={(e) => setNewDisplay(e.target.value)} placeholder="Jane Doe" />
            </div>
            <div className="space-y-1">
              <Label>Username</Label>
              <Input
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ""))}
                placeholder="jane.doe"
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">Lowercase letters, numbers, . _ - (3-40 chars)</p>
            </div>
            <div className="space-y-1">
              <Label>PIN</Label>
              <Input
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                value={newUserPin}
                onChange={(e) => setNewUserPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="1234"
              />
            </div>
            <div className="space-y-1">
              <Label>Role</Label>
              <Select value={newUserRole} onValueChange={(v) => setNewUserRole(v as Role)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map((r) => (
                    <SelectItem key={r} value={r}>{roleLabel(r)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {newUserRole === "family_head" && (
              <div className="space-y-1">
                <Label>Family</Label>
                <Select value={newUserFamily} onValueChange={(v) => setNewUserFamily(v as FamilyValue)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {FAMILIES.map((f) => (<SelectItem key={f} value={f}>{f}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {newUserRole === "aux_secretary" && (
              <div className="space-y-1">
                <Label>Auxiliary</Label>
                <Select value={newUserAux} onValueChange={(v) => setNewUserAux(v as AuxValue)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {AUX.map((a) => (<SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {newUserRole === "guest_preacher" && (
              <div className="space-y-1">
                <Label>Preaching slot (optional)</Label>
                <Select value={newUserScheduleId} onValueChange={setNewUserScheduleId}>
                  <SelectTrigger><SelectValue placeholder="Select slot" /></SelectTrigger>
                  <SelectContent>
                    {guestSermons.map((s) => (
                      <SelectItem key={s._id} value={s._id}>
                        {s.topic} — {format(new Date(s.serviceDate), "d MMM yyyy")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={createAccount} disabled={actionBusy}>Create account</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
