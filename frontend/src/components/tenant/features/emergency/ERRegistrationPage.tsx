"use client";

 
// @ts-nocheck
import { useState } from "react";
import { Save, X, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { toast } from "sonner";
import { triageLevelConfig, type TriageLevel } from "@/components/tenant/features/emergency/data/emergency";

export function ERRegistrationPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();

  const [selectedTriage, setSelectedTriage] = useState<string>("");

  const handleSubmit = () => {
    toast.success("ER patient registered successfully");
    navigateTo("/emergency/triage");
  };

  return (
    <>
      <PageHeader
        title="ER Registration"
        breadcrumbs={[
          { label: "Emergency", onClick: () => navigateTo("/emergency/dashboard") },
          { label: "New Registration" },
        ]}
        actions={[
          { label: "Cancel", icon: X, onClick: () => navigateTo("/emergency/dashboard"), variant: "outline" },
          { label: "Register & Triage", icon: Save, onClick: handleSubmit, variant: "primary" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* Patient Info */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Patient Information</h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Basic demographics</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Patient Name <span className="text-red-500">*</span></Label>
                <Input placeholder="Full name" />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Age <span className="text-red-500">*</span></Label>
                <Input type="number" placeholder="e.g. 45" />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Gender <span className="text-red-500">*</span></Label>
                <Select>
                  <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Male">Male</SelectItem>
                    <SelectItem value="Female">Female</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Phone</Label>
                <Input placeholder="+91 XXXXX XXXXX" />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Brought By</Label>
                <Input placeholder="Relative / Self / Police" />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Mode of Arrival <span className="text-red-500">*</span></Label>
                <Select>
                  <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Walk-in">Walk-in</SelectItem>
                    <SelectItem value="Ambulance">Ambulance</SelectItem>
                    <SelectItem value="Police">Police</SelectItem>
                    <SelectItem value="Referred">Referred</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Chief Complaint & Triage */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Clinical Assessment</h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Complaint and triage level</p>
            </div>
            <div className="space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Chief Complaint <span className="text-red-500">*</span></Label>
                <Textarea placeholder="Describe presenting symptoms..." rows={3} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Triage Level <span className="text-red-500">*</span></Label>
                <div className="grid grid-cols-5 gap-2">
                  {(["Red", "Orange", "Yellow", "Green", "Blue"] as TriageLevel[]).map((level) => {
                    const config = triageLevelConfig[level];
                    const isSelected = selectedTriage === level;
                    return (
                      <button
                        key={level}
                        onClick={() => setSelectedTriage(level)}
                        className={`p-3 rounded-lg border-2 text-center transition-all ${
                          isSelected ? `${config.borderClass} ring-2` : "border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700"
                        } ${config.bgClass}`}
                      >
                        <div className="w-4 h-4 rounded-full mx-auto mb-1.5" style={{ backgroundColor: config.color }} />
                        <p className={`text-xs ${config.textClass}`} style={{ fontWeight: 600 }}>{config.label}</p>
                        <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 mt-0.5">{config.responseTime}</p>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                <input type="checkbox" className="rounded border-gray-300 dark:border-zinc-700" />
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-500" />
                  <span className="text-sm text-gray-900 dark:text-white">MLC (Medico-Legal Case)</span>
                </div>
              </div>
            </div>
          </div>
          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Vitals */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Vitals</h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Initial vital signs</p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {[
                { label: "Blood Pressure", placeholder: "e.g. 120/80" },
                { label: "Pulse Rate", placeholder: "bpm" },
                { label: "Temperature (\u00B0F)", placeholder: "e.g. 98.6" },
                { label: "SpO2 (%)", placeholder: "e.g. 98" },
                { label: "Respiratory Rate", placeholder: "/min" },
                { label: "GCS Score", placeholder: "3-15" },
              ].map((field) => (
                <div key={field.label}>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">{field.label}</Label>
                  <Input placeholder={field.placeholder} />
                </div>
              ))}
            </div>
          </div>
          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Assignment */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Assignment</h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Assign doctor and nurse</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Assigned Doctor</Label>
                <Select>
                  <SelectTrigger><SelectValue placeholder="Select doctor" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="d1">Dr. Ananya Reddy</SelectItem>
                    <SelectItem value="d2">Dr. Vikram Patel</SelectItem>
                    <SelectItem value="d3">Dr. Suresh Menon</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Assigned Nurse</Label>
                <Select>
                  <SelectTrigger><SelectValue placeholder="Select nurse" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="n1">Nurse Anita Sharma</SelectItem>
                    <SelectItem value="n2">Nurse Priya Das</SelectItem>
                    <SelectItem value="n3">Nurse Kavita Jain</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}






