import logo from "@/assets/logo.jpg";

interface Props {
  className?: string;
  showWordmark?: boolean;
}

export function Logo({ className = "h-10 w-10", showWordmark = false }: Props) {
  return (
    <div className="flex items-center gap-2">
      <img
        src={logo}
        alt="AKOTOLANTE church logo"
        className={`${className} rounded-full object-cover ring-1 ring-border bg-white`}
      />
      {showWordmark && (
        <div className="flex flex-col leading-tight">
          <span className="font-display text-lg tracking-wide">CBC</span>
          <span className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            AKOTOLANTE&nbsp;
          </span>
        </div>
      )}
    </div>
  );
}
