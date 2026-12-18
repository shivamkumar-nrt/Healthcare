/**
 * Render-style page backdrop: flat surface, a faint 64px line grid that fades out
 * towards the bottom, and a soft accent glow at the top. Pure CSS, fixed behind the app.
 * Colours come from the theme tokens, so it follows light/dark and the clinic's brand.
 */
export default function AppBackdrop() {
  return (
    <div aria-hidden className="rd-backdrop fixed inset-0 -z-10 pointer-events-none overflow-hidden">
      <div className="rd-backdrop-grid absolute inset-0" />
      <div className="rd-backdrop-glow absolute -top-48 left-1/2 -translate-x-1/2 w-[900px] h-[500px] rounded-full blur-3xl" />
    </div>
  );
}
