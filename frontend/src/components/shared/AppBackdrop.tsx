/**
 * Page backdrop of the reference UI: flat surface, a faint 64px line grid that
 * fades out towards the bottom, and a soft glow of the brand colour at the top.
 * Pure CSS, fixed behind the app.
 */
export function AppBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgb(227 227 227 / 0.55) 1px, transparent 1px), linear-gradient(to bottom, rgb(227 227 227 / 0.55) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage:
            "radial-gradient(ellipse 80% 60% at 50% 0%, #000 40%, transparent 100%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 80% 60% at 50% 0%, #000 40%, transparent 100%)",
        }}
      />
      <div
        className="absolute -top-48 left-1/2 h-[500px] w-[900px] -translate-x-1/2 rounded-full blur-3xl"
        style={{
          background:
            "radial-gradient(closest-side, color-mix(in srgb, var(--brand-primary) 7%, transparent), transparent)",
        }}
      />
    </div>
  );
}
