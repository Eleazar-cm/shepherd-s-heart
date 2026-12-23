import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Search, Pencil, Trash2, Eye, Users, UserCheck, UserPlus, User, Mail, Phone, MapPin, Camera, Calendar as CalendarIcon, Printer, Upload } from "lucide-react";
import { z } from "zod";
import { api, ApiError, resolveUploadUrl } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import MembersImportDialog from "@/components/MembersImportDialog";
import { toast } from "sonner";

const FAMILIES = ["SHALOM", "JIREH", "MYSTERIO", "RAPHA"] as const;
const STATUSES = ["Active", "Inactive", "Dormant", "Deceased", "Removed"] as const;
const GENDERS = ["Male", "Female"] as const;
const MARITAL = ["Single", "Married", "Divorced", "Widowed"] as const;
const AGE_GROUPS = ["youth", "adult"] as const;
const CHURCH_ROLES = ["Member", "Pastor", "Elder", "Deacon", "Family Head", "Aux Secretary", "Finance", "Choir Lead", "Usher Lead", "Media Lead", "Youth Lead"] as const;
type Family = typeof FAMILIES[number];
type Status = typeof STATUSES[number];
type AgeGroup = typeof AGE_GROUPS[number];

const schema = z
  .object({
    firstName: z.string().trim().min(1, "First name required").max(100),
    lastName: z.string().trim().min(1, "Last name required").max(100),
    phoneNumber: z.string().trim().min(1, "Phone required").max(20),
    email: z.string().trim().email().max(100).optional().or(z.literal("")),
    family: z.enum(FAMILIES).nullable(),
    status: z.enum(STATUSES),
    ageGroup: z.enum(AGE_GROUPS).nullable(),
    churchRole: z.string(),
  })
  .superRefine((data, ctx) => {
    // Pastors aren't attached to any of the four families or an age group — everyone else needs both.
    if (data.churchRole !== "Pastor" && !data.family) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Family is required", path: ["family"] });
    }
    if (data.churchRole !== "Pastor" && !data.ageGroup) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Age group is required", path: ["ageGroup"] });
    }
  });

type Member = {
  _id: string;
  firstName: string;
  lastName: string;
  phoneNumber: string | null;
  email: string | null;
  family: Family | null;
  status: Status;
  ageGroup?: AgeGroup | null;
  gender?: string | null;
  maritalStatus?: string | null;
  dateOfBirth?: string | null;
  occupation?: string | null;
  address?: string | null;
  photoUrl?: string | null;
  churchRole?: string | null;
  createdAt?: string;
};

const empty = {
  firstName: "", lastName: "", phoneNumber: "", email: "",
  family: "SHALOM" as Family | null, status: "Active" as Status,
  ageGroup: "youth" as AgeGroup | null,
  gender: "", maritalStatus: "", dateOfBirth: "",
  occupation: "", address: "", photoUrl: "", churchRole: "Member",
};

export default function Members() {
  const { isStaff, isFamilyHead } = useAuth();
  const canSeeDetails = isStaff || isFamilyHead;
  const [members, setMembers] = useState<Member[]>([]);
  const [q, setQ] = useState("");
  const [familyFilter, setFamilyFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [ageFilter, setAgeFilter] = useState<string>("all");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const uploadPhoto = async (file: File) => {
    if (!file.type.startsWith("image/")) return toast.error("Please choose an image file");
    if (file.size > 5 * 1024 * 1024) return toast.error("Image must be under 5MB");
    setUploading(true);
    try {
      const { url } = await api.upload<{ url: string }>("/uploads/member-photo", file);
      setForm((f) => ({ ...f, photoUrl: url }));
      toast.success("Photo uploaded");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const load = async () => {
    try {
      const { members: list } = await api.get<{ members: Member[] }>("/members");
      setMembers(list);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to load members");
    }
  };

  useEffect(() => { load(); }, []);

  const openNew = () => { setForm(empty); setEditing(null); setOpen(true); };
  const openEdit = (m: Member) => {
    setForm({
      firstName: m.firstName,
      lastName: m.lastName,
      phoneNumber: m.phoneNumber ?? "",
      email: m.email ?? "",
      family: m.family,
      status: m.status,
      ageGroup: (m.churchRole === "Pastor" ? null : (m.ageGroup ?? "youth")) as AgeGroup | null,
      gender: m.gender ?? "",
      maritalStatus: m.maritalStatus ?? "",
      dateOfBirth: m.dateOfBirth ? m.dateOfBirth.slice(0, 10) : "",
      occupation: m.occupation ?? "",
      address: m.address ?? "",
      photoUrl: m.photoUrl ?? "",
      churchRole: m.churchRole ?? "Member",
    });
    setEditing(m._id);
    setOpen(true);
  };

  const save = async () => {
    const parsed = schema.safeParse(form);
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    const payload = {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      phoneNumber: form.phoneNumber || null,
      email: form.email || null,
      family: form.family,
      status: form.status,
      ageGroup: form.ageGroup,
      gender: form.gender || null,
      maritalStatus: form.maritalStatus || null,
      dateOfBirth: form.dateOfBirth || null,
      occupation: form.occupation || null,
      address: form.address || null,
      photoUrl: form.photoUrl || null,
      churchRole: form.churchRole || null,
    };
    try {
      if (editing) await api.patch(`/members/${editing}`, payload);
      else await api.post("/members", payload);
      toast.success(editing ? "Member updated" : "Member added");
      setOpen(false);
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to save member");
    }
  };

  const remove = async (id: string) => {
    if (!confirm("Remove this member?")) return;
    try {
      await api.delete(`/members/${id}`);
      toast.success("Member removed");
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to remove member");
    }
  };

  const printMembers = () => window.print();

  const stats = useMemo(() => ({
    total: members.length,
    active: members.filter((m) => m.status === "Active").length,
    families: new Set(members.map((m) => m.family).filter(Boolean)).size,
  }), [members]);

  const filtered = members.filter((m) => {
    const text = q.toLowerCase();
    const name = `${m.firstName} ${m.lastName}`.toLowerCase();
    const matchText = !text || name.includes(text)
      || (m.email ?? "").toLowerCase().includes(text)
      || (m.phoneNumber ?? "").toLowerCase().includes(text);
    const matchFamily = familyFilter === "all" || m.family === familyFilter;
    const matchStatus = statusFilter === "all" || m.status === statusFilter;
    const matchAge = ageFilter === "all" || m.ageGroup === ageFilter;
    return matchText && matchFamily && matchStatus && matchAge;
  });

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[hsl(150_60%_28%)] via-[hsl(150_55%_36%)] to-[hsl(145_55%_55%)] p-8 md:p-10 text-white shadow-elevated print:hidden">
        <h1 className="font-display text-3xl md:text-4xl">Members Directory</h1>
        <p className="mt-2 max-w-2xl text-white/90">
          Manage church members across the four families.
        </p>
      </section>

      <div className="grid gap-4 md:grid-cols-4 print:hidden">
        <StatTile icon={Users} value={stats.total} label="Total Members" />
        {isStaff && <StatTile icon={UserCheck} value={stats.active} label="Active" />}
        <StatTile icon={UserPlus} value={stats.families} label="Families" />
        {isStaff && (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button onClick={openNew} size="lg" className="rounded-xl h-full print:hidden">
                <UserPlus className="h-4 w-4" /> Add Member
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-0">
              <div className="bg-gradient-to-r from-[hsl(150_60%_28%)] to-[hsl(145_55%_45%)] text-white p-6 rounded-t-lg">
                <DialogHeader>
                  <DialogTitle className="text-2xl text-white flex items-center gap-2">
                    <UserPlus className="h-6 w-6" /> {editing ? "Edit Member" : "Add New Member"}
                  </DialogTitle>
                  <p className="text-white/85 text-sm mt-1">Please fill in the member details below</p>
                </DialogHeader>
              </div>

              <div className="p-6 space-y-6">
                {/* Personal Information */}
                <section>
                  <h3 className="flex items-center gap-2 text-base font-semibold text-primary border-b pb-2 mb-4">
                    <User className="h-4 w-4" /> Personal Information
                  </h3>
                  <div className="grid gap-4 md:grid-cols-3">
                    <Field label="First Name" required>
                      <Input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
                    </Field>
                    <Field label="Last Name" required>
                      <Input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
                    </Field>
                    <Field label="Email Address" icon={Mail}>
                      <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                    </Field>
                    <Field label="Phone Number" required icon={Phone}>
                      <Input value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} />
                    </Field>
                    <Field label="Date of Birth" icon={CalendarIcon}>
                      <Input type="date" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} />
                    </Field>
                    <Field label="Gender" required>
                      <Select value={form.gender} onValueChange={(v) => setForm({ ...form, gender: v })}>
                        <SelectTrigger><SelectValue placeholder="Select Gender" /></SelectTrigger>
                        <SelectContent>
                          {GENDERS.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="Marital Status">
                      <Select value={form.maritalStatus} onValueChange={(v) => setForm({ ...form, maritalStatus: v })}>
                        <SelectTrigger><SelectValue placeholder="Select Marital Status" /></SelectTrigger>
                        <SelectContent>
                          {MARITAL.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="Occupation">
                      <Input value={form.occupation} onChange={(e) => setForm({ ...form, occupation: e.target.value })} />
                    </Field>
                    <Field label="Location/Address" icon={MapPin}>
                      <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                    </Field>
                  </div>
                </section>

                {/* Church Info */}
                <section>
                  <h3 className="flex items-center gap-2 text-base font-semibold text-primary border-b pb-2 mb-4">
                    <Users className="h-4 w-4" /> Church Info
                  </h3>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Family" required={form.churchRole !== "Pastor"}>
                      {form.churchRole === "Pastor" ? (
                        <Input value="Not applicable — Pastors aren't tied to a family" disabled />
                      ) : (
                        <Select value={form.family ?? undefined} onValueChange={(v) => setForm({ ...form, family: v as Family })}>
                          <SelectTrigger><SelectValue placeholder="Select family" /></SelectTrigger>
                          <SelectContent>
                            {FAMILIES.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      )}
                    </Field>
                    <Field label="Age Group" required={form.churchRole !== "Pastor"}>
                      {form.churchRole === "Pastor" ? (
                        <Input value="Not applicable — Pastors aren't grouped by age" disabled />
                      ) : (
                        <Select value={form.ageGroup ?? undefined} onValueChange={(v) => setForm({ ...form, ageGroup: v as AgeGroup })}>
                          <SelectTrigger><SelectValue placeholder="Select age group" /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="youth">Youth</SelectItem>
                            <SelectItem value="adult">Adult</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    </Field>
                    <Field label="Church Role">
                      <Select
                        value={form.churchRole}
                        onValueChange={(v) => setForm({
                          ...form,
                          churchRole: v,
                          family: v === "Pastor" ? null : form.family,
                          ageGroup: v === "Pastor" ? null : form.ageGroup,
                        })}
                      >
                        <SelectTrigger><SelectValue placeholder="Select Role" /></SelectTrigger>
                        <SelectContent>
                          {CHURCH_ROLES.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field label="Status" required>
                      <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as Status })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </Field>
                  </div>
                </section>

                {/* Profile Picture */}
                <section>
                  <h3 className="flex items-center gap-2 text-base font-semibold text-primary border-b pb-2 mb-4">
                    <Camera className="h-4 w-4" /> Profile Picture
                  </h3>
                  <div className="flex items-center gap-6">
                    <div className="h-24 w-24 rounded-full border-2 border-dashed border-primary/40 flex items-center justify-center overflow-hidden bg-muted/40 shrink-0">
                      {form.photoUrl
                        ? <img src={resolveUploadUrl(form.photoUrl)} alt="preview" className="h-full w-full object-cover" />
                        : <User className="h-10 w-10 text-muted-foreground" />}
                    </div>
                    <div className="flex-1 space-y-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) uploadPhoto(f);
                          e.target.value = "";
                        }}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="secondary" size="sm" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
                          <Camera className="h-4 w-4" /> {uploading ? "Uploading…" : form.photoUrl ? "Change Photo" : "Upload Photo"}
                        </Button>
                        {form.photoUrl && (
                          <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, photoUrl: "" })}>
                            Remove
                          </Button>
                        )}
                      </div>
                      <Input placeholder="Or paste image URL" value={form.photoUrl} onChange={(e) => setForm({ ...form, photoUrl: e.target.value })} />
                      <p className="text-xs text-muted-foreground">Accepted formats: JPG, PNG or GIF. Max 5MB.</p>
                    </div>
                  </div>
                </section>
              </div>

              <DialogFooter>
                <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
                <Button onClick={save}>{editing ? "Save" : "Add"}</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>

      <Card className="print:hidden">
        <CardContent className="p-4 flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder={canSeeDetails ? "Search by name, phone or email…" : "Search by name…"}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <Select value={familyFilter} onValueChange={setFamilyFilter}>
            <SelectTrigger className="w-[160px]"><SelectValue placeholder="Family" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All families</SelectItem>
              {FAMILIES.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}
            </SelectContent>
          </Select>
          {canSeeDetails && (
            <>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-[140px]"><SelectValue placeholder="Status" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All status</SelectItem>
                  {STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={ageFilter} onValueChange={setAgeFilter}>
                <SelectTrigger className="w-[140px]"><SelectValue placeholder="Age Group" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All ages</SelectItem>
                  <SelectItem value="youth">Youth</SelectItem>
                  <SelectItem value="adult">Adult</SelectItem>
                </SelectContent>
              </Select>
            </>
          )}
          {isStaff && (
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4 mr-1" /> Upload Members
            </Button>
          )}
          <Button variant="outline" onClick={printMembers}>
            <Printer className="h-4 w-4 mr-1" /> Print
          </Button>
        </CardContent>
      </Card>

      {isStaff && (
        <MembersImportDialog open={importOpen} onOpenChange={setImportOpen} onImported={load} />
      )}

      <div className="hidden print:block text-center mb-3">
        <div className="font-display text-2xl font-bold">
          {(() => {
            const parts = [
              familyFilter !== "all" ? familyFilter : null,
              ageFilter !== "all" ? ageFilter[0].toUpperCase() + ageFilter.slice(1) : null,
              statusFilter !== "all" ? statusFilter : null,
            ].filter(Boolean);
            return parts.length > 0 ? `${parts.join(" ")} Members` : "Members Directory";
          })()}
        </div>
        <div className="text-sm text-muted-foreground">{filtered.length} member{filtered.length === 1 ? "" : "s"}</div>
      </div>

      {/* print:flex/flex-col instead of grid — CSS Grid items don't reliably respect
          break-inside-avoid for print pagination, plain block boxes do. */}
      <div className="grid grid-cols-1 gap-3 print:flex print:flex-col">
        {filtered.map((m) => {
          const name = `${m.firstName} ${m.lastName}`;
          const initials = `${m.firstName[0] ?? ""}${m.lastName[0] ?? ""}`.toUpperCase();
          if (!canSeeDetails) {
            return (
              <Card key={m._id} className="break-inside-avoid">
                <CardContent className="p-4 flex items-center gap-4">
                  <Avatar><AvatarFallback>{initials}</AvatarFallback></Avatar>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{name}</div>
                  </div>
                  <Badge variant="outline">{m.family ?? "No Family"}</Badge>
                </CardContent>
              </Card>
            );
          }
          return (
            <Card key={m._id} className="break-inside-avoid">
              <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex items-center gap-4 min-w-0 flex-1">
                  <Avatar><AvatarFallback>{initials}</AvatarFallback></Avatar>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{name}</div>
                    <div className="text-sm text-muted-foreground truncate">
                      {m.phoneNumber ?? "—"} {m.email ? `· ${m.email}` : ""}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  <Badge variant="outline">{m.family ?? "No Family"}</Badge>
                  <Badge variant="outline" className="capitalize">{m.ageGroup ?? "N/A"}</Badge>
                  <Badge variant={m.status === "Active" ? "default" : "secondary"}>{m.status}</Badge>
                  <div className="flex gap-1 print:hidden">
                    <Button asChild size="icon" variant="ghost"><Link to={`/members/${m._id}`}><Eye className="h-4 w-4" /></Link></Button>
                    {isStaff && (
                      <>
                        <Button size="icon" variant="ghost" onClick={() => openEdit(m)}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" onClick={() => remove(m._id)}><Trash2 className="h-4 w-4" /></Button>
                      </>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
        {filtered.length === 0 && (
          <div className="text-center text-muted-foreground py-12">No members found.</div>
        )}
      </div>
    </div>
  );
}

function StatTile({ icon: Icon, value, label }: { icon: any; value: number; label: string }) {
  return (
    <Card>
      <CardContent className="p-4 flex items-center gap-3">
        <div className="rounded-xl bg-primary/10 text-primary p-3"><Icon className="h-5 w-5" /></div>
        <div>
          <div className="text-2xl font-semibold">{value}</div>
          <div className="text-xs text-muted-foreground">{label}</div>
        </div>
      </CardContent>
    </Card>
  );
}

function Field({ label, required, icon: Icon, children }: { label: string; required?: boolean; icon?: any; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-muted-foreground">
        {label} {required && <span className="text-destructive">*</span>}
      </Label>
      <div className="relative">
        {Icon && <Icon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none z-10" />}
        <div className={Icon ? "[&_input]:pl-9 [&>button]:pl-9" : ""}>{children}</div>
      </div>
    </div>
  );
}
