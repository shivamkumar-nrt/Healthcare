/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
import {
  Mail,
  Phone,
  Calendar,
  Droplets,
  MapPin,
  AlertTriangle,
  Pill,
  Shield,
  Clock,
  Heart,
  FileText,
  User as UserIcon,
  Activity,
  X,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import { displayOptionalText } from "@/lib/display-value";
import {
  EMPTY_FIELD,
  formatEmergencyContact,
  formatPatientAddress,
  formatPatientDateOfBirth,
} from "./quick-view-patient.helpers";
import { formatPatientAge } from "@/components/tenant/features/patients/patient-age";
import { formatPhoneForDisplay } from "@/lib/phone-format";
import type { PatientDetail } from "@/services/patients.service";

type Patient = PatientDetail;

interface QuickViewPatientProps {
  patient: Patient | null;
  open: boolean;
  onClose: () => void;
  onViewFull?: (id: string) => void;
  onEdit?: (id: string) => void;
  onDelete?: (patient: Patient) => void;
}

export function QuickViewPatient({ patient, open, onClose, onViewFull, onEdit, onDelete }: QuickViewPatientProps) {
  const phoneCurrency = useTenantPhoneCurrency();
  if (!patient) return null;

  const initials = patient.name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);
  // Every optional field is built from what the record actually has, and reads
  // "—" when it has nothing — not ", , -" or "()" left behind by empty parts.
  const formattedPhone =
    formatPhoneForDisplay(patient.phone, phoneCurrency) || EMPTY_FIELD;
  const formattedEmergencyPhone =
    formatPhoneForDisplay(patient.emergencyPhone, phoneCurrency) || EMPTY_FIELD;
  const addressText = formatPatientAddress(patient);

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen [&>button:last-child]:hidden">
        {/* Fixed Header */}
        <SheetHeader variant="brand" className="pr-5">
          <div className="flex items-center gap-3">
            <Avatar className="w-10 h-10 shrink-0">
              {patient.avatarUrl ? (
                <AvatarImage
                  src={patient.avatarUrl}
                  alt={patient.name}
                  className="object-cover"
                />
              ) : null}
              <AvatarFallback
                className={`text-sm ${SHEET_BRAND_HEADER_TILE_CLASS}`}
                style={{ fontWeight: 600 }}
              >
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <SheetTitle className="truncate">
                  {patient.name}
                </SheetTitle>
                <Badge
                  variant={patient.status === "Active" ? "default" : "secondary"}
                  className={`shrink-0 text-[0.625rem] px-1.5 py-0 ${SHEET_BRAND_HEADER_CHIP_CLASS} ${
                    patient.status === "Active" ? "text-green-800" : "text-gray-800"
                  }`}
                >
                  {patient.status}
                </Badge>
              </div>
              <p className="text-xs text-white/80 truncate">
                Patient #{displayOptionalText(patient.patientNumber)} - {displayOptionalText(patient.gender)}, {formatPatientAge(patient.age, "—", { dateOfBirth: patient.dateOfBirth })} - {displayOptionalText(patient.bloodGroup)}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              className={`h-8 w-8 shrink-0 ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
              onClick={onClose}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
          <SheetDescription className="sr-only">Patient quick view</SheetDescription>
        </SheetHeader>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto">
          {/* Stats Cards */}
          <div className="px-6 pt-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-center">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <Activity className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400" />
                  <span className="text-[0.625rem] text-gray-600 dark:text-zinc-400">Visits</span>
                </div>
                <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {patient.totalVisits}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-center">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <Calendar className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400" />
                  <span className="text-[0.625rem] text-gray-600 dark:text-zinc-400">Last Visit</span>
                </div>
                <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {patient.lastVisit ? new Date(patient.lastVisit).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "\u2014"}
                </p>
              </div>
              <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-center">
                <div className="flex items-center justify-center gap-1.5 mb-1">
                  <Calendar className="w-3.5 h-3.5 text-gray-600 dark:text-zinc-400" />
                  <span className="text-[0.625rem] text-gray-600 dark:text-zinc-400">Next Appt.</span>
                </div>
                <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {patient.nextAppointment ? new Date(patient.nextAppointment).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "\u2014"}
                </p>
              </div>
            </div>
          </div>

          {/* Border: Stats -> Info */}
          <div className="border-b border-gray-200 dark:border-zinc-800 mt-4" />

          {/* Information Rows */}
          <div className="px-6 py-4 space-y-4">
            {/* Email */}
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Mail className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Email Address</p>
                <p className="text-sm font-medium text-black dark:text-white break-all">{displayOptionalText(patient.email, EMPTY_FIELD)}</p>
              </div>
            </div>

            {/* Phone */}
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Phone className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Phone Number</p>
                <p className="text-sm font-medium text-black dark:text-white">{formattedPhone}</p>
              </div>
            </div>

            {/* Address */}
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <MapPin className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Address</p>
                <p className="text-sm font-medium text-black dark:text-white">
                  {addressText}
                </p>
              </div>
            </div>

            {/* Date of Birth */}
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Date of Birth</p>
                <p className="text-sm font-medium text-black dark:text-white">
                  {formatPatientDateOfBirth(patient.dateOfBirth)}
                </p>
              </div>
            </div>

            {/* Blood Group */}
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Droplets className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Blood Group</p>
                <p className="text-sm font-medium text-black dark:text-white">{displayOptionalText(patient.bloodGroup, EMPTY_FIELD)}</p>
              </div>
            </div>
          </div>

          {/* Allergies, Medical History, Medications */}
          {patient.allergies.length > 0 && (
            <>
              <div className="border-t border-gray-200 dark:border-zinc-800" />
              <div className="px-6 py-4 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-900/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <AlertTriangle className="w-4 h-4 text-red-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Allergies</p>
                    <div className="flex flex-wrap gap-1">
                      {patient.allergies.map((a) => (
                        <Badge key={a} variant="outline" className="text-[0.625rem] px-1.5 py-0 bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800">
                          {a}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Medical History */}
                {patient.medicalHistory.length > 0 && (
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Heart className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Medical History</p>
                      <div className="flex flex-wrap gap-1">
                        {patient.medicalHistory.map((h) => (
                          <Badge key={h} variant="outline" className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400">
                            {h}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Current Medications */}
                {patient.currentMedications.length > 0 && (
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                      <Pill className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1.5">Current Medications</p>
                      <div className="flex flex-wrap gap-1">
                        {patient.currentMedications.map((m) => (
                          <Badge key={m} variant="outline" className="text-[0.625rem] px-1.5 py-0 bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800">
                            {m}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Insurance */}
          {patient.insuranceProvider && (
            <>
              <div className="border-t border-gray-200 dark:border-zinc-800" />
              <div className="px-6 py-4 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Shield className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Insurance Provider</p>
                    <p className="text-sm font-medium text-black dark:text-white">{patient.insuranceProvider}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <FileText className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Policy Number</p>
                    <p className="text-sm font-medium text-black dark:text-white">{displayOptionalText(patient.policyNumber, EMPTY_FIELD)}</p>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Emergency Contact */}
          <div className="border-t border-gray-200 dark:border-zinc-800" />
          <div className="px-6 py-4 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <UserIcon className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Emergency Contact</p>
                <p className="text-sm font-medium text-black dark:text-white">
                  {formatEmergencyContact(patient.emergencyContact, patient.relationship)}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Phone className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Emergency Phone</p>
                <p className="text-sm font-medium text-black dark:text-white">{formattedEmergencyPhone}</p>
              </div>
            </div>
          </div>

          {/* Notes */}
          {patient.notes && (
            <>
              <div className="border-t border-gray-200 dark:border-zinc-800" />
              <div className="px-6 py-4">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <FileText className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Notes</p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">{patient.notes}</p>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Registered Date */}
          <div className="border-t border-gray-200 dark:border-zinc-800" />


          <div className="px-6 py-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                <Clock className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Registered</p>
                <p className="text-sm font-medium text-black dark:text-white">
                  {new Date(patient.registeredDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Footer */}
        <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <Button
            variant="outline"
            className="w-full border-gray-200 dark:border-zinc-700"
            onClick={() => onViewFull?.(patient.id)}
          >
            View Full Details
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
