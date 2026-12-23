import { useEffect, useReducer, useState } from "react";
import { Download, Share, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  canPromptInstall,
  isInstalled,
  isIosSafari,
  promptInstall,
  subscribeInstall,
} from "@/lib/install";

function useInstallState() {
  const [, forceUpdate] = useReducer((n: number) => n + 1, 0);
  useEffect(() => subscribeInstall(forceUpdate), []);
  return { canPrompt: canPromptInstall(), installed: isInstalled(), iosSafari: isIosSafari() };
}

export function InstallAppButton() {
  const { canPrompt, installed, iosSafari } = useInstallState();
  const [helpOpen, setHelpOpen] = useState(false);

  if (installed || (!canPrompt && !iosSafari)) return null;

  const handleClick = async () => {
    if (canPrompt) {
      const outcome = await promptInstall();
      if (outcome === "unavailable") setHelpOpen(true);
    } else {
      setHelpOpen(true);
    }
  };

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={handleClick}
        className="gap-1.5 px-2 sm:px-3"
        aria-label="Install app"
        title="Install app"
      >
        <Download className="h-4 w-4" />
        <span className="hidden sm:inline">Install app</span>
      </Button>

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Smartphone className="h-5 w-5 text-primary" />
              Install app
            </DialogTitle>
            <DialogDescription>
              {iosSafari
                ? "Add Calvary Baptist Church - Akotolante to your iPhone home screen."
                : "Add Calvary Baptist Church - Akotolante to your home screen."}
            </DialogDescription>
          </DialogHeader>

          {iosSafari ? (
            <ol className="space-y-4 text-sm">
              <li className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  1
                </span>
                <span>
                  Tap the <Share className="inline h-4 w-4 align-text-bottom" /> <strong>Share</strong> button in
                  Safari&apos;s toolbar.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  2
                </span>
                <span>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </span>
              </li>
              <li className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  3
                </span>
                <span>
                  Tap <strong>Add</strong>. The app will open from your home screen.
                </span>
              </li>
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">
              Open your browser menu and choose <strong>Install app</strong> or <strong>Add to Home Screen</strong>.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
