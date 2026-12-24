import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Coins, Send, RefreshCw, History, MessageSquarePlus, CheckCircle2, Clock, MessageSquare, Users, Mail, AlertTriangle, Search,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { ScopeContext } from "@/lib/scope";
import { toast } from "@/hooks/use-toast";

type Member = {
  _id: string;
  firstName: string;
  lastName: string;
  phoneNumber: string | null;
  email: string | null;
  family: string | null;
  status?: string;
};

type SmsItem = {
  _id: string;
  senderName: string;
  message: string;
  recipientCount: number;
  deliveredCount: number;
  failedCount: number;
  segments: number;
  creditsUsed: number;
  status: "delivered" | "queued" | "partial" | "failed" | "sent" | "pending";
  audience: string;
  sandbox: boolean;
  errorMessage: string | null;
  failedNumbers?: string[];
  createdAt: string;
};

type SmsStats = {
  total: number;
  sent: number;
  partial: number;
  pending: number;
  failed: number;
  todays: number;
  creditsUsed: number;
  successRate: number;
};

type SmsStatusResponse = {
  configured: boolean;
  emailConfigured: boolean;
  provider: string;
  senderId: string;
  sandbox: boolean;
  balance: number | null;
  history: SmsItem[];
  stats: SmsStats;
};

const FAMILIES = ["SHALOM", "JIREH", "MYSTERIO", "RAPHA"];
const EMPTY_STATS: SmsStats = {
  total: 0,
  sent: 0,
  partial: 0,
  pending: 0,
  failed: 0,
  todays: 0,
  creditsUsed: 0,
  successRate: 0,
};

export default function SMS() {
  const { isStaff, isFamilyHead } = useAuth();
  const canUseBroadcast = isStaff || isFamilyHead;

  const [members, setMembers] = useState<Member[]>([]);
  const [statusData, setStatusData] = useState<SmsStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [scopedFamily, setScopedFamily] = useState<string | null>(null);

  const [composeOpen, setComposeOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [audience, setAudience] = useState<string>("all");
  const [composeMode, setComposeMode] = useState<"audience" | "selected">("audience");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);

  const [emailComposeOpen, setEmailComposeOpen] = useState(false);
  const [emailAudience, setEmailAudience] = useState<string>("all");
  const [emailSubject, setEmailSubject] = useState("A message from CBC Akotolante");
  const [emailMessage, setEmailMessage] = useState("");
  const [emailSending, setEmailSending] = useState(false);

  const loadStatus = useCallback(async (showToast = false) => {
    try {
      const data = await api.get<SmsStatusResponse>("/sms/status");
      setStatusData(data);
      if (showToast) {
        toast({ title: "Status refreshed", description: "SMS gateway balance and delivery history updated." });
      }
    } catch (err) {
      toast({
        title: "Failed to load SMS status",
        description: err instanceof ApiError ? err.message : "Could not reach server.",
        variant: "destructive",
      });
    }
  }, []);

  useEffect(() => {
    if (!canUseBroadcast) return;
    let active = true;

    (async () => {
      try {
        const requests: [Promise<{ members: Member[] }>, Promise<SmsStatusResponse>, Promise<{ scope: ScopeContext }> | null] = [
          api.get<{ members: Member[] }>("/members"),
          api.get<SmsStatusResponse>("/sms/status"),
          !isStaff && isFamilyHead ? api.get<{ scope: ScopeContext }>("/auth/me/scope") : null,
        ];
        const [memRes, smsRes, scopeRes] = await Promise.all([
          requests[0],
          requests[1],
          requests[2] ?? Promise.resolve(null),
        ]);
        if (!active) return;
        setMembers(memRes.members);
        setStatusData(smsRes);
        if (scopeRes?.scope.kind === "family") {
          setScopedFamily(scopeRes.scope.family);
          setAudience(scopeRes.scope.family);
          setEmailAudience(scopeRes.scope.family);
        }
      } catch (err) {
        if (!active) return;
        toast({
          title: "Error loading broadcast page",
          description: err instanceof ApiError ? err.message : "Could not load data.",
          variant: "destructive",
        });
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [canUseBroadcast, isStaff, isFamilyHead]);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status !== "Deceased" && m.status !== "Removed"),
    [members],
  );

  const recipients = useMemo(() => {
    const list = activeMembers.filter((m) => Boolean(m.phoneNumber?.trim()));
    if (audience === "all") return list;
    return list.filter((m) => m.family === audience);
  }, [activeMembers, audience]);

  const selectedRecipients = useMemo(
    () => activeMembers.filter((m) => selectedMemberIds.includes(m._id) && Boolean(m.phoneNumber?.trim())),
    [activeMembers, selectedMemberIds],
  );

  const selectableMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return activeMembers
      .filter((m) => Boolean(m.phoneNumber?.trim()))
      .filter((m) => !scopedFamily || m.family === scopedFamily)
      .filter((m) => {
        if (!q) return true;
        const name = `${m.firstName} ${m.lastName}`.toLowerCase();
        return name.includes(q) || (m.phoneNumber ?? "").toLowerCase().includes(q);
      })
      .sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`));
  }, [activeMembers, scopedFamily, memberSearch]);

  const composeRecipientCount = composeMode === "selected" ? selectedRecipients.length : recipients.length;

  const toggleMember = (id: string, checked: boolean) => {
    setSelectedMemberIds((prev) => (checked ? [...prev, id] : prev.filter((x) => x !== id)));
  };

  const resetCompose = () => {
    setComposeMode("audience");
    setSelectedMemberIds([]);
    setMemberSearch("");
  };

  const emailRecipients = useMemo(() => {
    const list = activeMembers.filter((m) => Boolean(m.email?.trim()));
    if (emailAudience === "all") return list;
    return list.filter((m) => m.family === emailAudience);
  }, [activeMembers, emailAudience]);

  const audienceOptions = scopedFamily ? [scopedFamily] : FAMILIES;
  const stats = statusData?.stats ?? EMPTY_STATS;
  const history = statusData?.history ?? [];

  const handleSend = async () => {
    if (!message.trim()) {
      toast({ title: "Message required", description: "Type a message before sending." });
      return;
    }
    const isSelectedMode = composeMode === "selected";
    const chosen = isSelectedMode ? selectedRecipients : recipients;
    if (chosen.length === 0) {
      toast({
        title: "No recipients",
        description: isSelectedMode
          ? "Select at least one member with a phone number."
          : "No members with phone numbers match the selected audience.",
      });
      return;
    }
    setSending(true);
    try {
      const res = await api.post<{ broadcast: SmsItem; balance: number | null }>(
        "/sms/send",
        isSelectedMode
          ? { memberIds: chosen.map((m) => m._id), message: message.trim() }
          : { audience, message: message.trim() },
      );
      setMessage("");
      setComposeOpen(false);
      resetCompose();
      await loadStatus(false);
      toast({
        title: res.broadcast.sandbox ? "SMS sent (Sandbox mode)" : "SMS submitted to Arkesel",
        description: res.broadcast.sandbox
          ? "Test mode is on. Arkesel does not deliver sandbox messages to phones."
          : "Arkesel accepted the message. The delivery status appears in Message History after the network reports it.",
      });
    } catch (err) {
      await loadStatus(false);
      toast({
        title: "SMS failed",
        description: err instanceof ApiError ? err.message : "Could not send SMS broadcast.",
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  };

  const handleResendFailed = async (h: SmsItem) => {
    setResendingId(h._id);
    try {
      const res = await api.post<{ broadcast: SmsItem; skippedNumbers?: string[] }>(
        `/sms/${h._id}/resend-failed`,
      );
      await loadStatus(false);
      const skipped = res.skippedNumbers ?? [];
      toast({
        title: "Resent to failed numbers",
        description:
          skipped.length > 0
            ? `Sent to ${res.broadcast.recipientCount - skipped.length} number(s). Skipped invalid numbers: ${skipped.join(", ")}. Fix the member records and send again.`
            : `Sent to ${res.broadcast.recipientCount} failed number(s). Check the status in Message History.`,
      });
    } catch (err) {
      toast({
        title: "Resend failed",
        description: err instanceof ApiError ? err.message : "Could not resend the message.",
        variant: "destructive",
      });
    } finally {
      setResendingId(null);
    }
  };

  const handleSendEmail = async () => {
    if (!emailSubject.trim()) {
      toast({ title: "Subject required", description: "Enter an email subject." });
      return;
    }
    if (!emailMessage.trim()) {
      toast({ title: "Message required", description: "Type a message before sending." });
      return;
    }
    if (emailRecipients.length === 0) {
      toast({ title: "No recipients", description: "No members with an email match the selected audience." });
      return;
    }
    setEmailSending(true);
    try {
      const res = await api.post<{ sent: number; failed: number; total: number }>("/email/broadcast", {
        audience: emailAudience,
        subject: emailSubject.trim(),
        message: emailMessage.trim(),
      });
      setEmailMessage("");
      setEmailComposeOpen(false);
      if (res.failed === 0) {
        toast({ title: "Emails sent", description: `Sent to ${res.sent} recipient(s).` });
      } else {
        toast({
          title: "Some emails failed",
          description: `${res.sent} sent, ${res.failed} failed.`,
          variant: "destructive",
        });
      }
    } catch (err) {
      toast({
        title: "Email failed",
        description: err instanceof ApiError ? err.message : "Could not send email broadcast.",
        variant: "destructive",
      });
    } finally {
      setEmailSending(false);
    }
  };

  const refreshStatus = async () => {
    setRefreshing(true);
    await loadStatus(true);
    setRefreshing(false);
  };

  if (!canUseBroadcast) return <Navigate to="/" replace />;

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      {!loading && statusData && (!statusData.configured || statusData.sandbox || !statusData.emailConfigured) && (
        <Card className="border-amber-300/80 bg-amber-50/70 dark:bg-amber-950/20 dark:border-amber-900/60">
          <CardContent className="p-4 flex items-start gap-3 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" />
            <div className="space-y-1">
              {!statusData.configured && (
                <div>
                  <strong>SMS gateway not configured:</strong> Add <code className="font-mono">ARKESEL_API_KEY</code> in{" "}
                  <code className="font-mono">server/.env</code> and restart the server to send real SMS messages.
                </div>
              )}
              {statusData.configured && statusData.sandbox && (
                <div>
                  <strong>Arkesel Sandbox Mode is ON:</strong> Test broadcasts succeed without billing or delivering real texts. Set{" "}
                  <code className="font-mono">ARKESEL_SANDBOX=false</code> in <code className="font-mono">server/.env</code> when ready to go live.
                </div>
              )}
              {!statusData.emailConfigured && (
                <div>
                  <strong>Email sender not configured:</strong> Set a verified Brevo sender address in{" "}
                  <code className="font-mono">SMTP_FROM</code> inside <code className="font-mono">server/.env</code> to enable Email Broadcast.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="shadow-soft">
        <CardContent className="p-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="flex-1 space-y-4">
              <div className="flex items-center gap-3 flex-wrap">
                <h1 className="text-2xl font-display tracking-wide">SMS Broadcast</h1>
                {statusData && (
                  <Badge variant="secondary" className={statusData.configured ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}>
                    {statusData.configured
                      ? statusData.sandbox
                        ? `Arkesel · Sandbox (${statusData.senderId})`
                        : `Arkesel · Live (${statusData.senderId})`
                      : "Arkesel · Key Missing"}
                  </Badge>
                )}
              </div>
              <div className="grid sm:grid-cols-2 gap-3 max-w-xl">
                <div className="flex items-center gap-3 rounded-lg border bg-gradient-soft p-3">
                  <div className="h-10 w-10 rounded-md bg-amber-100 text-amber-600 flex items-center justify-center">
                    <Coins className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-xs text-muted-foreground">Account Balance:</div>
                    <div className="font-semibold text-emerald-600">
                      {statusData?.balance !== null && statusData?.balance !== undefined
                        ? `${statusData.balance.toLocaleString()} SMS`
                        : statusData?.configured
                          ? "Unavailable"
                          : "Not configured"}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 rounded-lg border bg-gradient-soft p-3">
                  <div className="h-10 w-10 rounded-md bg-sky-100 text-sky-600 flex items-center justify-center">
                    <Send className="h-5 w-5" />
                  </div>
                  <div className="flex-1">
                    <div className="text-xs text-muted-foreground">Credits Used:</div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{stats.creditsUsed} SMS</span>
                      <Badge variant="secondary" className="bg-sky-100 text-sky-700 hover:bg-sky-100">
                        {stats.successRate}% Success Rate
                      </Badge>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={refreshStatus} disabled={refreshing}>
                <RefreshCw className={`h-4 w-4 mr-2 ${refreshing ? "animate-spin" : ""}`} /> Refresh Status
              </Button>
              <Button variant="secondary" onClick={() => setHistoryOpen(true)}>
                <History className="h-4 w-4 mr-2" /> View Messages
              </Button>
              <Dialog open={composeOpen} onOpenChange={(open) => { setComposeOpen(open); if (!open) resetCompose(); }}>
                <DialogTrigger asChild>
                  <Button className="bg-emerald-600 hover:bg-emerald-700 text-white">
                    <MessageSquarePlus className="h-4 w-4 mr-2" /> Compose SMS
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Compose SMS</DialogTitle>
                    <DialogDescription>
                      Send an SMS to a group, or pick one or more individual members. Each 160-character segment per recipient uses 1 credit.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label>Send to</Label>
                      <Select value={composeMode} onValueChange={(v) => setComposeMode(v as "audience" | "selected")}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="audience">Group</SelectItem>
                          <SelectItem value="selected">Selected members</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {composeMode === "audience" ? (
                      <div className="space-y-2">
                        <Label>Audience</Label>
                        <Select value={audience} onValueChange={setAudience} disabled={Boolean(scopedFamily)}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {!scopedFamily && (
                              <SelectItem value="all">
                                All members ({activeMembers.filter((m) => Boolean(m.phoneNumber?.trim())).length})
                              </SelectItem>
                            )}
                            {audienceOptions.map((f) => (
                              <SelectItem key={f} value={f}>{f}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <Label>Members ({selectedMemberIds.length} selected)</Label>
                          {selectedMemberIds.length > 0 && (
                            <button
                              type="button"
                              className="text-xs text-muted-foreground underline"
                              onClick={() => setSelectedMemberIds([])}
                            >
                              Clear
                            </button>
                          )}
                        </div>
                        <div className="relative">
                          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                          <Input
                            className="pl-8"
                            placeholder="Search by name or phone…"
                            value={memberSearch}
                            onChange={(e) => setMemberSearch(e.target.value)}
                          />
                        </div>
                        <div className="max-h-56 overflow-y-auto rounded-md border divide-y">
                          {selectableMembers.length === 0 && (
                            <div className="p-3 text-sm text-muted-foreground">
                              No members with a phone number found.
                            </div>
                          )}
                          {selectableMembers.map((m) => (
                            <label key={m._id} className="flex items-center gap-3 px-3 py-2 cursor-pointer hover:bg-muted/50">
                              <Checkbox
                                checked={selectedMemberIds.includes(m._id)}
                                onCheckedChange={(checked) => toggleMember(m._id, checked === true)}
                              />
                              <div className="flex-1 min-w-0">
                                <div className="text-sm truncate">{m.firstName} {m.lastName}</div>
                                <div className="text-xs text-muted-foreground truncate">
                                  {m.phoneNumber}{m.family ? ` · ${m.family}` : ""}
                                </div>
                              </div>
                            </label>
                          ))}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          Select one member for a single SMS, or select several.
                        </div>
                      </div>
                    )}
                    <div className="space-y-2">
                      <Label>Message</Label>
                      <Textarea
                        rows={5}
                        maxLength={480}
                        placeholder="Type your message…"
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                      />
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>{message.length}/480 chars · ~{Math.max(1, Math.ceil(message.length / 160))} segment(s)</span>
                        <span className="flex items-center gap-1">
                          <Users className="h-3 w-3" /> {composeRecipientCount} recipient(s)
                        </span>
                      </div>
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="ghost" onClick={() => setComposeOpen(false)}>Cancel</Button>
                    <Button onClick={handleSend} disabled={sending} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                      <Send className="h-4 w-4 mr-2" /> {sending ? "Sending…" : "Send Now"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
              <Dialog open={emailComposeOpen} onOpenChange={setEmailComposeOpen}>
                <DialogTrigger asChild>
                  <Button variant="secondary">
                    <Mail className="h-4 w-4 mr-2" /> Email Broadcast
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Email Broadcast</DialogTitle>
                    <DialogDescription>
                      Send a real email to members with an email address on file.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label>Audience</Label>
                      <Select value={emailAudience} onValueChange={setEmailAudience} disabled={Boolean(scopedFamily)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {!scopedFamily && (
                            <SelectItem value="all">
                              All members ({activeMembers.filter((m) => Boolean(m.email?.trim())).length})
                            </SelectItem>
                          )}
                          {audienceOptions.map((f) => (
                            <SelectItem key={f} value={f}>{f}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Subject</Label>
                      <Input
                        maxLength={200}
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        placeholder="Email subject"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Message</Label>
                      <Textarea
                        rows={5}
                        maxLength={2000}
                        placeholder="Type your message…"
                        value={emailMessage}
                        onChange={(e) => setEmailMessage(e.target.value)}
                      />
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>{emailMessage.length}/2000 chars</span>
                        <span className="flex items-center gap-1">
                          <Users className="h-3 w-3" /> {emailRecipients.length} recipients
                        </span>
                      </div>
                    </div>
                  </div>
                  <DialogFooter>
                    <Button variant="ghost" onClick={() => setEmailComposeOpen(false)}>Cancel</Button>
                    <Button onClick={handleSendEmail} disabled={emailSending}>
                      <Send className="h-4 w-4 mr-2" /> {emailSending ? "Sending…" : "Send Now"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-soft">
        <CardHeader>
          <CardTitle className="text-base">SMS Statistics</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid md:grid-cols-3 gap-4">
            <StatTile label="Total SMS" value={stats.total} footerLabel="Today's Messages" footerValue={stats.todays} icon={<Send className="h-5 w-5" />} tone="sky" />
            <StatTile label="Delivered" value={stats.sent} footerLabel="Partial Batches" footerValue={stats.partial} icon={<CheckCircle2 className="h-5 w-5" />} tone="emerald" />
            <StatTile label="Queued" value={stats.pending} footerLabel="Failed" footerValue={stats.failed} icon={<Clock className="h-5 w-5" />} tone="amber" />
          </div>
        </CardContent>
      </Card>

      <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Message History</DialogTitle>
            <DialogDescription>Recent SMS broadcasts. Delivery status is checked with Arkesel.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto divide-y">
            {history.length === 0 && (
              <div className="text-sm text-muted-foreground py-8 text-center">
                <MessageSquare className="h-8 w-8 mx-auto mb-2 opacity-50" />
                No messages sent yet.
              </div>
            )}
            {history.map((h) => (
              <div key={h._id} className="py-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge
                      variant="secondary"
                      className={
                        h.status === "delivered" || h.status === "sent" ? "bg-emerald-100 text-emerald-700"
                          : h.status === "partial" || h.status === "queued" || h.status === "pending" ? "bg-amber-100 text-amber-700"
                            : "bg-rose-100 text-rose-700"
                      }
                    >
                      {h.status}
                    </Badge>
                    {h.sandbox && (
                      <Badge variant="outline" className="text-[11px]">Sandbox</Badge>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {new Date(h.createdAt).toLocaleString()}
                  </span>
                </div>
                <div className="text-sm">{h.message}</div>
                <div className="text-xs text-muted-foreground">
                  {h.audience === "all" ? "All members" : h.audience === "selected" ? "Selected members" : h.audience} · {h.deliveredCount}/{h.recipientCount} delivered · {h.failedCount} failed · {h.segments} seg(s) · by {h.senderName}
                </div>
                {h.errorMessage && (
                  <div className="text-xs text-rose-600">{h.errorMessage}</div>
                )}
                {(h.status === "failed" || h.status === "partial") && (h.failedNumbers?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-rose-600">
                      Failed numbers: {h.failedNumbers!.join(", ")}
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleResendFailed(h)}
                      disabled={resendingId !== null}
                    >
                      <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${resendingId === h._id ? "animate-spin" : ""}`} />
                      {resendingId === h._id ? "Resending…" : `Resend to failed (${h.failedNumbers!.length})`}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatTile({
  label, value, footerLabel, footerValue, icon, tone,
}: {
  label: string; value: number; footerLabel: string; footerValue: number;
  icon: React.ReactNode; tone: "sky" | "emerald" | "amber";
}) {
  const tones: Record<string, string> = {
    sky: "from-sky-50 to-sky-100 text-sky-700 border-sky-200 dark:from-sky-950/40 dark:to-sky-900/30 dark:text-sky-300 dark:border-sky-900/50",
    emerald: "from-emerald-50 to-emerald-100 text-emerald-700 border-emerald-200 dark:from-emerald-950/40 dark:to-emerald-900/30 dark:text-emerald-300 dark:border-emerald-900/50",
    amber: "from-amber-50 to-amber-100 text-amber-700 border-amber-200 dark:from-amber-950/40 dark:to-amber-900/30 dark:text-amber-300 dark:border-amber-900/50",
  };
  const iconBg: Record<string, string> = {
    sky: "bg-sky-500 text-white",
    emerald: "bg-emerald-500 text-white",
    amber: "bg-amber-500 text-white",
  };
  return (
    <div className={`rounded-xl border bg-gradient-to-br p-4 ${tones[tone]}`}>
      <div className="flex items-start justify-between">
        <div>
          <div className="text-xs uppercase tracking-wide opacity-80">{label}</div>
          <div className="text-3xl font-semibold mt-1">{value}</div>
        </div>
        <div className={`h-9 w-9 rounded-full flex items-center justify-center ${iconBg[tone]}`}>{icon}</div>
      </div>
      <div className="mt-6 flex items-center justify-between text-sm border-t border-current/10 pt-3">
        <span className="opacity-80">{footerLabel}</span>
        <span className="font-semibold">{footerValue}</span>
      </div>
    </div>
  );
}
