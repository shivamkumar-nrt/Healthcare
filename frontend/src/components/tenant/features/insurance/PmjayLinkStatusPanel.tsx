"use client";

import { useState } from "react";
import { CheckCircle2, Circle, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  insuranceMastersService,
  type PatientInsuranceLinkItem,
  type PmjayConsentMode,
  type PmjayEkycOtpResult,
  type PmjayLinkExtras,
} from "@/services/insurance-masters.service";

export type PmjayPanelRow = {
  id: string;
  memberId: string;
  verificationStatus: string;
  pmjayFamilyId: string | null;
  pmjayBeneficiaryName: string | null;
  pmjayGender: string | null;
  pmjayAge: number | null;
  pmjayState: string | null;
  pmjayDistrict: string | null;
  pmjayCategory: string | null;
  pmjayCardStatus: string | null;
  pmjayValidTill: string | null;
  patientMatchStatus: string | null;
  patientMatchRemarks: string | null;
  kycStatus: string | null;
  kycVerifiedAt: string | null;
  consentGiven: boolean;
  consentMode: string | null;
  consentCapturedAt: string | null;
};

const chip = (tone: "green" | "amber" | "red" | "gray") =>
  tone === "green"
    ? "bg-green-500/10 text-green-600 border-green-200 dark:border-green-900"
    : tone === "amber"
      ? "bg-amber-500/10 text-amber-600 border-amber-200 dark:border-amber-900"
      : tone === "red"
        ? "bg-red-500/10 text-red-600 border-red-200 dark:border-red-900"
        : "bg-gray-500/10 text-gray-600 border-gray-200 dark:border-zinc-700";

export function kycRequired(row: Pick<PmjayPanelRow, "pmjayCardStatus">) {
  return row.pmjayCardStatus === "PENDING_EKYC";
}

export function PmjayCompactBadges({ row }: { row: PmjayPanelRow }) {
  return (
    <div className="flex flex-wrap gap-1">
      <Badge
        variant="outline"
        className={`text-[0.625rem] px-1.5 py-0 ${chip(row.consentGiven ? "green" : "amber")}`}
      >
        Consent {row.consentGiven ? "✓" : "pending"}
      </Badge>
      <Badge
        variant="outline"
        className={`text-[0.625rem] px-1.5 py-0 ${
          !kycRequired(row)
            ? chip("gray")
            : chip(row.kycStatus === "VERIFIED" ? "green" : row.kycStatus === "FAILED" ? "red" : "amber")
        }`}
      >
        {kycRequired(row) ? `e-KYC ${(row.kycStatus ?? "NOT_STARTED").replace("_", " ").toLowerCase()}` : "e-KYC n/a"}
      </Badge>
    </div>
  );
}

function fmtDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : "—";
}

function Step({
  index,
  title,
  done,
  children,
}: {
  index: number;
  title: string;
  done: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-2">
      {done ? (
        <CheckCircle2 className="w-4 h-4 mt-0.5 text-green-600 flex-shrink-0" />
      ) : (
        <Circle className="w-4 h-4 mt-0.5 text-gray-400 flex-shrink-0" />
      )}
      <div className="flex-1 min-w-0 space-y-1.5">
        <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          {index}. {title}
        </p>
        {children}
      </div>
    </div>
  );
}

export function PmjayLinkStatusPanel({
  row,
  canManage,
  onUpdated,
}: {
  row: PmjayPanelRow;
  canManage: boolean;
  onUpdated: (item: PatientInsuranceLinkItem & PmjayLinkExtras) => Promise<void> | void;
}) {
  const [consentOpen, setConsentOpen] = useState(false);
  const [consentMode, setConsentMode] = useState<PmjayConsentMode>("WRITTEN");
  const [consentAgreed, setConsentAgreed] = useState(false);
  const [busy, setBusy] = useState<null | "consent" | "send" | "verify">(null);
  const [otpInfo, setOtpInfo] = useState<PmjayEkycOtpResult | null>(null);
  const [otp, setOtp] = useState("");

  const needsKyc = kycRequired(row);
  const kycDone = row.kycStatus === "VERIFIED";

  const submitConsent = async () => {
    setBusy("consent");
    try {
      const updated = await insuranceMastersService.capturePmjayConsent(row.id, {
        mode: consentMode,
        accepted: true,
      });
      toast.success("Consent recorded");
      setConsentOpen(false);
      setConsentAgreed(false);
      await onUpdated(updated);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to record consent");
    } finally {
      setBusy(null);
    }
  };

  const sendOtp = async () => {
    setBusy("send");
    try {
      const result = await insuranceMastersService.sendPmjayEkycOtp(row.id);
      setOtpInfo(result);
      setOtp("");
      toast.success(result.message || "e-KYC OTP sent");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send e-KYC OTP");
    } finally {
      setBusy(null);
    }
  };

  const verifyOtp = async () => {
    if (!/^\d{6}$/.test(otp)) {
      toast.error("Enter the 6-digit OTP");
      return;
    }
    setBusy("verify");
    try {
      const updated = await insuranceMastersService.verifyPmjayEkycOtp(row.id, { otp });
      toast.success("e-KYC verified");
      setOtpInfo(null);
      setOtp("");
      await onUpdated(updated);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "e-KYC verification failed");
    } finally {
      setBusy(null);
    }
  };

  const label = (text: string) => (
    <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider block mb-1" style={{ fontWeight: 500 }}>
      {text}
    </span>
  );

  return (
    <div className="space-y-3 rounded-md border border-amber-200 dark:border-amber-900 p-3">
      <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
        PM-JAY Beneficiary
      </p>
      <div className="grid grid-cols-2 gap-3">
        {[
          { l: "Name", v: row.pmjayBeneficiaryName ?? "—" },
          { l: "PMJAY ID", v: row.memberId },
          { l: "Family ID", v: row.pmjayFamilyId ?? "—" },
          { l: "Gender / Age", v: `${row.pmjayGender ?? "—"} / ${row.pmjayAge ?? "—"}` },
          { l: "State / District", v: `${row.pmjayState ?? "—"} / ${row.pmjayDistrict ?? "—"}` },
          { l: "Category", v: row.pmjayCategory ?? "—" },
          { l: "Card Status", v: row.pmjayCardStatus === "PENDING_EKYC" ? "e-KYC pending" : (row.pmjayCardStatus ?? "—") },
          { l: "Valid Till", v: row.pmjayValidTill ?? "—" },
        ].map((item) => (
          <div key={item.l}>
            {label(item.l)}
            <span className="text-sm text-gray-900 dark:text-white break-words">{item.v}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${chip(row.patientMatchStatus === "MATCHED" ? "green" : row.patientMatchStatus === "OVERRIDDEN" ? "amber" : "gray")}`}>
          Patient match: {row.patientMatchStatus ?? "—"}
        </Badge>
        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${chip(row.consentGiven ? "green" : "amber")}`}>
          Consent: {row.consentGiven ? `${row.consentMode ?? ""} · ${fmtDate(row.consentCapturedAt)}` : "Pending"}
        </Badge>
        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${chip(!needsKyc ? "gray" : kycDone ? "green" : row.kycStatus === "FAILED" ? "red" : "amber")}`}>
          e-KYC: {needsKyc ? `${(row.kycStatus ?? "NOT_STARTED").replace("_", " ")}${kycDone ? ` · ${fmtDate(row.kycVerifiedAt)}` : ""}` : "Not required"}
        </Badge>
        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${chip(row.verificationStatus === "VERIFIED" ? "green" : row.verificationStatus === "REJECTED" ? "red" : "amber")}`}>
          Verification: {row.verificationStatus}
        </Badge>
      </div>
      {row.patientMatchRemarks && (
        <p className="text-[0.6875rem] text-amber-700 dark:text-amber-400">{row.patientMatchRemarks}</p>
      )}

      <div className="space-y-3 pt-2 border-t border-gray-200 dark:border-zinc-800">
        <Step index={1} title="Consent" done={row.consentGiven}>
          {row.consentGiven ? (
            <p className="text-[0.6875rem] text-gray-500">
              {row.consentMode} on {fmtDate(row.consentCapturedAt)}
            </p>
          ) : (
            canManage && (
              <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setConsentOpen(true)}>
                Record consent
              </Button>
            )
          )}
        </Step>

        <Step index={2} title="e-KYC" done={!needsKyc || kycDone}>
          {!needsKyc ? (
            <p className="text-[0.6875rem] text-gray-500">Not required (card already issued).</p>
          ) : kycDone ? (
            <p className="text-[0.6875rem] text-gray-500">Verified {fmtDate(row.kycVerifiedAt)}</p>
          ) : (
            canManage && (
              <div className="space-y-2">
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={busy !== null} onClick={() => void sendOtp()}>
                  {busy === "send" && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
                  Send e-KYC OTP
                </Button>
                {otpInfo && (
                  <div className="space-y-2">
                    <p className="text-[0.6875rem] text-gray-600 dark:text-zinc-400">{otpInfo.message}</p>
                    {otpInfo.simulatedOtp && (
                      <p className="text-[0.6875rem] rounded border border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 px-2 py-1">
                        Simulation only — no real SMS is sent. OTP: <span className="font-mono" style={{ fontWeight: 700 }}>{otpInfo.simulatedOtp}</span>
                      </p>
                    )}
                  </div>
                )}
                <div className="flex gap-2">
                  <Input
                    value={otp}
                    onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="6-digit OTP"
                    inputMode="numeric"
                    className="h-7 text-xs w-32"
                  />
                  <Button type="button" size="sm" className="h-7 text-xs" disabled={busy !== null || otp.length !== 6} onClick={() => void verifyOtp()}>
                    {busy === "verify" && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
                    Verify OTP
                  </Button>
                </div>
              </div>
            )
          )}
        </Step>

        <Step index={3} title="Verify eligibility" done={row.verificationStatus === "VERIFIED"}>
          <p className="text-[0.6875rem] text-gray-500 flex items-center gap-1">
            <ShieldCheck className="w-3 h-3" />
            Use the Verify button below once the steps above are complete.
          </p>
        </Step>
      </div>

      <Dialog open={consentOpen} onOpenChange={setConsentOpen}>
        <DialogContent className="bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800 sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Record PM-JAY Consent</DialogTitle>
            <DialogDescription className="text-gray-500 dark:text-zinc-400">
              Capture how the patient consented to share data with PM-JAY.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs mb-2 block">Consent mode</Label>
              <Select value={consentMode} onValueChange={(value) => setConsentMode(value as PmjayConsentMode)}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="WRITTEN">Written</SelectItem>
                  <SelectItem value="VERBAL">Verbal</SelectItem>
                  <SelectItem value="OTP">OTP</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <Checkbox checked={consentAgreed} onCheckedChange={(value) => setConsentAgreed(value === true)} className="mt-0.5" />
              <span>Patient/guardian agrees to share data with PM-JAY</span>
            </label>
          </div>
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setConsentOpen(false)} disabled={busy === "consent"}>
              Cancel
            </Button>
            <Button onClick={() => void submitConsent()} disabled={!consentAgreed || busy === "consent"}>
              {busy === "consent" && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Record consent
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
