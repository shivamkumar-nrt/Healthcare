"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { format } from "date-fns";
import { CalendarClock, ChevronDownIcon, Save, Search, UserPlus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import {
  formatDateInputValue,
  formatTimeLabel,
  getAvailableQuickBookSlots,
  quickBookAppointmentTypeOptions,
  quickBookSchema,
  type QuickBookDoctorSchedule,
  type QuickBookFormValues,
} from "./ScheduleCalendarQuickBookSidebar.helpers";
import { appointmentsService } from "@/services/appointments.service";
import type { AppointmentPatientMeta } from "@/services/appointments.service";
import { displayRef } from "@/lib/display-ref";

export interface QuickBookSubmitPayload {
  patientId?: string;
  patientName: string;
  patientPhone: string;
  patientEmail: string;
  appointmentType: string;
  doctorId: string;
  date: string;
  time: string;
  endTime: string;
  notes: string;
}

interface ScheduleCalendarQuickBookSidebarProps {
  currentDate: Date;
  schedules: QuickBookDoctorSchedule[];
  onSubmit: (payload: QuickBookSubmitPayload) => void;
}

interface QuickBookPatient {
  id: string;
  patientNumber?: string;
  name: string;
  email: string;
  phone: string;
  gender: string;
  age: number | string;
  bloodGroup?: string;
  status: string;
}

type AppointmentPatientMetaWithDemographics = AppointmentPatientMeta & {
  gender?: string | null;
  age?: number | string | null;
};

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((word) => word[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function getDisplayPatientId(patient: Pick<QuickBookPatient, "patientNumber" | "id">): string {
  return displayRef(patient.patientNumber, patient.id) ?? "";
}

function mapPatientMetaToQuickBookPatient(patient: AppointmentPatientMeta): QuickBookPatient {
  const patientWithDemographics = patient as AppointmentPatientMetaWithDemographics;
  return {
    id: patient.id,
    patientNumber: patient.patientNumber,
    name: patient.fullName,
    email: patient.email ?? "",
    phone: patient.phone ?? "",
    gender: patientWithDemographics.gender ?? "—",
    age: patientWithDemographics.age ?? "—",
    status: "Active",
  };
}

function SidebarSection({
  icon: Icon,
  title,
  description,
  children,
  bordered = true,
}: {
  icon: typeof UserPlus;
  title: string;
  description: string;
  children: ReactNode;
  bordered?: boolean;
}) {
  return (
    <section
      className={`px-3 py-3 ${bordered ? "border-b border-gray-200 dark:border-zinc-800" : ""}`}
    >
      <div className="mb-3 flex items-start gap-2.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0">
          <h3 className="text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {title}
          </h3>
          <p className="mt-0.5 text-[0.625rem] leading-4 text-gray-500 dark:text-zinc-400">
            {description}
          </p>
        </div>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function ScheduleCalendarQuickBookSidebar({
  currentDate,
  schedules,
  onSubmit,
}: ScheduleCalendarQuickBookSidebarProps) {
  const form = useForm<QuickBookFormValues>({
    resolver: zodResolver(quickBookSchema),
    defaultValues: {
      patientName: "",
      patientPhone: "",
      patientEmail: "",
      appointmentType: "In-Person Visit",
      doctorId: "",
      date: formatDateInputValue(currentDate),
      time: "",
      notes: "",
    },
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [patients, setPatients] = useState<QuickBookPatient[]>([]);
  const [showResults, setShowResults] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<QuickBookPatient | null>(null);
  const [isNewPatient, setIsNewPatient] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);

  const selectedDoctorId = useWatch({
    control: form.control,
    name: "doctorId",
  });
  const selectedDate = useWatch({
    control: form.control,
    name: "date",
  });

  const searchResults = useMemo(() => {
    if (searchQuery.trim().length < 2) {
      return [];
    }

    return patients.slice(0, 6);
  }, [patients, searchQuery]);

  const availableSlots = useMemo(
    () => getAvailableQuickBookSlots(schedules, selectedDoctorId, selectedDate),
    [schedules, selectedDoctorId, selectedDate],
  );

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setShowResults(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    const query = searchQuery.trim();
    if (query.length < 2) {
      return;
    }

    let cancelled = false;
    const timeout = window.setTimeout(() => {
      appointmentsService
        .getAppointmentPatients(query, 10)
        .then((items) => {
          if (cancelled) return;
          setPatients(items.map(mapPatientMetaToQuickBookPatient));
        })
        .catch(() => {
          if (cancelled) return;
          setPatients([]);
        });
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [searchQuery]);

  useEffect(() => {
    form.setValue("date", formatDateInputValue(currentDate));
  }, [currentDate, form]);

  useEffect(() => {
    const currentTime = form.getValues("time");
    const slotStillAvailable = availableSlots.some((slot) => slot.time === currentTime);
    if (!slotStillAvailable) {
      form.setValue("time", "");
    }
  }, [availableSlots, form]);

  const handleSelectPatient = (patient: QuickBookPatient) => {
    setSelectedPatient(patient);
    setIsNewPatient(false);
    setSearchQuery("");
    setShowResults(false);
    form.setValue("patientName", patient.name, { shouldValidate: true });
    form.setValue("patientPhone", patient.phone, { shouldValidate: true });
    form.setValue("patientEmail", patient.email, { shouldValidate: true });
    form.clearErrors(["patientName", "patientPhone", "patientEmail"]);
  };

  const handleNewPatient = () => {
    setSelectedPatient(null);
    setIsNewPatient(true);
    setSearchQuery("");
    setShowResults(false);
    form.setValue("patientName", "", { shouldValidate: false });
    form.setValue("patientPhone", "", { shouldValidate: false });
    form.setValue("patientEmail", "", { shouldValidate: false });
    form.clearErrors(["patientName", "patientPhone", "patientEmail"]);
  };

  const handleClearPatient = () => {
    setSelectedPatient(null);
    setIsNewPatient(false);
    setSearchQuery("");
    setShowResults(false);
    form.setValue("patientName", "", { shouldValidate: false });
    form.setValue("patientPhone", "", { shouldValidate: false });
    form.setValue("patientEmail", "", { shouldValidate: false });
    form.clearErrors(["patientName", "patientPhone", "patientEmail"]);
  };

  const handleSubmit = (values: QuickBookFormValues) => {
    const selectedSlot = availableSlots.find((slot) => slot.time === values.time);
    if (!selectedSlot) {
      form.setError("time", {
        type: "manual",
        message: "Select an available slot",
      });
      return;
    }

    onSubmit({
      patientId: selectedPatient?.id,
      patientName: values.patientName.trim(),
      patientPhone: values.patientPhone.trim(),
      patientEmail: values.patientEmail.trim(),
      appointmentType: values.appointmentType,
      doctorId: values.doctorId,
      date: values.date,
      time: values.time,
      endTime: selectedSlot.endTime,
      notes: values.notes.trim(),
    });

    form.reset({
      patientName: selectedPatient?.name ?? "",
      patientPhone: selectedPatient?.phone ?? "",
      patientEmail: selectedPatient?.email ?? "",
      appointmentType: values.appointmentType,
      doctorId: values.doctorId,
      date: values.date,
      time: "",
      notes: "",
    });
  };

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(handleSubmit)}
        className="flex h-full min-h-0 flex-col"
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          <SidebarSection
            icon={UserPlus}
            title="Patient Details"
            description="Search an existing patient or add a new one on the spot."
          >
            {selectedPatient && !isNewPatient ? (
              <div className="flex items-center gap-2 rounded-md border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/5 p-2.5">
                <Avatar className="h-8 w-8">
                  <AvatarFallback
                    className="text-[0.625rem] text-white"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                  >
                    {getInitials(selectedPatient.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                      {selectedPatient.name}
                    </p>
                    <Badge className="bg-[var(--brand-primary)]/10 px-1.5 py-0 text-[0.5625rem] text-[var(--brand-primary)]">
                      {getDisplayPatientId(selectedPatient)}
                    </Badge>
                  </div>
                  <p className="truncate text-[0.625rem] text-gray-500 dark:text-zinc-400">
                    {selectedPatient.phone} · {selectedPatient.gender}, {selectedPatient.age} yrs
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0 text-gray-400 hover:text-red-500"
                  onClick={handleClearPatient}
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
            ) : isNewPatient ? (
              <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-500/10">
                  <UserPlus className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    New Patient
                  </p>
                  <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                    Enter quick details below to continue booking.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0 text-gray-400 hover:text-red-500"
                  onClick={handleClearPatient}
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
            ) : (
              <div ref={searchRef} className="relative">
                <Search className="absolute left-2.5 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
                <Input
                  className="h-8 pl-8 text-xs"
                  placeholder="Search by name, phone or patient ID"
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.target.value);
                    setShowResults(true);
                  }}
                  onFocus={() => setShowResults(true)}
                />

                {showResults && searchQuery.trim().length >= 2 && (
                  <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-[280px] overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-900">
                    {searchResults.length > 0 ? (
                      <>
                        <div className="border-b border-gray-100 px-3 py-2 dark:border-zinc-800">
                          <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                            {searchResults.length} patient{searchResults.length > 1 ? "s" : ""} found
                          </p>
                        </div>
                        {searchResults.map((patient) => (
                          <button
                            key={patient.id}
                            type="button"
                            onClick={() => handleSelectPatient(patient)}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-gray-50 dark:hover:bg-zinc-800/50 cursor-pointer"
                          >
                            <Avatar className="h-7 w-7 shrink-0">
                              <AvatarFallback
                                className="text-[0.5625rem] text-white"
                                style={{ backgroundColor: "var(--brand-primary)" }}
                              >
                                {getInitials(patient.name)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[0.6875rem] text-gray-900 dark:text-white">
                                  {patient.name}
                                </span>
                                <span className="shrink-0 text-[0.5625rem] text-gray-400 dark:text-zinc-500">
                                  {getDisplayPatientId(patient)}
                                </span>
                              </div>
                              <p className="truncate text-[0.625rem] text-gray-500 dark:text-zinc-400">
                                {patient.phone} · {patient.gender}, {patient.age} yrs
                              </p>
                            </div>
                          </button>
                        ))}
                      </>
                    ) : (
                      <div className="px-3 py-4 text-center text-[0.625rem] text-gray-400 dark:text-zinc-500">
                        No patients found for &quot;{searchQuery}&quot;
                      </div>
                    )}

                    <div className="border-t border-gray-100 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={handleNewPatient}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-emerald-50 dark:hover:bg-emerald-900/10 cursor-pointer"
                      >
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/10">
                          <UserPlus className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        </div>
                        <div>
                          <span className="text-[0.6875rem] text-emerald-700 dark:text-emerald-400">
                            Add New Patient
                          </span>
                          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                            Register quickly and continue booking
                          </p>
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!selectedPatient && !isNewPatient && searchQuery.trim().length < 2 && (
              <button
                type="button"
                onClick={handleNewPatient}
                className="flex items-center gap-1.5 text-[0.625rem] text-[var(--brand-primary)] transition-colors hover:text-[#1d7a9c] cursor-pointer"
              >
                <UserPlus className="h-3 w-3" />
                Add new patient
              </button>
            )}

            {(selectedPatient || isNewPatient) && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <FormField
                    control={form.control}
                    name="patientName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                          Patient Name <span className="text-red-500">*</span>
                        </FormLabel>
                        <FormControl>
                          <Input
                            className="h-8 text-xs"
                            placeholder="Enter patient name"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage className="text-[0.625rem]" />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="patientPhone"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                          Phone Number <span className="text-red-500">*</span>
                        </FormLabel>
                        <FormControl>
                          <Input
                            className="h-8 text-xs"
                            placeholder="+91 98765 43210"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage className="text-[0.625rem]" />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="patientEmail"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                        Email
                      </FormLabel>
                      <FormControl>
                        <Input
                          className="h-8 text-xs"
                          placeholder="patient@example.com"
                          type="email"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage className="text-[0.625rem]" />
                    </FormItem>
                  )}
                />
              </>
            )}
          </SidebarSection>

          <SidebarSection
            icon={CalendarClock}
            title="Appointment Setup"
            description="Use the same quick booking essentials directly from the calendar."
            bordered={false}
          >
            <FormField
              control={form.control}
              name="appointmentType"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                    Appointment Type <span className="text-red-500">*</span>
                  </FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Select appointment type" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {quickBookAppointmentTypeOptions.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage className="text-[0.625rem]" />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="doctorId"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                    Doctor <span className="text-red-500">*</span>
                  </FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Search doctor" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent searchable searchPlaceholder="Search doctor...">
                      {schedules.map((schedule) => (
                        <SelectItem
                          key={schedule.doctorId}
                          value={schedule.doctorId}
                          searchText={`${schedule.doctorName} ${schedule.department} ${schedule.specialization}`}
                        >
                          {schedule.doctorName} - {schedule.department}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage className="text-[0.625rem]" />
                </FormItem>
              )}
            />

            <div className="space-y-3">
              <FormField
                control={form.control}
                name="date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                      Date <span className="text-red-500">*</span>
                    </FormLabel>
                    <Popover>
                      <PopoverTrigger asChild>
                        <FormControl>
                          <Button
                            type="button"
                            variant="outline"
                            data-empty={!field.value}
                            className="border-input bg-input-background hover:bg-input-background text-foreground dark:bg-zinc-900 h-8 w-full justify-between px-3 text-left text-xs font-normal shadow-none data-[empty=true]:text-muted-foreground"
                          >
                            <span className={field.value ? "font-semibold" : "font-normal"}>
                              {field.value
                                ? format(new Date(`${field.value}T00:00:00`), "dd-MM-yyyy")
                                : "Select date"}
                            </span>
                            <ChevronDownIcon className="size-4 text-muted-foreground opacity-50" />
                          </Button>
                        </FormControl>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          selected={field.value ? new Date(`${field.value}T00:00:00`) : undefined}
                          onSelect={(date) => {
                            if (!date) {
                              return;
                            }

                            field.onChange(formatDateInputValue(date));
                          }}
                          defaultMonth={field.value ? new Date(`${field.value}T00:00:00`) : currentDate}
                          disabled={(date) => date < new Date(new Date().setHours(0, 0, 0, 0))}
                        />
                      </PopoverContent>
                    </Popover>
                    <FormMessage className="text-[0.625rem]" />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="time"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                      Slot <span className="text-red-500">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue
                            placeholder={
                              selectedDoctorId
                                ? availableSlots.length > 0
                                  ? "Choose slot"
                                  : "No slots"
                                : "Select doctor first"
                            }
                          />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {availableSlots.map((slot) => (
                          <SelectItem key={`${slot.time}-${slot.type}`} value={slot.time}>
                            {slot.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage className="text-[0.625rem]" />
                  </FormItem>
                )}
              />
            </div>

            {selectedDoctorId && availableSlots.length > 0 && (
              <div className="rounded-md bg-[var(--brand-primary)]/6 px-3 py-2 text-[0.625rem] text-[#1d7a9c] dark:text-[#6ec3de]">
                {availableSlots.length} slots available on{" "}
                <span style={{ fontWeight: 600 }}>
                  {new Date(`${selectedDate}T00:00:00`).toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short",
                  })}
                </span>
                . Next slot:{" "}
                <span style={{ fontWeight: 600 }}>
                  {formatTimeLabel(availableSlots[0]?.time ?? "")}
                </span>
              </div>
            )}

            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[0.625rem] text-gray-700 dark:text-zinc-300">
                    Notes
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      className="min-h-14 text-xs"
                      placeholder="Reason for visit or quick note"
                      rows={3}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage className="text-[0.625rem]" />
                </FormItem>
              )}
            />
          </SidebarSection>
        </div>

        <div className="sticky bottom-0 shrink-0 border-t border-gray-200 bg-white px-3 py-3 dark:border-zinc-800 dark:bg-black">
          <Button
            type="submit"
            className="h-9 w-full gap-1.5 bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary)]/90"
            disabled={form.formState.isSubmitting}
          >
            <Save className="h-3.5 w-3.5" />
            {form.formState.isSubmitting ? "Booking..." : "Book Appointment"}
          </Button>
        </div>
      </form>
    </Form>
  );
}
