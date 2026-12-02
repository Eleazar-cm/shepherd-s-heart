import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { Plus, Search, FileText, Video, Image as ImageIcon, Music, Trash2, Download, ExternalLink } from "lucide-react";
import { z } from "zod";
import { api, ApiError, resolveUploadUrl } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import type { ScopeContext } from "@/lib/scope";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

const CATEGORIES = ["Sermons", "Bible Study", "Newsletters", "Forms", "Other"] as const;
const TYPES = ["document", "video", "image", "audio"] as const;

type MediaDocument = {
  _id: string;
  title: string;
  description: string | null;
  category: (typeof CATEGORIES)[number];
  type: (typeof TYPES)[number];
  fileUrl: string | null;
  externalUrl: string | null;
  uploadedBy: string | null;
  createdAt: string;
};

const TYPE_ICON: Record<string, typeof FileText> = {
  document: FileText,
  video: Video,
  image: ImageIcon,
  audio: Music,
};

const schema = z.object({
  title: z.string().trim().min(1, "Title is required"),
  category: z.enum(CATEGORIES),
  type: z.enum(TYPES),
});

const emptyForm = { title: "", description: "", category: "Sermons" as (typeof CATEGORIES)[number], type: "document" as (typeof TYPES)[number], externalUrl: "" };

export default function DocumentsMedia() {
  const { user, isStaff, isAuxSecretary, isMediaPublicity } = useAuth();
  const [documents, setDocuments] = useState<MediaDocument[]>([]);
  const [scope, setScope] = useState<ScopeContext | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [category, setCategory] = useState<string>("All");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  // The Media & Publicity team gets the same upload access as staff here (either via the
  // dedicated role, or a legacy aux_secretary assigned to the media_publicity auxiliary),
  // but can only delete their own uploads (see `remove`).
  const isMediaSecretary = isMediaPublicity || (isAuxSecretary && scope?.kind === "auxiliary" && scope.auxiliary === "media_publicity");
  const canManage = isStaff || isMediaSecretary;

  const load = async () => {
    try {
      const [{ documents: docs }, { scope: s }] = await Promise.all([
        api.get<{ documents: MediaDocument[] }>("/media-documents"),
        api.get<{ scope: ScopeContext }>("/auth/me/scope"),
      ]);
      setDocuments(docs);
      setScope(s);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to load documents");
    }
  };
  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => {
    return documents.filter((d) => {
      if (category !== "All" && d.category !== category) return false;
      if (typeFilter !== "all" && d.type !== typeFilter) return false;
      if (search.trim() && !d.title.toLowerCase().includes(search.trim().toLowerCase())) return false;
      return true;
    });
  }, [documents, category, typeFilter, search]);

  const openNew = () => { setForm(emptyForm); setFile(null); setOpen(true); };

  const save = async () => {
    const parsed = schema.safeParse(form);
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    if (form.type === "video" && !form.externalUrl.trim()) return toast.error("A video link is required");
    if (form.type !== "video" && !file) return toast.error("A file is required");

    setSaving(true);
    try {
      if (form.type === "video") {
        await api.post("/media-documents", {
          title: form.title.trim(),
          description: form.description || undefined,
          category: form.category,
          type: form.type,
          externalUrl: form.externalUrl.trim(),
        });
      } else {
        await api.upload("/media-documents", file!, {
          title: form.title.trim(),
          description: form.description || "",
          category: form.category,
          type: form.type,
        });
      }
      toast.success("Document added");
      setOpen(false);
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to save document");
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this document?")) return;
    try {
      await api.delete(`/media-documents/${id}`);
      toast.success("Document deleted");
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to delete document");
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl">Documents, Sermons, and Videos</h1>
          <p className="text-muted-foreground">Browse and filter all available resources.</p>
        </div>
        {canManage && (
          <Button onClick={openNew}><Plus className="h-4 w-4 mr-1" /> Upload</Button>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search documents…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {TYPES.map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      <div className="grid gap-6 md:grid-cols-[220px_1fr]">
        <Card className="border-border/60 h-fit">
          <CardContent className="p-4 space-y-1">
            <div className="text-sm font-medium text-muted-foreground mb-2">Categories</div>
            <button
              onClick={() => setCategory("All")}
              className={`w-full text-left px-3 py-1.5 rounded-md text-sm transition ${category === "All" ? "bg-primary text-primary-foreground" : "hover:bg-secondary"}`}
            >
              All
            </button>
            {CATEGORIES.map((c) => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                className={`w-full text-left px-3 py-1.5 rounded-md text-sm transition ${category === c ? "bg-primary text-primary-foreground" : "hover:bg-secondary"}`}
              >
                {c}
              </button>
            ))}
          </CardContent>
        </Card>

        {filtered.length === 0 ? (
          <Card className="border-dashed border-border/70 bg-background/40">
            <CardContent className="p-10 text-center text-muted-foreground">No documents found for your filters.</CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {filtered.map((d) => {
              const Icon = TYPE_ICON[d.type] ?? FileText;
              const href = d.type === "video" ? d.externalUrl! : resolveUploadUrl(d.fileUrl);
              return (
                <Card key={d._id} className="border-border/60 hover:shadow-soft transition">
                  <CardContent className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/10 text-primary shrink-0">
                          <Icon className="h-4.5 w-4.5" />
                        </span>
                        <div>
                          <h3 className="font-medium leading-tight">{d.title}</h3>
                          <div className="text-xs text-muted-foreground">{format(new Date(d.createdAt), "MMM d, yyyy")}</div>
                        </div>
                      </div>
                      {(isStaff || (isMediaSecretary && d.uploadedBy === user?.id)) && (
                        <Button size="icon" variant="ghost" onClick={() => remove(d._id)}>
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                    {d.description && <p className="text-sm text-muted-foreground">{d.description}</p>}
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline">{d.category}</Badge>
                      <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
                        {d.type === "video" ? <><ExternalLink className="h-3.5 w-3.5" /> Watch</> : <><Download className="h-3.5 w-3.5" /> Download</>}
                      </a>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Upload document</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>Title *</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Description</Label><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Category *</Label>
                <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v as typeof form.category })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Type *</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v as typeof form.type })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TYPES.map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {form.type === "video" ? (
              <div className="space-y-1.5">
                <Label>Video link (YouTube, Vimeo, …) *</Label>
                <Input placeholder="https://…" value={form.externalUrl} onChange={(e) => setForm({ ...form, externalUrl: e.target.value })} />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label>File *</Label>
                <Input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </div>
            )}
          </div>
          <DialogFooter><Button onClick={save} disabled={saving}>{saving ? "Uploading…" : "Upload"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
