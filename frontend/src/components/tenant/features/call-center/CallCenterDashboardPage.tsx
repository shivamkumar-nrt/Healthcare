"use client";

 
// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  FileText,
  ArrowUpRight,
  ArrowDownLeft,
  Users,
  Headphones,
  CheckCircle2,
  XCircle,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  callCenterService,
  type CallCenterCall,
  type CallCenterStats,
} from "@/services/call-center.service";

const statusIcons: Record<string, { icon: typeof CheckCircle2; color: string }> = {
  completed: { icon: CheckCircle2, color: "#22c55e" },
  missed: { icon: XCircle, color: "#ef4444" },
  failed: { icon: AlertCircle, color: "#f59e0b" },
  queued: { icon: Headphones, color: "#8b5cf6" },
  ringing: { icon: PhoneMissed, color: "#f59e0b" },
};

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return minutes > 0 ? `${minutes}m ${remainingSeconds}s` : `${remainingSeconds}s`;
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function StatCard({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <Card className="p-4 border-gray-200 dark:border-zinc-800">
      <p className="text-xs text-gray-500 dark:text-zinc-500">{label}</p>
      <p className="text-lg text-gray-900 dark:text-white mt-0.5" style={{ color }}>
        {value}
      </p>
    </Card>
  );
}

export function CallCenterDashboardPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canCreateCall = can("call_center", "create");

  const [isDialerOpen, setIsDialerOpen] = useState(false);
  const [dialNumber, setDialNumber] = useState("");
  const [stats, setStats] = useState<CallCenterStats>({
    totalCalls: 0,
    completedCalls: 0,
    missedCalls: 0,
    averageDurationSeconds: 0,
  });
  const [recentCalls, setRecentCalls] = useState<CallCenterCall[]>([]);

  useEffect(() => {
    callCenterService
      .getDashboard()
      .then(setStats)
      .catch((error) => toast.error(error.message || "Unable to load call dashboard"));
    callCenterService
      .getCalls()
      .then((response) => setRecentCalls(response.data.slice(0, 8)))
      .catch((error) => toast.error(error.message || "Unable to load recent calls"));
  }, []);

  const handleMakeCall = async () => {
    if (!dialNumber.trim()) return;
    try {
      const call = await callCenterService.createCall({
        direction: "outbound",
        contactName: dialNumber.trim(),
        contactPhone: dialNumber.trim(),
        status: "queued",
        notes: "Manual outbound call requested from Call Center dashboard.",
      });
      toast.success(`Call ${call.callNumber} queued`);
      setRecentCalls((prev) => [call, ...prev].slice(0, 8));
      setIsDialerOpen(false);
      setDialNumber("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to queue call");
    }
  };

  const agents = useMemo(() => {
    const byAgent = new Map<string, { calls: number; duration: number }>();
    recentCalls.forEach((call) => {
      const name = call.agentName || "Unassigned";
      const current = byAgent.get(name) ?? { calls: 0, duration: 0 };
      byAgent.set(name, {
        calls: current.calls + 1,
        duration: current.duration + call.durationSeconds,
      });
    });
    return Array.from(byAgent.entries()).map(([name, value]) => ({
      name,
      role: "Team",
      calls: value.calls,
      duration: formatDuration(value.duration),
      initials: name
        .split(" ")
        .map((part) => part[0])
        .join("")
        .slice(0, 2)
        .toUpperCase(),
    }));
  }, [recentCalls]);

  const outboundCount = recentCalls.filter((call) => call.direction === "outbound").length;
  const inboundCount = recentCalls.filter((call) => call.direction === "inbound").length;

  return (
    <>
      <PageHeader
        title="Call Center"
        breadcrumbs={[{ label: "Call Center" }, { label: "Dashboard" }]}
        actions={[...(canCreateCall ? [{ label: "Make Call", icon: Phone, onClick: () => setIsDialerOpen(true), variant: "primary" as const }] : [])]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 pt-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard label="Total Calls Today" value={String(stats.totalCalls)} />
          <StatCard label="Answered" value={String(stats.completedCalls)} color="#10b981" />
          <StatCard label="Missed" value={String(stats.missedCalls)} color="#ef4444" />
          <StatCard label="Avg Duration" value={formatDuration(stats.averageDurationSeconds)} />
        </div>
      </div>

      <div className="px-4 pb-4 pt-4">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
              <div className="px-4 md:px-6 py-3 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
                <span className="text-sm text-gray-900 dark:text-white">Recent Calls</span>
                <Button variant="ghost" size="sm" className="text-xs text-[var(--brand-primary)]" onClick={() => navigateTo("/call-center/calls")}>
                  View All
                  <ArrowUpRight className="w-3.5 h-3.5 ml-1" />
                </Button>
              </div>
              <div className="divide-y divide-gray-100 dark:divide-zinc-800/50">
                {recentCalls.map((call) => {
                  const StatusIcon = statusIcons[call.status]?.icon || Phone;
                  const statusColor = statusIcons[call.status]?.color || "#6b7280";
                  return (
                    <div
                      key={call.id}
                      className="px-4 md:px-6 py-3 flex items-center gap-3 hover:bg-gray-50 dark:hover:bg-zinc-900/30 cursor-pointer transition-colors"
                      onClick={() => navigateTo(`/call-center/calls/${call.id}`)}
                    >
                      <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: call.direction === "inbound" ? "#dbeafe" : "#dcfce7" }}>
                        {call.direction === "inbound" ? <ArrowDownLeft className="w-3.5 h-3.5 text-blue-600" /> : <ArrowUpRight className="w-3.5 h-3.5 text-green-600" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{call.contactName}</span>
                          {call.transcript.length > 0 && <FileText className="w-3 h-3 text-[var(--brand-primary)] shrink-0" />}
                        </div>
                        <p className="text-xs text-gray-500 dark:text-zinc-500">
                          {call.agentName || "Unassigned"} - {formatDuration(call.durationSeconds)}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs text-gray-500 dark:text-zinc-500">{formatTime(call.startedAt)}</p>
                        <StatusIcon className="w-3.5 h-3.5 ml-auto mt-0.5" style={{ color: statusColor }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
              <div className="px-4 md:px-6 py-3 border-b border-gray-200 dark:border-zinc-800">
                <span className="text-sm text-gray-900 dark:text-white">Call Direction</span>
              </div>
              <div className="px-4 md:px-6 py-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <PhoneOutgoing className="w-4 h-4 text-green-500" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">Outbound</span>
                  </div>
                  <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{outboundCount}</span>
                </div>
                <div className="w-full bg-gray-100 dark:bg-zinc-800 rounded-full h-1.5">
                  <div className="h-1.5 rounded-full" style={{ width: `${recentCalls.length > 0 ? (outboundCount / recentCalls.length) * 100 : 0}%`, backgroundColor: "#22c55e" }} />
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <PhoneIncoming className="w-4 h-4 text-blue-500" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">Inbound</span>
                  </div>
                  <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{inboundCount}</span>
                </div>
                <div className="w-full bg-gray-100 dark:bg-zinc-800 rounded-full h-1.5">
                  <div className="h-1.5 rounded-full" style={{ width: `${recentCalls.length > 0 ? (inboundCount / recentCalls.length) * 100 : 0}%`, backgroundColor: "#3b82f6" }} />
                </div>
              </div>
            </div>

            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
              <div className="px-4 md:px-6 py-3 border-b border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-gray-400" />
                  <span className="text-sm text-gray-900 dark:text-white">Team Activity</span>
                </div>
              </div>
              <div className="divide-y divide-gray-100 dark:divide-zinc-800/50">
                {agents.map((agent) => (
                  <div key={agent.name} className="px-4 md:px-6 py-3 flex items-center gap-3">
                    <Avatar className="w-8 h-8">
                      <AvatarFallback className="text-[0.625rem] text-white" style={{ backgroundColor: "var(--brand-primary)" }}>{agent.initials}</AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <span className="text-sm text-gray-900 dark:text-white truncate block" style={{ fontWeight: 500 }}>{agent.name}</span>
                      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">{agent.role}</p>
                    </div>
                    <div className="text-right">
                      <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{agent.calls}</span>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{agent.duration}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <Dialog open={isDialerOpen} onOpenChange={setIsDialerOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Make a Call</DialogTitle>
            <DialogDescription>Call will be queued in the live call log for your team.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">Phone Number</Label>
              <Input value={dialNumber} onChange={(e) => setDialNumber(e.target.value)} placeholder="+91 XXXXX XXXXX" autoFocus />
            </div>
            <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">Manual outbound calls are tracked in tenant call logs.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialerOpen(false)}>Cancel</Button>
            <Button onClick={() => void handleMakeCall()} style={{ backgroundColor: "var(--brand-primary)" }} className="text-white">
              <Phone className="w-4 h-4 mr-1.5" />
              Call Now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
