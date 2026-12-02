import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { format } from "date-fns";
import {
  Plus, Trash2, Wallet, TrendingUp, TrendingDown, Scale, ChevronLeft, ChevronRight,
  CheckCircle2, AlertTriangle, Tag, CalendarDays, ArrowLeftRight, FileText, Search, Download, Printer,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";

const STREAMS = [
  "Tithe", "Offering", "Project Offering", "Pledge", "Seed Faith",
  "Pastor's Appreciation", "Welfare", "Children Service Offering", "Donation", "Others", "Contribution",
] as const;
// The only income streams an Auxiliary Secretary (no broader finance permission) may record.
const AUX_SECRETARY_STREAMS = ["Pledge", "Pastor's Appreciation", "Welfare", "Donation"] as const;
// A Family Head (no broader finance permission) may only record contributions — no category choice.
const FAMILY_HEAD_STREAMS = ["Contribution"] as const;
// Reserved for Family Heads / Auxiliary Secretaries — general Staff/Finance users (not Admin)
// can neither see nor record these streams, to keep the two sides of the books separate.
const RESTRICTED_STAFF_STREAMS = ["Pledge", "Pastor's Appreciation", "Welfare", "Contribution", "Others"] as const;
const EXPENSE_CATEGORIES = ["Utilities", "Maintenance", "Salaries", "Supplies", "Missions", "Other"] as const;
// These are collected in bulk during service, not per-member — attribute by age group instead of a specific giver.
const AGE_GROUP_STREAMS = ["Tithe", "Offering", "Project Offering", "Seed Faith"] as const;
// Collected as one lump sum — no per-member or per-age-group breakdown at all.
const NO_ATTRIBUTION_STREAMS = ["Children Service Offering"] as const;
const AGE_GROUPS = ["youth", "adult", "joint_service"] as const;
const AGE_GROUP_LABELS: Record<(typeof AGE_GROUPS)[number], string> = { youth: "Youth", adult: "Adult", joint_service: "Joint Service" };
type Stream = typeof STREAMS[number];
type ExpenseCategory = typeof EXPENSE_CATEGORIES[number];
type EntryType = "income" | "expense";
type AgeGroup = typeof AGE_GROUPS[number];

const CATEGORY_COLORS: Record<string, string> = {
  Tithe: "hsl(215 70% 55%)",
  Offering: "hsl(150 60% 45%)",
  "Project Offering": "hsl(38 90% 55%)",
  Pledge: "hsl(280 55% 60%)",
  "Seed Faith": "hsl(160 55% 45%)",
  "Pastor's Appreciation": "hsl(20 85% 55%)",
  Welfare: "hsl(340 65% 55%)",
  "Children Service Offering": "hsl(50 90% 55%)",
  Donation: "hsl(190 65% 50%)",
  Others: "hsl(260 40% 60%)",
  Contribution: "hsl(10 75% 55%)",
};

type Member = { _id: string; firstName: string; lastName: string };
type Entry = {
  _id: string;
  memberId: string | null;
  amount: number;
  type: EntryType;
  streamType: Stream | null;
  expenseCategory: ExpenseCategory | null;
  ageGroup: AgeGroup | null;
  description: string | null;
  dateRecorded: string;
};

const todayStr = () => new Date().toISOString().slice(0, 10);

const schema = z
  .object({
    amount: z.coerce.number().positive("Amount must be > 0"),
    type: z.enum(["income", "expense"]),
    streamType: z.enum(STREAMS).optional(),
    expenseCategory: z.enum(EXPENSE_CATEGORIES).optional(),
    ageGroup: z.enum(AGE_GROUPS).optional(),
    memberId: z.string().optional().or(z.literal("")),
    description: z.string().trim().max(300).optional().or(z.literal("")),
    dateRecorded: z.string().min(1, "Date is required"),
  })
  .superRefine((data, ctx) => {
    if (data.type === "income" && !data.streamType) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Category is required", path: ["streamType"] });
    }
    if (data.type === "expense" && !data.expenseCategory) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Category is required", path: ["expenseCategory"] });
    }
  });

const emptyForm = {
  type: "income" as EntryType,
  amount: "",
  streamType: "Tithe" as Stream,
  expenseCategory: "Utilities" as ExpenseCategory,
  ageGroup: "youth" as AgeGroup,
  memberId: "",
  description: "",
  dateRecorded: todayStr(),
};

const currentMonthCursor = () => {
  const d = new Date();
  return { year: d.getFullYear(), month: d.getMonth() };
};

export default function Finance() {
  const { isFinance, isAuxSecretary, isFamilyHead, isAdmin, roles } = useAuth();
  // Matches the backend's canWriteFinance gate: admin/staff/finance can write, pastor is read-only.
  const canEdit = isFinance || roles.includes("staff");
  // Aux Secretaries get a narrower version of the same dialog: income-only, 4 allowed streams.
  // Family Heads get the narrowest version: no category choice at all, just a contribution.
  const canRecordTransaction = canEdit || isAuxSecretary || isFamilyHead;
  const isContributionOnly = isFamilyHead && !canEdit;
  // Staff/Finance (not Admin) don't get a say over Pledge/Pastor's Appreciation/Welfare/
  // Contribution/Others — those belong to Family Heads and Auxiliary Secretaries instead.
  const isRestrictedStaffFinance = canEdit && !isAdmin;
  const visibleStreams = isRestrictedStaffFinance
    ? STREAMS.filter((s) => !(RESTRICTED_STAFF_STREAMS as readonly string[]).includes(s))
    : STREAMS;
  const availableStreams = canEdit ? visibleStreams : isAuxSecretary ? AUX_SECRETARY_STREAMS : FAMILY_HEAD_STREAMS;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [typeFilter, setTypeFilter] = useState<"all" | EntryType>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [monthCursor, setMonthCursor] = useState(currentMonthCursor);

  // Hides income entries in the 5 reserved streams from a restricted Staff/Finance viewer —
  // Admin, Family Heads, and Auxiliary Secretaries all see the unfiltered ledger as before.
  const visibleEntries = useMemo(
    () => (isRestrictedStaffFinance
      ? entries.filter((e) => !(e.type === "income" && e.streamType && (RESTRICTED_STAFF_STREAMS as readonly string[]).includes(e.streamType)))
      : entries),
    [entries, isRestrictedStaffFinance],
  );

  const monthStartStr = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); };
  const [reportFrom, setReportFrom] = useState(monthStartStr);
  const [reportTo, setReportTo] = useState(todayStr);
  const [appliedFrom, setAppliedFrom] = useState(monthStartStr);
  const [appliedTo, setAppliedTo] = useState(todayStr);
  const [printExpenses, setPrintExpenses] = useState(true);

  const load = async () => {
    try {
      const [{ entries: ent }, { members: mem }] = await Promise.all([
        api.get<{ entries: Entry[] }>("/finance/ledger"),
        api.get<{ members: Member[] }>("/members"),
      ]);
      setEntries(ent);
      setMembers(mem);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to load ledger");
    }
  };
  useEffect(() => { load(); }, []);

  const memberName = (id: string | null) => {
    if (!id) return "Anonymous";
    const m = members.find((x) => x._id === id);
    return m ? `${m.firstName} ${m.lastName}` : "—";
  };

  const entryPrimaryLabel = (e: Entry) => {
    if (e.type !== "income") return e.description || e.expenseCategory;
    if (e.ageGroup) return AGE_GROUP_LABELS[e.ageGroup];
    if (e.streamType && (NO_ATTRIBUTION_STREAMS as readonly string[]).includes(e.streamType)) return e.streamType;
    return memberName(e.memberId);
  };

  const save = async () => {
    const parsed = schema.safeParse(form);
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    const isAgeGroupStream = form.type === "income" && (AGE_GROUP_STREAMS as readonly string[]).includes(form.streamType);
    const isNoAttributionStream = form.type === "income" && (NO_ATTRIBUTION_STREAMS as readonly string[]).includes(form.streamType);
    const payload = {
      amount: parsed.data.amount,
      type: form.type,
      streamType: form.type === "income" ? form.streamType : null,
      expenseCategory: form.type === "expense" ? form.expenseCategory : null,
      ageGroup: isAgeGroupStream ? form.ageGroup : null,
      memberId: form.type === "income" && !isAgeGroupStream && !isNoAttributionStream ? (form.memberId || null) : null,
      description: form.description || null,
      dateRecorded: new Date(form.dateRecorded).toISOString(),
    };
    try {
      await api.post("/finance/ledger", payload);
      toast.success(form.type === "income" ? "Income recorded" : "Expense recorded");
      setOpen(false);
      setForm(emptyForm);
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to record entry");
    }
  };

  const remove = async (id: string) => {
    if (!confirm("Delete this entry?")) return;
    try {
      await api.delete(`/finance/ledger/${id}`);
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Failed to delete entry");
    }
  };

  const monthLabel = format(new Date(monthCursor.year, monthCursor.month, 1), "MMMM yyyy");
  const goPrevMonth = () => setMonthCursor(({ year, month }) => (month === 0 ? { year: year - 1, month: 11 } : { year, month: month - 1 }));
  const goNextMonth = () => setMonthCursor(({ year, month }) => (month === 11 ? { year: year + 1, month: 0 } : { year, month: month + 1 }));

  const monthEntries = useMemo(
    () => visibleEntries.filter((e) => {
      const d = new Date(e.dateRecorded);
      return d.getFullYear() === monthCursor.year && d.getMonth() === monthCursor.month;
    }),
    [visibleEntries, monthCursor],
  );
  const monthIncome = useMemo(() => monthEntries.filter((e) => e.type === "income").reduce((s, e) => s + Number(e.amount), 0), [monthEntries]);
  const monthExpenses = useMemo(() => monthEntries.filter((e) => e.type === "expense").reduce((s, e) => s + Number(e.amount), 0), [monthEntries]);
  const monthBalance = monthIncome - monthExpenses;
  const financialHealth = monthBalance > 0 ? "Good" : monthBalance === 0 ? "Neutral" : "Needs Attention";

  const last6Months = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      const rows = visibleEntries.filter((e) => {
        const ed = new Date(e.dateRecorded);
        return ed.getFullYear() === d.getFullYear() && ed.getMonth() === d.getMonth();
      });
      return {
        month: format(d, "MMM"),
        Income: rows.filter((e) => e.type === "income").reduce((s, e) => s + Number(e.amount), 0),
        Expenses: rows.filter((e) => e.type === "expense").reduce((s, e) => s + Number(e.amount), 0),
      };
    });
  }, [visibleEntries]);

  const categoryBreakdown = useMemo(() => {
    const year = new Date().getFullYear();
    const map = new Map<string, number>();
    visibleEntries
      .filter((e) => e.type === "income" && new Date(e.dateRecorded).getFullYear() === year)
      .forEach((e) => {
        const key = e.streamType ?? "Other";
        map.set(key, (map.get(key) ?? 0) + Number(e.amount));
      });
    return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
  }, [visibleEntries]);

  const categoryOptions = typeFilter === "expense" ? EXPENSE_CATEGORIES : typeFilter === "income" ? visibleStreams : [...visibleStreams, ...EXPENSE_CATEGORIES];
  const filtered = visibleEntries.filter((e) => {
    const matchType = typeFilter === "all" || e.type === typeFilter;
    const matchCategory = categoryFilter === "all" || (e.type === "income" ? e.streamType === categoryFilter : e.expenseCategory === categoryFilter);
    return matchType && matchCategory;
  });

  const currency = (n: number) => `GH₵ ${n.toLocaleString(undefined, { minimumFractionDigits: 2 })}`;

  const runReport = () => {
    setAppliedFrom(reportFrom);
    setAppliedTo(reportTo);
    load();
  };

  const reportEntries = useMemo(
    () => visibleEntries.filter((e) => {
      const d = e.dateRecorded.slice(0, 10);
      return d >= appliedFrom && d <= appliedTo;
    }),
    [visibleEntries, appliedFrom, appliedTo],
  );

  const ageGroupBreakdown = useMemo(
    () => AGE_GROUP_STREAMS.map((stream) => {
      const rows = reportEntries.filter((e) => e.type === "income" && e.streamType === stream);
      const youth = rows.filter((r) => r.ageGroup === "youth").reduce((s, r) => s + Number(r.amount), 0);
      const adult = rows.filter((r) => r.ageGroup === "adult").reduce((s, r) => s + Number(r.amount), 0);
      const jointService = rows.filter((r) => r.ageGroup === "joint_service").reduce((s, r) => s + Number(r.amount), 0);
      return { stream, youth, adult, jointService, total: youth + adult + jointService };
    }),
    [reportEntries],
  );
  // Drop the Joint Service column entirely when nothing's been recorded under it — no point
  // showing a column of nothing but dashes.
  const hasJointService = ageGroupBreakdown.some((b) => b.jointService > 0);

  const otherIncomeStreams = visibleStreams.filter((s) => !(AGE_GROUP_STREAMS as readonly string[]).includes(s));
  const otherIncomeBreakdown = useMemo(
    () => otherIncomeStreams.map((stream) => ({
      stream,
      total: reportEntries.filter((e) => e.type === "income" && e.streamType === stream).reduce((s, e) => s + Number(e.amount), 0),
    })),
    [reportEntries], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Kept as two separate totals, not merged — "Other income streams" (Pledge, Welfare, Contribution, …)
  // shouldn't tally together with the main age-group streams (Tithe, Offering, …).
  const mainIncomeTotal = ageGroupBreakdown.reduce((s, r) => s + r.total, 0);
  const otherIncomeTotal = otherIncomeBreakdown.reduce((s, r) => s + r.total, 0);

  const expenseBreakdown = useMemo(
    () => EXPENSE_CATEGORIES.map((category) => ({
      category,
      total: reportEntries.filter((e) => e.type === "expense" && e.expenseCategory === category).reduce((s, e) => s + Number(e.amount), 0),
    })),
    [reportEntries],
  );
  const grandExpenseTotal = expenseBreakdown.reduce((s, r) => s + r.total, 0);

  const exportCsv = () => {
    // Mirrors the on-screen/print Financial Report: same summary breakdown, same
    // zero-value exclusion, and same "Include expenses" toggle — not just a raw transaction dump.
    const rows: (string | number)[][] = [];
    rows.push([`Financial Report — From ${appliedFrom} To ${appliedTo}`]);
    rows.push([]);

    rows.push(["INCOME BY AGE GROUP"]);
    ageGroupBreakdown.filter((b) => b.total > 0).forEach(({ stream, youth, adult, jointService, total }) => {
      if (youth > 0) rows.push([`${stream} Youth`, currency(youth)]);
      if (adult > 0) rows.push([`${stream} Adult`, currency(adult)]);
      if (jointService > 0) rows.push([`${stream} Joint Service`, currency(jointService)]);
      rows.push([`${stream} Total`, currency(total)]);
    });
    rows.push(["Main Income Total", currency(mainIncomeTotal)]);
    rows.push([]);

    rows.push(["OTHER INCOME STREAMS"]);
    otherIncomeBreakdown.filter((b) => b.total > 0).forEach(({ stream, total }) => rows.push([stream, currency(total)]));
    rows.push(["Other Income Total", currency(otherIncomeTotal)]);
    rows.push([]);

    if (printExpenses) {
      rows.push(["EXPENSES"]);
      expenseBreakdown.filter((b) => b.total > 0).forEach(({ category, total }) => rows.push([category, currency(total)]));
      rows.push(["Grand Expense Total", currency(grandExpenseTotal)]);
      rows.push([]);
    }

    rows.push(["Date", "Type", "Category", "Attribution", "Amount"]);
    reportEntries
      .filter((e) => printExpenses || e.type !== "expense")
      .forEach((e) => {
        rows.push([
          format(new Date(e.dateRecorded), "yyyy-MM-dd"),
          e.type,
          (e.type === "income" ? e.streamType : e.expenseCategory) ?? "",
          entryPrimaryLabel(e) ?? "",
          String(e.amount),
        ]);
      });

    const csv = rows
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `finance-report-${appliedFrom}-to-${appliedTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const printReport = () => window.print();

  // Family Heads (no broader finance permission) only ever deal with the Contribution stream —
  // slice all the shared ledger data down to that stream instead of reusing the full-finance views.
  const contributionEntries = useMemo(() => entries.filter((e) => e.streamType === "Contribution"), [entries]);
  const contributionMonthEntries = useMemo(
    () => contributionEntries.filter((e) => {
      const d = new Date(e.dateRecorded);
      return d.getFullYear() === monthCursor.year && d.getMonth() === monthCursor.month;
    }),
    [contributionEntries, monthCursor],
  );
  const contributionMonthTotal = useMemo(() => contributionMonthEntries.reduce((s, e) => s + Number(e.amount), 0), [contributionMonthEntries]);
  // The same contributor often gives more than once in a month (e.g. two separate gifts) —
  // combine those into a single row with a running total instead of listing each one.
  const contributionMonthByContributor = useMemo(() => {
    const map = new Map<string, { memberId: string | null; total: number; count: number; lastDate: string }>();
    for (const e of contributionMonthEntries) {
      const key = e.memberId ?? "anonymous";
      const existing = map.get(key);
      if (existing) {
        existing.total += Number(e.amount);
        existing.count += 1;
        if (e.dateRecorded > existing.lastDate) existing.lastDate = e.dateRecorded;
      } else {
        map.set(key, { memberId: e.memberId, total: Number(e.amount), count: 1, lastDate: e.dateRecorded });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [contributionMonthEntries]);

  // Tapping a combined contributor row opens a breakdown of their individual contributions.
  const [contributorDetailKey, setContributorDetailKey] = useState<string | null>(null);
  const contributorDetail = contributionMonthByContributor.find((c) => (c.memberId ?? "anonymous") === contributorDetailKey) ?? null;
  const contributorDetailEntries = useMemo(
    () => contributionMonthEntries
      .filter((e) => (e.memberId ?? "anonymous") === contributorDetailKey)
      .sort((a, b) => new Date(b.dateRecorded).getTime() - new Date(a.dateRecorded).getTime()),
    [contributionMonthEntries, contributorDetailKey],
  );
  const contributionAllTimeTotal = useMemo(() => contributionEntries.reduce((s, e) => s + Number(e.amount), 0), [contributionEntries]);
  const contributionReportEntries = useMemo(
    () => contributionEntries.filter((e) => {
      const d = e.dateRecorded.slice(0, 10);
      return d >= appliedFrom && d <= appliedTo;
    }),
    [contributionEntries, appliedFrom, appliedTo],
  );
  const contributionReportTotal = useMemo(() => contributionReportEntries.reduce((s, e) => s + Number(e.amount), 0), [contributionReportEntries]);

  const exportContributionCsv = () => {
    const headers = ["Date", "Contributor", "Amount"];
    const rows = contributionReportEntries.map((e) => [
      format(new Date(e.dateRecorded), "yyyy-MM-dd"),
      memberName(e.memberId),
      String(e.amount),
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((v) => `"${v.replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `contributions-${appliedFrom}-to-${appliedTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const transactionDialog = canRecordTransaction && (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setForm({ ...emptyForm, streamType: canEdit ? "Tithe" : availableStreams[0] });
      }}
    >
      <DialogTrigger asChild>
        <Button size="lg" variant="secondary"><Plus className="h-4 w-4 mr-1" /> Add Transaction</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{isContributionOnly ? "Record a contribution" : "Record a transaction"}</DialogTitle></DialogHeader>
        <div className="space-y-4">
          {canEdit && (
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5"><ArrowLeftRight className="h-3.5 w-3.5" /> Transaction Type</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant={form.type === "income" ? "default" : "outline"}
                  className={form.type === "income" ? "bg-green-600 hover:bg-green-700" : ""}
                  onClick={() => setForm({ ...form, type: "income" })}
                >
                  <TrendingUp className="h-4 w-4 mr-1" /> Income
                </Button>
                <Button
                  type="button"
                  variant={form.type === "expense" ? "destructive" : "outline"}
                  onClick={() => setForm({ ...form, type: "expense" })}
                >
                  <TrendingDown className="h-4 w-4 mr-1" /> Expense
                </Button>
              </div>
            </div>
          )}

          <div className={isContributionOnly ? "grid grid-cols-1 gap-3" : "grid grid-cols-2 gap-3"}>
            {!isContributionOnly && (
              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5"><Tag className="h-3.5 w-3.5" /> {form.type === "income" ? "Income Category *" : "Expense Category *"}</Label>
                {form.type === "income" ? (
                  <Select value={form.streamType} onValueChange={(v) => setForm({ ...form, streamType: v as Stream })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{availableStreams.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                ) : (
                  <Select value={form.expenseCategory} onValueChange={(v) => setForm({ ...form, expenseCategory: v as ExpenseCategory })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{EXPENSE_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                  </Select>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5"><CalendarDays className="h-3.5 w-3.5" /> Transaction Date *</Label>
              <Input type="date" value={form.dateRecorded} onChange={(e) => setForm({ ...form, dateRecorded: e.target.value })} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Amount (GH₵) *</Label>
              <Input type="number" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </div>
            {form.type === "income" && (AGE_GROUP_STREAMS as readonly string[]).includes(form.streamType) && (
              <div className="space-y-1.5">
                <Label>Age Group</Label>
                <Select value={form.ageGroup} onValueChange={(v) => setForm({ ...form, ageGroup: v as AgeGroup })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="youth">Youth</SelectItem>
                    <SelectItem value="adult">Adult</SelectItem>
                    <SelectItem value="joint_service">Joint Service</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
            {form.type === "income" && !(AGE_GROUP_STREAMS as readonly string[]).includes(form.streamType) && !(NO_ATTRIBUTION_STREAMS as readonly string[]).includes(form.streamType) && (
              <div className="space-y-1.5">
                <Label>Member</Label>
                <Select value={form.memberId || "none"} onValueChange={(v) => setForm({ ...form, memberId: v === "none" ? "" : v })}>
                  <SelectTrigger><SelectValue placeholder="Anonymous" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— Anonymous —</SelectItem>
                    {members.map((m) => <SelectItem key={m._id} value={m._id}>{m.firstName} {m.lastName}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5"><FileText className="h-3.5 w-3.5" /> Description</Label>
            <Textarea placeholder="Optional note about this transaction" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
        </div>
        <DialogFooter><Button onClick={save}>Record</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (isContributionOnly) {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <Tabs defaultValue="dashboard">
          <TabsList className="print:hidden">
            <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
            <TabsTrigger value="reports">Reports</TabsTrigger>
          </TabsList>

          <TabsContent value="dashboard" className="space-y-6 mt-4">
            <Card className="overflow-hidden border-none bg-gradient-to-r from-emerald-700 to-green-600 text-white shadow-elevated">
              <CardContent className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15">
                      <Wallet className="h-5 w-5" />
                    </div>
                    <div>
                      <h1 className="font-display text-2xl md:text-3xl">Contributions</h1>
                      <p className="text-sm opacity-90">Record contributions from your family</p>
                    </div>
                  </div>
                  {transactionDialog}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 rounded-full bg-white/15 px-1 py-1">
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-white hover:bg-white/20" onClick={goPrevMonth}>
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <span className="text-xs font-medium px-2">{monthLabel}</span>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-white hover:bg-white/20" onClick={goNextMonth}>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </div>
                  <Badge className="bg-white/15 hover:bg-white/15 text-white gap-1">
                    Total This Month: {currency(contributionMonthTotal)}
                  </Badge>
                </div>
              </CardContent>
            </Card>

            <Card className="border-none bg-gradient-to-br from-emerald-600 to-green-500 text-white shadow-soft">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs uppercase tracking-wide opacity-90">Total Contributions (All Time)</div>
                  <div className="text-2xl font-semibold mt-1">{currency(contributionAllTimeTotal)}</div>
                </div>
                <div className="rounded-full bg-white/20 p-2"><Wallet className="h-5 w-5" /></div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-3">
                <div className="divide-y border rounded-md">
                  {contributionMonthByContributor.length === 0 && (
                    <div className="p-6 text-center text-sm text-muted-foreground">No contributions recorded this month.</div>
                  )}
                  {contributionMonthByContributor.map((c) => (
                    <button
                      key={c.memberId ?? "anonymous"}
                      type="button"
                      onClick={() => setContributorDetailKey(c.memberId ?? "anonymous")}
                      className="flex w-full items-center justify-between p-3 gap-3 text-left hover:bg-muted/50 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate">{memberName(c.memberId)}</div>
                        <div className="text-xs text-muted-foreground truncate">
                          {c.count > 1
                            ? `${c.count} contributions · latest ${format(new Date(c.lastDate), "d MMM yyyy")}`
                            : format(new Date(c.lastDate), "d MMM yyyy")}
                        </div>
                      </div>
                      <div className="font-semibold text-green-600">+ {currency(c.total)}</div>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="reports" className="space-y-6 mt-4">
            <Card>
              <CardContent className="p-4 space-y-4">
                <div className="flex flex-wrap items-end gap-3 print:hidden">
                  <div className="space-y-1.5">
                    <Label>From</Label>
                    <Input type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>To</Label>
                    <Input type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} />
                  </div>
                  <Button onClick={runReport}><Search className="h-4 w-4 mr-1" /> Search</Button>
                  <Button variant="outline" onClick={exportContributionCsv}><Download className="h-4 w-4 mr-1" /> Export Excel</Button>
                  <Button variant="outline" onClick={printReport}><Printer className="h-4 w-4 mr-1" /> Print</Button>
                </div>

                <div className="text-center text-sm">
                  <span className="font-semibold">Contribution Report</span> — From <span className="font-semibold">{appliedFrom}</span> To <span className="font-semibold">{appliedTo}</span>
                </div>

                <div className="text-center">
                  <Badge className="bg-slate-900 hover:bg-slate-900 text-white">Total Contributions: {currency(contributionReportTotal)}</Badge>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Contributor</th>
                      <th className="py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contributionReportEntries.length === 0 && (
                      <tr><td colSpan={3} className="py-6 text-center text-muted-foreground">No contributions in this date range.</td></tr>
                    )}
                    {contributionReportEntries.map((e) => (
                      <tr key={e._id} className="border-b last:border-0">
                        <td className="py-2 pr-3">{format(new Date(e.dateRecorded), "d MMM yyyy")}</td>
                        <td className="py-2 pr-3">{memberName(e.memberId)}</td>
                        <td className="py-2 text-right font-medium text-green-600">+ {currency(Number(e.amount))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <Dialog open={contributorDetailKey !== null} onOpenChange={(o) => !o && setContributorDetailKey(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{contributorDetail ? memberName(contributorDetail.memberId) : "Contributions"}</DialogTitle>
            </DialogHeader>
            <div className="divide-y border rounded-md">
              {contributorDetailEntries.map((e) => (
                <div key={e._id} className="flex items-center justify-between p-3 gap-3">
                  <div className="min-w-0">
                    <div className="text-sm">{format(new Date(e.dateRecorded), "d MMM yyyy")}</div>
                    {e.description && <div className="text-xs text-muted-foreground truncate">{e.description}</div>}
                  </div>
                  <div className="font-semibold text-green-600">+ {currency(Number(e.amount))}</div>
                </div>
              ))}
            </div>
            {contributorDetail && (
              <div className="flex items-center justify-between px-1 pt-1 font-semibold">
                <span>Total</span>
                <span className="text-green-600">+ {currency(contributorDetail.total)}</span>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <Tabs defaultValue="dashboard">
        <TabsList className="print:hidden">
          <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
          <TabsTrigger value="reports">Reports</TabsTrigger>
        </TabsList>

        <TabsContent value="dashboard" className="space-y-6 mt-4">
      <Card className="overflow-hidden border-none bg-gradient-to-r from-emerald-700 to-green-600 text-white shadow-elevated">
        <CardContent className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15">
                <Wallet className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-2xl md:text-3xl">Financial Dashboard</h1>
                <p className="text-sm opacity-90">Track and manage church finances</p>
              </div>
            </div>
            {transactionDialog}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-full bg-white/15 px-1 py-1">
              <Button size="icon" variant="ghost" className="h-7 w-7 text-white hover:bg-white/20" onClick={goPrevMonth}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-xs font-medium px-2">{monthLabel}</span>
              <Button size="icon" variant="ghost" className="h-7 w-7 text-white hover:bg-white/20" onClick={goNextMonth}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <Badge className="bg-white/15 hover:bg-white/15 text-white gap-1">
              {financialHealth === "Good" ? <CheckCircle2 className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
              Financial Health: {financialHealth}
            </Badge>
            <Badge className="bg-white/15 hover:bg-white/15 text-white gap-1">
              <Scale className="h-3 w-3" /> Balance: {currency(monthBalance)}
            </Badge>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="border-none bg-gradient-to-br from-emerald-600 to-green-500 text-white shadow-soft">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs uppercase tracking-wide opacity-90">Total Income</div>
              <div className="text-2xl font-semibold mt-1">{currency(monthIncome)}</div>
            </div>
            <div className="rounded-full bg-white/20 p-2"><TrendingUp className="h-5 w-5" /></div>
          </CardContent>
        </Card>
        <Card className="border-none bg-gradient-to-br from-rose-600 to-red-500 text-white shadow-soft">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs uppercase tracking-wide opacity-90">Total Expenses</div>
              <div className="text-2xl font-semibold mt-1">{currency(monthExpenses)}</div>
            </div>
            <div className="rounded-full bg-white/20 p-2"><TrendingDown className="h-5 w-5" /></div>
          </CardContent>
        </Card>
        <Card className="border-none bg-gradient-to-br from-blue-600 to-indigo-500 text-white shadow-soft">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <div className="text-xs uppercase tracking-wide opacity-90">Current Balance</div>
              <div className="text-2xl font-semibold mt-1">{currency(monthBalance)}</div>
            </div>
            <div className="rounded-full bg-white/20 p-2"><Scale className="h-5 w-5" /></div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-lg">Income vs Expenses <span className="text-xs font-normal text-muted-foreground">· Last 6 months</span></CardTitle></CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={last6Months}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Legend />
                <Bar dataKey="Income" fill="hsl(150 60% 40%)" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Expenses" fill="hsl(0 72% 55%)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-lg">Income by Category <span className="text-xs font-normal text-muted-foreground">· Current year</span></CardTitle></CardHeader>
          <CardContent className="h-64">
            {categoryBreakdown.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-muted-foreground">No income recorded this year.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={categoryBreakdown} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={2}>
                    {categoryBreakdown.map((entry) => (
                      <Cell key={entry.name} fill={CATEGORY_COLORS[entry.name] ?? "hsl(220 10% 60%)"} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => currency(v)} />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v as "all" | EntryType); setCategoryFilter("all"); }}>
              <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                <SelectItem value="income">Income</SelectItem>
                <SelectItem value="expense">Expense</SelectItem>
              </SelectContent>
            </Select>
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="w-[200px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {categoryOptions.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="divide-y border rounded-md">
            {filtered.length === 0 && <div className="p-6 text-center text-sm text-muted-foreground">No entries yet.</div>}
            {filtered.map((e) => (
              <div key={e._id} className="flex items-center justify-between p-3 gap-3">
                <div className="min-w-0">
                  <div className="font-medium truncate">{entryPrimaryLabel(e)}</div>
                  <div className="text-xs text-muted-foreground truncate">
                    {format(new Date(e.dateRecorded), "d MMM yyyy")}
                    {e.type === "income" && e.description && ` · ${e.description}`}
                  </div>
                </div>
                <Badge variant="outline" className={e.type === "income" ? "text-green-700 border-green-300" : "text-red-700 border-red-300"}>
                  {e.type === "income" ? e.streamType : e.expenseCategory}
                </Badge>
                <div className={`font-semibold w-36 text-right ${e.type === "income" ? "text-green-600" : "text-red-600"}`}>
                  {e.type === "income" ? "+" : "−"} {currency(Number(e.amount))}
                </div>
                {canEdit && (
                  <Button size="icon" variant="ghost" onClick={() => remove(e._id)}>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
        </TabsContent>

        <TabsContent value="reports" className="space-y-6 mt-4">
          <Card>
            <CardContent className="p-4 space-y-4">
              <div className="flex flex-wrap items-end gap-3 print:hidden">
                <div className="space-y-1.5">
                  <Label>From</Label>
                  <Input type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>To</Label>
                  <Input type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} />
                </div>
                <Button onClick={runReport}><Search className="h-4 w-4 mr-1" /> Search</Button>
                <Button variant="outline" onClick={exportCsv}><Download className="h-4 w-4 mr-1" /> Export Excel</Button>
                <Button variant="outline" onClick={printReport}><Printer className="h-4 w-4 mr-1" /> Print</Button>
                <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
                  <Checkbox checked={printExpenses} onCheckedChange={(v) => setPrintExpenses(!!v)} />
                  Include expenses when printing
                </label>
              </div>

              <div className="hidden print:block text-center text-2xl font-bold">
                Calvary Baptist Church - Akotolante. Management System.
              </div>

              <div className="text-center text-sm">
                <span className="font-semibold">Financial Report</span> — From <span className="font-semibold">{appliedFrom}</span> To <span className="font-semibold">{appliedTo}</span>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Income by age group</h3>
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/40 text-left">
                        <th className="py-2 px-3 font-semibold">Stream</th>
                        <th className="py-2 px-3 text-right font-semibold">Youth</th>
                        <th className="py-2 px-3 text-right font-semibold">Adult</th>
                        {hasJointService && <th className="py-2 px-3 text-right font-semibold">Joint Service</th>}
                        <th className="py-2 px-3 text-right font-semibold">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ageGroupBreakdown.filter((b) => b.total > 0).length === 0 && (
                        <tr><td colSpan={hasJointService ? 5 : 4} className="py-4 px-3 text-center text-muted-foreground">No age-group income in this period.</td></tr>
                      )}
                      {ageGroupBreakdown.filter((b) => b.total > 0).map(({ stream, youth, adult, jointService, total }) => (
                        <tr key={stream} className="border-b last:border-0">
                          <td className="py-2 px-3 font-medium whitespace-nowrap">{stream}</td>
                          <td className="py-2 px-3 text-right">{youth > 0 ? <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white">{currency(youth)}</Badge> : "—"}</td>
                          <td className="py-2 px-3 text-right">{adult > 0 ? <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white">{currency(adult)}</Badge> : "—"}</td>
                          {hasJointService && <td className="py-2 px-3 text-right">{jointService > 0 ? <Badge className="bg-emerald-600 hover:bg-emerald-600 text-white">{currency(jointService)}</Badge> : "—"}</td>}
                          <td className="py-2 px-3 text-right"><Badge className="bg-emerald-700 hover:bg-emerald-700 text-white font-semibold">{currency(total)}</Badge></td>
                        </tr>
                      ))}
                      <tr className="bg-muted/30">
                        <td className="py-2 px-3 font-semibold" colSpan={hasJointService ? 4 : 3}>Main Income Total</td>
                        <td className="py-2 px-3 text-right"><Badge className="bg-emerald-800 hover:bg-emerald-800 text-white font-semibold">{currency(mainIncomeTotal)}</Badge></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Other income streams</h3>
                <div className="overflow-x-auto rounded-md border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b bg-muted/40 text-left">
                        <th className="py-2 px-3 font-semibold">Stream</th>
                        <th className="py-2 px-3 text-right font-semibold">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {otherIncomeBreakdown.filter((b) => b.total > 0).length === 0 && (
                        <tr><td colSpan={2} className="py-4 px-3 text-center text-muted-foreground">No other income in this period.</td></tr>
                      )}
                      {otherIncomeBreakdown.filter((b) => b.total > 0).map(({ stream, total }) => (
                        <tr key={stream} className="border-b last:border-0">
                          <td className="py-2 px-3 font-medium whitespace-nowrap">{stream}</td>
                          <td className="py-2 px-3 text-right"><Badge className="bg-emerald-600 hover:bg-emerald-600 text-white">{currency(total)}</Badge></td>
                        </tr>
                      ))}
                      <tr className="bg-muted/30">
                        <td className="py-2 px-3 font-semibold">Other Income Total</td>
                        <td className="py-2 px-3 text-right"><Badge className="bg-emerald-800 hover:bg-emerald-800 text-white font-semibold">{currency(otherIncomeTotal)}</Badge></td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className={printExpenses ? "" : "print:hidden"}>
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">Expenses</h3>
                  <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b bg-muted/40 text-left">
                          <th className="py-2 px-3 font-semibold">Category</th>
                          <th className="py-2 px-3 text-right font-semibold">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {expenseBreakdown.filter((b) => b.total > 0).length === 0 && (
                          <tr><td colSpan={2} className="py-4 px-3 text-center text-muted-foreground">No expenses in this period.</td></tr>
                        )}
                        {expenseBreakdown.filter((b) => b.total > 0).map(({ category, total }) => (
                          <tr key={category} className="border-b last:border-0">
                            <td className="py-2 px-3 font-medium whitespace-nowrap">{category}</td>
                            <td className="py-2 px-3 text-right"><Badge className="bg-rose-600 hover:bg-rose-600 text-white">{currency(total)}</Badge></td>
                          </tr>
                        ))}
                        <tr className="bg-muted/30">
                          <td className="py-2 px-3 font-semibold">Grand Expense Total</td>
                          <td className="py-2 px-3 text-right"><Badge className="bg-red-800 hover:bg-red-800 text-white font-semibold">{currency(grandExpenseTotal)}</Badge></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Attribution</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {reportEntries.length === 0 && (
                    <tr><td colSpan={5} className="py-6 text-center text-muted-foreground">No entries in this date range.</td></tr>
                  )}
                  {reportEntries.map((e) => (
                    <tr key={e._id} className={`border-b last:border-0 ${e.type === "expense" && !printExpenses ? "print:hidden" : ""}`}>
                      <td className="py-2 pr-3">{format(new Date(e.dateRecorded), "d MMM yyyy")}</td>
                      <td className="py-2 pr-3 capitalize">{e.type}</td>
                      <td className="py-2 pr-3">{e.type === "income" ? e.streamType : e.expenseCategory}</td>
                      <td className="py-2 pr-3">{entryPrimaryLabel(e)}</td>
                      <td className={`py-2 text-right font-medium ${e.type === "income" ? "text-green-600" : "text-red-600"}`}>
                        {e.type === "income" ? "+" : "−"} {currency(Number(e.amount))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
