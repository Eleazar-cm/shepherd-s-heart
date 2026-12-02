import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, User, Mail, Phone, UserCheck, Users as UsersIcon, Calendar, Heart, Briefcase, MapPin, Shield } from "lucide-react";
import { api, ApiError, resolveUploadUrl } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { toast } from "sonner";

type Member = {
  _id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phoneNumber: string | null;
  family: string | null;
  status: string;
  gender: string | null;
  maritalStatus: string | null;
  dateOfBirth: string | null;
  occupation: string | null;
  address: string | null;
  photoUrl: string | null;
  churchRole: string | null;
};

function Field({ icon: Icon, label, value, accent }: { icon: any; label: string; value: string; accent?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-md bg-muted/40 px-3 py-2.5">
      <Icon className="h-4 w-4 mt-1 text-muted-foreground shrink-0" />
      <div className="min-w-0">
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
        <div className={`font-medium truncate ${accent ?? ""}`}>{value || "—"}</div>
      </div>
    </div>
  );
}

export default function MemberDetail() {
  const { id } = useParams();
  const [m, setM] = useState<Member | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const { member } = await api.get<{ member: Member }>(`/members/${id}`);
        setM(member);
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) {
          toast.error(e instanceof ApiError ? e.message : "Failed to load member");
        }
        setM(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  if (loading) return <div className="text-muted-foreground">Loading…</div>;
  if (!m) return <div>Member not found.</div>;

  const initials = `${m.firstName[0] ?? ""}${m.lastName[0] ?? ""}`.toUpperCase();
  const dob = m.dateOfBirth ? new Date(m.dateOfBirth).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex justify-end">
        <Button asChild variant="outline"><Link to="/members"><ArrowLeft className="h-4 w-4 mr-1" /> Back to Members</Link></Button>
      </div>

      <Card className="overflow-hidden">
        <div className="bg-gradient-to-r from-[hsl(150_60%_28%)] to-[hsl(145_55%_45%)] p-6 flex items-center gap-4 text-white">
          <Avatar className="h-20 w-20 border-4 border-white/30">
            {m.photoUrl && <AvatarImage src={resolveUploadUrl(m.photoUrl)} alt={`${m.firstName} ${m.lastName}`} />}
            <AvatarFallback className="text-xl bg-white/20 text-white">{initials}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold truncate">{m.firstName} {m.lastName}</h1>
            <p className="text-white/85 text-sm">{m.churchRole ?? "Member"}{m.family ? ` · ${m.family} Family` : ""}</p>
          </div>
        </div>

        <CardContent className="p-6 space-y-6">
          <section>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-primary border-b pb-2 mb-3">
              <User className="h-4 w-4" /> Personal Information
            </h3>
            <div className="grid gap-3 md:grid-cols-2">
              <Field icon={User} label="First Name" value={m.firstName} />
              <Field icon={User} label="Last Name" value={m.lastName} />
              <Field icon={Phone} label="Phone Number" value={m.phoneNumber ?? ""} />
              <Field icon={Mail} label="Email" value={m.email ?? ""} />
              <Field icon={Calendar} label="Date of Birth" value={dob} />
              <Field icon={User} label="Gender" value={m.gender ?? ""} />
              <Field icon={Heart} label="Marital Status" value={m.maritalStatus ?? ""} />
              <Field icon={Briefcase} label="Occupation" value={m.occupation ?? ""} />
              <Field icon={MapPin} label="Location/Address" value={m.address ?? ""} />
            </div>
          </section>

          <section>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-primary border-b pb-2 mb-3">
              <UsersIcon className="h-4 w-4" /> Church Info
            </h3>
            <div className="grid gap-3 md:grid-cols-2">
              <Field icon={UsersIcon} label="Family" value={m.family ?? "Not applicable"} accent="text-primary" />
              <Field icon={Shield} label="Church Role" value={m.churchRole ?? "Member"} accent="text-primary" />
              <Field icon={UserCheck} label="Status" value={m.status} accent="text-primary" />
            </div>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
