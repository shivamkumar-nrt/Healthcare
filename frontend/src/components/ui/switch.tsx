"use client";

import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";

import { cn } from "./utils";

type SwitchProps = React.ComponentProps<typeof SwitchPrimitive.Root> & {
  showStateLabel?: boolean;
};

function Switch({
  className,
  showStateLabel = true,
  ...props
}: SwitchProps) {
  const switchRoot = (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer data-[state=checked]:bg-primary data-[state=unchecked]:bg-switch-background dark:data-[state=unchecked]:bg-zinc-700 focus-visible:border-gold-500 focus-visible:ring-gold-500/30 inline-flex h-[1.15rem] w-8 shrink-0 items-center rounded-full border border-transparent transition-all outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "bg-card dark:data-[state=unchecked]:bg-card-foreground dark:data-[state=checked]:bg-primary-foreground pointer-events-none block size-4 rounded-full ring-0 transition-transform data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-0",
        )}
      />
    </SwitchPrimitive.Root>
  );

  if (!showStateLabel) {
    return switchRoot;
  }

  return (
    <div className="bg-input-background dark:bg-zinc-900 border-input rounded-md border px-3 py-1 h-9 flex items-center justify-between gap-4">
      <div className="text-xs text-muted-foreground">
        {props.checked ? "Enabled" : "Disabled"}
      </div>
      {switchRoot}
    </div>
  );
}

export { Switch };
