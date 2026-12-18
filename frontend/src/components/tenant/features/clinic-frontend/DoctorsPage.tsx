"use client";

// @ts-nocheck
import { useRouter } from "next/navigation";
import { Search, Award, Clock, MapPin, Calendar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { useClinicPublic } from "@/components/tenant/features/clinic-frontend/clinic-public-context";
import { formatCurrencyAmount } from "@/lib/currency-format";
import { useMemo, useState } from "react";
import {
  ensureDoctorDisplayName,
  type PublicDoctorListItem,
} from "@/services/clinic-public.service";

export function DoctorsPage({
  doctors,
  selectedDepartment,
}: {
  doctors: PublicDoctorListItem[];
  selectedDepartment?: string;
}) {
  const router = useRouter();
  const clinicSettings = useClinicPublic();
  const [search, setSearch] = useState("");
  const formatClinicAmount = (amount: number) =>
    formatCurrencyAmount(amount, clinicSettings.currency);
  const departments = useMemo(
    () =>
      [...new Set(doctors.map((doctor) => doctor.department).filter(Boolean))] as string[],
    [doctors],
  );
  const selectedDept =
    selectedDepartment && departments.includes(selectedDepartment)
      ? selectedDepartment
      : "All";

  const handleDepartmentChange = (department: string) => {
    router.push(
      department === "All"
        ? "/doctors"
        : `/doctors?dept=${encodeURIComponent(department)}`,
    );
  };

  const filtered = doctors.filter((d) => {
    const matchSearch =
      ensureDoctorDisplayName(d.name).toLowerCase().includes(search.toLowerCase()) ||
      (d.specialization || "").toLowerCase().includes(search.toLowerCase());
    const matchDept = selectedDept === "All" || d.department === selectedDept;
    return matchSearch && matchDept;
  });

  return (
    <div>
      {/* Page Header */}
      <div className="bg-gradient-to-r from-[var(--brand-primary)]/10 to-[var(--brand-primary)]/5 dark:from-[var(--brand-primary)]/5 dark:to-transparent border-b border-gray-200 dark:border-zinc-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 md:py-14">
          <h1 className="text-3xl md:text-4xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 700 }}>
            Our Doctors
          </h1>
          <p className="text-gray-600 dark:text-zinc-400 max-w-2xl">
            Find and book appointments with our team of experienced specialists across multiple departments.
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <div className="flex flex-col md:flex-row gap-3 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search by name or specialization..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button
              variant={selectedDept === "All" ? "default" : "outline"}
              size="sm"
              onClick={() => handleDepartmentChange("All")}
              className={selectedDept === "All" ? "bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white" : ""}
            >
              All
            </Button>
            {departments.map((dept) => (
              <Button
                key={dept}
                variant={selectedDept === dept ? "default" : "outline"}
                size="sm"
                onClick={() => handleDepartmentChange(dept)}
                className={selectedDept === dept ? "bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white" : ""}
              >
                {dept}
              </Button>
            ))}
          </div>
        </div>

        {/* Results */}
        <div className="text-sm text-gray-500 dark:text-zinc-400 mb-4">
          Showing {filtered.length} doctor{filtered.length !== 1 ? "s" : ""}
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((doc) => (
            <div
              key={doc.id}
              className="bg-white dark:bg-gray-950 rounded-xl border border-gray-200 dark:border-zinc-800 overflow-hidden hover:shadow-lg hover:border-[var(--brand-primary)]/30 transition-all"
            >
              {/* Top: Avatar + Info */}
              <div className="px-5 pt-5 pb-4">
                <div className="flex items-start gap-4">
                  <Avatar className="w-14 h-14 shrink-0 ring-2 ring-[var(--brand-primary)]/20">
                    <AvatarFallback
                      className="text-white text-base"
                      style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
                    >
                      {doc.avatar}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 600 }}>
                      {ensureDoctorDisplayName(doc.name)}
                    </h3>
                    <p className="text-xs text-[var(--brand-primary)] mt-0.5 truncate" style={{ fontWeight: 500 }}>
                      {doc.specialization || doc.department || "General Medicine"}
                    </p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-0.5 truncate">
                      {doc.qualification || "Consultant"}
                    </p>
                    <Badge
                      variant="secondary"
                      className="mt-1.5 text-[0.625rem] px-2 py-0.5 bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-0"
                      style={{ fontWeight: 500, textDecoration: "underline", textUnderlineOffset: "2px" }}
                    >
                      {doc.department}
                    </Badge>
                  </div>
                </div>
              </div>

              {/* Middle: Info Grid */}
              <div className="px-5 pb-4">
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  <div className="flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 flex-shrink-0" />
                    <span className="text-xs text-gray-600 dark:text-zinc-400">{doc.experience || "Experienced"}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-gray-600 dark:text-zinc-400">
                      {doc.consultationFee > 0
                        ? formatClinicAmount(doc.consultationFee)
                        : "N/A"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 flex-shrink-0" />
                    <span className="text-xs text-gray-600 dark:text-zinc-400 truncate">{doc.workingHours || "By appointment"}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 flex-shrink-0" />
                    <span className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {(doc.branch || "Main branch").split(" - ")[1] || doc.branch || "Main branch"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bottom: Action Buttons */}
              <div className="px-5 pb-5 flex gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1 text-xs border-gray-300 dark:border-zinc-700 hover:bg-gray-50 dark:hover:bg-zinc-900"
                  onClick={() => router.push(`/doctors/${doc.id}`)}
                >
                  View Profile
                </Button>
                <Button
                  size="sm"
                  className="flex-1 text-xs bg-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/90 text-white"
                  onClick={() =>
                    router.push(`/book-appointment?doctor=${doc.id}&restart=1`)
                  }
                >
                  <Calendar className="w-3.5 h-3.5 mr-1.5" />
                  Book
                </Button>
              </div>
            </div>
          ))}
        </div>

        {filtered.length === 0 && (
          <div className="text-center py-16">
            <Search className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
            <p className="text-gray-500 dark:text-zinc-400">No doctors found matching your criteria.</p>
          </div>
        )}
      </div>
    </div>
  );
}



