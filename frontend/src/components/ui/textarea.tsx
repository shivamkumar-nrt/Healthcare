import * as React from "react";

import { cn } from "./utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "resize-none border-stone-300 dark:border-stone-700 placeholder:text-muted-foreground focus-visible:border-gold-500 focus-visible:ring-2 focus-visible:ring-gold-500/20 aria-invalid:border-destructive dark:bg-zinc-900 flex field-sizing-content min-h-16 w-full rounded-sm border bg-input-background px-3 py-2 text-base transition-[color,border-color,box-shadow] outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
