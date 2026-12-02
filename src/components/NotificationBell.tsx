import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { Badge } from "@/components/ui/badge";

type N = { _id: string; title: string; body: string | null; category: string; link: string | null; readAt: string | null; createdAt: string };

const POLL_INTERVAL_MS = 20_000;

export function NotificationBell() {
  const { user } = useAuth();
  const [items, setItems] = useState<N[]>([]);
  const [open, setOpen] = useState(false);

  const load = async () => {
    if (!user) return;
    const { notifications } = await api.get<{ notifications: N[] }>("/notifications");
    setItems(notifications);
  };

  useEffect(() => {
    if (!user) return;
    load();
    const id = setInterval(load, POLL_INTERVAL_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const unread = items.filter((i) => !i.readAt).length;

  const markAll = async () => {
    if (!user || unread === 0) return;
    await api.patch("/notifications/mark-all-read");
    load();
  };

  if (!user) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative">
          <Bell className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 rounded-full bg-destructive text-destructive-foreground text-[10px] flex items-center justify-center px-1">
              {unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="p-3 border-b flex items-center justify-between">
          <span className="font-semibold text-sm">Notifications</span>
          {unread > 0 && <Button size="sm" variant="ghost" onClick={markAll}>Mark all read</Button>}
        </div>
        <ScrollArea className="max-h-96">
          {items.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">No notifications</div>
          ) : (
            <ul className="divide-y">
              {items.map((n) => {
                const content = (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-medium">{n.title}</div>
                      <Badge variant="outline" className="text-[10px] capitalize">{n.category}</Badge>
                    </div>
                    {n.body && <p className="text-xs text-muted-foreground mt-1">{n.body}</p>}
                    <div className="text-[10px] text-muted-foreground mt-1">{new Date(n.createdAt).toLocaleString()}</div>
                  </>
                );
                return (
                  <li key={n._id} className={!n.readAt ? "bg-muted/40" : ""}>
                    {n.link ? (
                      <Link to={n.link} className="block p-3 hover:bg-muted/60" onClick={() => setOpen(false)}>
                        {content}
                      </Link>
                    ) : (
                      <div className="p-3">{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
