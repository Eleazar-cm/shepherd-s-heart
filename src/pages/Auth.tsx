import { useEffect, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { z } from "zod";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { OfflineBanner } from "@/components/OfflineBanner";
import { InstallAppButton } from "@/components/InstallApp";
import { useAuth } from "@/hooks/useAuth";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";

const schema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Username must be at least 3 characters")
    .max(40, "Username too long")
    .regex(/^[a-z0-9._-]+$/, "Use letters, numbers, . _ - only"),
  pin: z.string().regex(/^\d{4}$/, "PIN must be exactly 4 digits"),
});

export default function Auth() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");

  useEffect(() => {
    if (!loading && user) navigate("/", { replace: true });
  }, [user, loading, navigate]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = schema.safeParse({ username, pin });
    if (!parsed.success) return toast.error(parsed.error.issues[0].message);
    setBusy(true);
    try {
      const loggedInUser = await login(parsed.data.username, parsed.data.pin);
      if (loggedInUser.roles.includes("admin")) {
        toast.success("Welcome back, admin");
        navigate("/admin", { replace: true });
      } else {
        toast.success("Welcome back");
        navigate("/", { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        toast.error(err.message);
      } else if (!navigator.onLine) {
        toast.error("You are offline. Connect to the internet to sign in.");
      } else {
        toast.error("Cannot reach the server. Check your connection and try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-soft flex items-center justify-center p-4 relative">
      <div className="absolute top-4 left-4">
        <InstallAppButton />
      </div>
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md">
        <OfflineBanner className="mb-4 rounded-lg border border-accent/30" />
        <Link to="/" className="flex flex-col items-center justify-center gap-3 mb-6">
          <Logo className="h-16 w-16" />
          <div className="text-center">
            <div className="font-display text-2xl tracking-wide">CBC</div>
            <div className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">AKOTOLANTE&nbsp;</div>
          </div>
        </Link>
        <Card className="shadow-elevated border-border/60">
          <CardHeader>
            <CardTitle className="font-display text-2xl">Welcome</CardTitle>
            <CardDescription>Sign in with your username and PIN.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSignIn} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  autoCapitalize="none"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="pin">PIN</Label>
                <Input
                  id="pin"
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  autoComplete="current-password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
