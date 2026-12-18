"use client";

import type { ConsultationSummaryView } from "@/services/appointments.service";
import { BoldSheet } from "./BoldSheet";
import { ClassicSheet } from "./ClassicSheet";
import { MinimalSheet } from "./MinimalSheet";
import { RxPadSheet } from "./RxPadSheet";

/**
 * The consultation summary on screen, in the design the view was built for.
 * Each sheet has a matching PDF renderer on the server, drawn from the same
 * view, so the preview and the printed copy say the same thing.
 */
export function ConsultationSummaryPreview({
  view,
}: {
  view: ConsultationSummaryView;
}) {
  switch (view.template) {
    case "minimal":
      return <MinimalSheet view={view} />;
    case "rx-pad":
      return <RxPadSheet view={view} />;
    case "bold":
      return <BoldSheet view={view} />;
    default:
      return <ClassicSheet view={view} />;
  }
}
