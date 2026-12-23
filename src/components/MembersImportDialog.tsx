import { useRef, useState } from "react";
import { Upload, FileSpreadsheet, CheckCircle2, AlertTriangle, RotateCcw } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { FIELD_LABELS, readMemberFile, type MemberField, type MemberUploadFile } from "@/lib/memberImport";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

type SkippedRow = { row: number; name: string; reason: string };
type ImportResult = { inserted: number; skipped: SkippedRow[] };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}

export default function MembersImportDialog({ open, onOpenChange, onImported }: Props) {
  const [file, setFile] = useState<MemberUploadFile | null>(null);
  const [parsing, setParsing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setFile(null);
    setResult(null);
    setError(null);
    setParsing(false);
    setUploading(false);
  };

  const changeOpen = (next: boolean) => {
    if (!next && !uploading) reset();
    onOpenChange(next);
  };

  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    setError(null);
    setResult(null);
    setFile(null);
    setParsing(true);
    try {
      setFile(await readMemberFile(chosen));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read this file.");
    } finally {
      setParsing(false);
    }
  };

  const upload = async () => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const res = await api.post<ImportResult>("/members/import", { members: file.rows });
      setResult(res);
      onImported();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Upload failed. Check your connection and try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-primary" /> Upload Members
          </DialogTitle>
          <DialogDescription>
            Add many members at once from an Excel (.xlsx) or CSV file.
          </DialogDescription>
        </DialogHeader>

        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.csv,.tsv,.txt"
          className="hidden"
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            void choose(chosen);
            e.target.value = "";
          }}
        />

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {result ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-lg border border-primary/30 bg-primary/5 p-4">
              <CheckCircle2 className="h-6 w-6 text-primary shrink-0" />
              <div>
                <div className="font-semibold">Added {result.inserted} member{result.inserted === 1 ? "" : "s"}.</div>
                <div className="text-sm text-muted-foreground">
                  {result.skipped.length === 0
                    ? "No rows were skipped."
                    : `Skipped ${result.skipped.length} row${result.skipped.length === 1 ? "" : "s"}.`}
                </div>
              </div>
            </div>

            {result.skipped.length > 0 && (
              <div className="space-y-2">
                <div className="text-sm font-medium">Skipped rows</div>
                <div className="max-h-60 overflow-y-auto rounded-lg border">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Name</th>
                        <th className="px-3 py-2">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.skipped.map((s) => (
                        <tr key={s.row} className="border-t">
                          <td className="px-3 py-2 text-muted-foreground">{s.row}</td>
                          <td className="px-3 py-2">{s.name || "—"}</td>
                          <td className="px-3 py-2">{s.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : !file ? (
          <div className="space-y-4">
            <div className="rounded-lg border-2 border-dashed p-6 text-center space-y-3">
              <FileSpreadsheet className="h-8 w-8 mx-auto text-primary" />
              <div className="text-sm text-muted-foreground">
                The first row of your sheet must have column names. The system looks for names such as
                First Name (or Other Names), Surname, Phone, Family, Date of Birth, Home Town,
                Occupation, Marital Status, Gender, Email, Status and Church Role.
              </div>
              <Button onClick={() => inputRef.current?.click()} disabled={parsing}>
                <Upload className="h-4 w-4" /> {parsing ? "Reading file…" : "Choose file"}
              </Button>
              <div className="text-xs text-muted-foreground">Accepts .xlsx and .csv files.</div>
            </div>
            <div className="rounded-lg bg-muted/40 p-3 text-sm space-y-1">
              <div className="font-medium">Default values for missing details</div>
              <ul className="list-disc pl-5 text-muted-foreground space-y-0.5">
                <li>Missing surname becomes "Unknown".</li>
                <li>Missing or unknown family becomes SHALOM.</li>
                <li>Missing date of birth stays empty.</li>
                <li>Age group comes from age: 30 and older is adult, else youth.</li>
                <li>Status is Active and church role is Member.</li>
                <li>A member with the same name and date of birth (or the same phone) is skipped.</li>
              </ul>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 p-3">
              <div>
                <div className="font-medium break-all">{file.fileName}</div>
                <div className="text-sm text-muted-foreground">
                  {file.rows.length} member{file.rows.length === 1 ? "" : "s"} found.
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={() => inputRef.current?.click()} disabled={uploading}>
                <RotateCcw className="h-4 w-4" /> Choose another file
              </Button>
            </div>

            <div className="text-xs text-muted-foreground">
              Columns used: {file.fields.map((f) => FIELD_LABELS[f as MemberField] ?? f).join(", ")}
            </div>

            <div className="max-h-64 overflow-y-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted/80 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">First name</th>
                    <th className="px-3 py-2">Surname</th>
                    <th className="px-3 py-2">Phone</th>
                    <th className="px-3 py-2">Family</th>
                    <th className="px-3 py-2">Date of birth</th>
                  </tr>
                </thead>
                <tbody>
                  {file.rows.slice(0, 8).map((row, i) => (
                    <tr key={i} className="border-t">
                      <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                      <td className="px-3 py-2">{row.firstName || "—"}</td>
                      <td className="px-3 py-2">{row.lastName || "Unknown"}</td>
                      <td className="px-3 py-2">{row.phoneNumber || "—"}</td>
                      <td className="px-3 py-2">{row.family || "SHALOM"}</td>
                      <td className="px-3 py-2">{row.dateOfBirth || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {file.rows.length > 8 && (
              <div className="text-xs text-muted-foreground">Showing the first 8 rows of {file.rows.length}.</div>
            )}
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button onClick={() => changeOpen(false)}>Close</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => changeOpen(false)} disabled={uploading}>Cancel</Button>
              {file && (
                <Button onClick={upload} disabled={uploading || file.rows.length === 0}>
                  <Upload className="h-4 w-4" />
                  {uploading ? "Uploading…" : `Upload ${file.rows.length} member${file.rows.length === 1 ? "" : "s"}`}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
