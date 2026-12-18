import { Mail, MessageCircle, Smartphone } from "lucide-react";
import type { TemplateChannel } from "../communication.helpers";

export const CHANNEL_ICONS: Record<
  TemplateChannel,
  React.ComponentType<{ className?: string }>
> = {
  whatsapp: MessageCircle,
  sms: Smartphone,
  email: Mail,
};
