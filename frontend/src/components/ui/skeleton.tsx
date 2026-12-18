import { cn } from "./utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("bg-stone-200 dark:bg-stone-800 animate-pulse rounded-sm", className)}
      {...props}
    />
  );
}

export { Skeleton };
