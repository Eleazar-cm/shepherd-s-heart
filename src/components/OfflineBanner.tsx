import { WifiOff } from "lucide-react";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export function OfflineBanner({ className = "" }: { className?: string }) {
  const online = useOnlineStatus();
  if (online) return null;

  return (
    <div
      role="status"
      className={`flex items-center justify-center gap-2 border-b border-accent/30 bg-accent/15 px-4 py-2 text-center text-sm text-foreground print:hidden ${className}`}
    >
      <WifiOff className="h-4 w-4 shrink-0 text-accent" />
      <span>You are offline. Check your internet connection. Data will load when you are back online.</span>
    </div>
  );
}
