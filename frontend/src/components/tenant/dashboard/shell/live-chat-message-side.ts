import type {
  LiveChatConversationType,
  LiveChatSenderType,
} from "@/services/live-chat.service";

/**
 * Which side of the staff chat a message sits on, WhatsApp-style.
 *
 * The viewer's own messages are always on the right. In a chat with a patient
 * the clinic is one party, so a colleague's reply to that patient sits on the
 * right as well (named over the bubble) and only the patient is on the left -
 * the mirror of the patient portal, where the patient is right and the whole
 * clinic left. In a team or support chat everyone on the clinic's side is a
 * separate person, so a colleague's message stays on the left.
 */
export function liveChatMessageSide(input: {
  isOwn: boolean;
  senderType: LiveChatSenderType | undefined;
  conversationType: LiveChatConversationType | undefined;
  mode: "tenant" | "admin";
}): "right" | "left" {
  if (input.isOwn) return "right";
  const isPatientChat =
    input.conversationType === "patient_clinic" ||
    input.conversationType === "patient_staff";
  return isPatientChat && input.senderType === input.mode ? "right" : "left";
}
