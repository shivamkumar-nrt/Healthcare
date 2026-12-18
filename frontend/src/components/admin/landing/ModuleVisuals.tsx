"use client";

import type { ReactNode } from "react";
import { Check, Mic } from "lucide-react";

/*
 * Small product previews for the module cards on the landing page, drawn with
 * markup so they take the brand colour and never go stale like screenshots.
 * Every name, number and status here is decoration, not data, and the whole
 * preview is hidden from assistive tech by the card that renders it.
 */

const BRAND = "var(--brand-primary)";
const TINT = "color-mix(in srgb, var(--brand-primary) 14%, transparent)";

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div data-window className="w-[min(330px,88%)] rounded-md border border-gray-200 bg-white p-4 text-gray-900">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-semibold">{title}</span>
        <span className="flex gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-gray-200" />
          <span className="h-1.5 w-1.5 rounded-full bg-gray-200" />
          <span className="h-1.5 w-1.5 rounded-full bg-gray-200" />
        </span>
      </div>
      {children}
    </div>
  );
}

/** A grey placeholder line standing in for a name or label. */
function Bar({ w, dark = false }: { w: string; dark?: boolean }) {
  return (
    <span
      className={`block h-2 rounded-full ${dark ? "bg-gray-300" : "bg-gray-200"}`}
      style={{ width: w }}
    />
  );
}

function Pill({
  children,
  tone,
}: {
  children: ReactNode;
  tone: "brand" | "soft" | "muted" | "warn";
}) {
  const style =
    tone === "brand"
      ? { backgroundColor: BRAND, color: "white" }
      : tone === "soft"
        ? { backgroundColor: TINT, color: BRAND }
        : tone === "warn"
          ? { backgroundColor: "rgb(254 226 226)", color: "rgb(220 38 38)" }
          : { backgroundColor: "rgb(243 244 246)", color: "rgb(107 114 128)" };
  return (
    <span
      className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold"
      style={style}
    >
      {children}
    </span>
  );
}

function OpdQueue() {
  const rows: Array<[string, string, "brand" | "soft" | "muted"]> = [
    ["A-41", "In consultation", "brand"],
    ["A-42", "Vitals done", "soft"],
    ["A-43", "Waiting", "muted"],
    ["A-44", "Waiting", "muted"],
  ];
  return (
    <Panel title="Today's queue · Dr. OPD 2">
      <div className="space-y-2">
        {rows.map(([token, status, tone], i) => (
          <div
            key={token}
            className="flex items-center gap-3 rounded-xl border border-gray-100 p-2"
          >
            <span
              className="flex h-8 w-10 items-center justify-center rounded-lg text-[11px] font-bold"
              style={
                i === 0
                  ? { backgroundColor: BRAND, color: "white" }
                  : { backgroundColor: TINT, color: BRAND }
              }
            >
              {token}
            </span>
            <div className="flex-1 space-y-1.5">
              <Bar w={["70%", "55%", "62%", "48%"][i]} dark />
              <Bar w="35%" />
            </div>
            <Pill tone={tone}>{status}</Pill>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function BedMap() {
  const occupied = new Set([0, 1, 3, 4, 5, 7, 8, 10]);
  return (
    <Panel title="Ward B · 2nd floor">
      <div className="grid grid-cols-4 gap-2">
        {Array.from({ length: 12 }, (_, i) => (
          <div
            key={i}
            className="flex h-11 items-center justify-center rounded-lg text-[10px] font-semibold"
            style={
              occupied.has(i)
                ? { backgroundColor: TINT, color: BRAND }
                : {
                    border: "1px dashed rgb(209 213 219)",
                    color: "rgb(156 163 175)",
                  }
            }
          >
            {201 + i}
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-4 text-[10px] text-gray-500">
        <span className="flex items-center gap-1.5">
          <span
            className="h-2 w-2 rounded-sm"
            style={{ backgroundColor: TINT }}
          />{" "}
          Occupied 8
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm border border-dashed border-gray-300" />{" "}
          Vacant 4
        </span>
      </div>
    </Panel>
  );
}

function OtSchedule() {
  const rooms: Array<[string, Array<[number, number, boolean]>]> = [
    [
      "OT 1",
      [
        [0, 35, true],
        [42, 30, false],
      ],
    ],
    [
      "OT 2",
      [
        [10, 45, false],
        [62, 30, true],
      ],
    ],
    ["OT 3", [[25, 40, false]]],
  ];
  return (
    <Panel title="OT schedule · Today">
      <div className="mb-2 ml-10 flex justify-between text-[9px] text-gray-400">
        <span>8 AM</span>
        <span>12 PM</span>
        <span>4 PM</span>
      </div>
      <div className="space-y-2.5">
        {rooms.map(([room, cases]) => (
          <div key={room} className="flex items-center gap-2">
            <span className="w-8 text-[10px] font-semibold text-gray-500">
              {room}
            </span>
            <div className="relative h-8 flex-1 rounded-lg bg-gray-50">
              {cases.map(([left, width, live]) => (
                <span
                  key={left}
                  className="absolute top-1 h-6 rounded-md"
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    backgroundColor: live ? BRAND : TINT,
                    border: live ? undefined : `1px solid ${BRAND}`,
                  }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function MedicationChart() {
  const doses = [
    [true, true, false],
    [true, false, false],
    [true, true, true],
  ];
  return (
    <Panel title="Medication chart · Bed 204">
      <div className="mb-2 grid grid-cols-[1fr_repeat(3,2.25rem)] text-[9px] font-semibold text-gray-400">
        <span />
        <span className="text-center">8 AM</span>
        <span className="text-center">2 PM</span>
        <span className="text-center">8 PM</span>
      </div>
      <div className="space-y-2">
        {doses.map((row, r) => (
          <div
            key={r}
            className="grid grid-cols-[1fr_repeat(3,2.25rem)] items-center rounded-xl border border-gray-100 p-2"
          >
            <div className="space-y-1.5">
              <Bar w={["75%", "60%", "68%"][r]} dark />
              <Bar w="40%" />
            </div>
            {row.map((given, c) => (
              <span key={c} className="flex justify-center">
                <span
                  className="flex h-5 w-5 items-center justify-center rounded-full"
                  style={
                    given
                      ? { backgroundColor: BRAND, color: "white" }
                      : { border: "1.5px solid rgb(209 213 219)" }
                  }
                >
                  {given && <Check className="h-3 w-3" />}
                </span>
              </span>
            ))}
          </div>
        ))}
      </div>
    </Panel>
  );
}

function PharmacyStock() {
  const rows: Array<[string, string, "soft" | "warn" | "muted"]> = [
    ["B-2291", "In stock", "soft"],
    ["B-1873", "Expiring", "warn"],
    ["B-3310", "In stock", "soft"],
    ["B-0954", "Low", "muted"],
  ];
  return (
    <Panel title="Stock · Main pharmacy">
      <div className="space-y-2">
        {rows.map(([batch, status, tone], i) => (
          <div
            key={batch}
            className="flex items-center gap-3 border-b border-gray-100 pb-2 last:border-0 last:pb-0"
          >
            <div className="flex-1 space-y-1.5">
              <Bar w={["70%", "58%", "64%", "50%"][i]} dark />
              <span className="block text-[9px] text-gray-400">{batch}</span>
            </div>
            <span className="text-xs font-semibold tabular-nums">
              {[240, 18, 96, 6][i]}
            </span>
            <Pill tone={tone}>{status}</Pill>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function LabReport() {
  const rows: Array<[string, string, string, boolean]> = [
    ["Haemoglobin", "13.8", "13–17", false],
    ["WBC count", "11.6", "4–11", true],
    ["Platelets", "2.6 L", "1.5–4.1 L", false],
    ["Blood sugar (F)", "92", "70–100", false],
  ];
  return (
    <Panel title="Report · Complete blood count">
      <div className="space-y-2">
        {rows.map(([test, value, range, high]) => (
          <div key={test} className="flex items-center gap-2 text-[11px]">
            <span className="flex-1 text-gray-600">{test}</span>
            <span
              className={`w-12 text-right font-semibold tabular-nums ${high ? "text-red-600" : ""}`}
            >
              {value}
            </span>
            <span className="w-16 text-right text-[10px] text-gray-400">
              {range}
            </span>
            {high ? (
              <Pill tone="warn">High</Pill>
            ) : (
              <span className="w-[38px]" />
            )}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-gray-100 pt-3">
        <Bar w="40%" />
        <Pill tone="soft">Verified</Pill>
      </div>
    </Panel>
  );
}

function Invoice({ currency }: { currency: string }) {
  const lines: Array<[string, number]> = [
    ["Room charges · 3 days", 9000],
    ["Consultation", 1500],
    ["Pharmacy", 2340],
    ["Lab tests", 1860],
  ];
  const total = lines.reduce((sum, [, amount]) => sum + amount, 0);
  return (
    <Panel title="Invoice · IPD-2207">
      <div className="space-y-2 text-[11px]">
        {lines.map(([label, amount]) => (
          <div key={label} className="flex justify-between">
            <span className="text-gray-600">{label}</span>
            <span className="tabular-nums">
              {currency}
              {amount.toLocaleString("en-IN")}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-dashed border-gray-200 pt-3">
        <span className="text-xs font-semibold">Total incl. GST</span>
        <span
          className="text-sm font-bold tabular-nums"
          style={{ color: BRAND }}
        >
          {currency}
          {total.toLocaleString("en-IN")}
        </span>
      </div>
      <div className="mt-3 flex justify-end">
        <Pill tone="brand">Paid</Pill>
      </div>
    </Panel>
  );
}

function ClaimTracker() {
  const steps: Array<[string, "done" | "current" | "todo"]> = [
    ["Pre-authorisation sent", "done"],
    ["Approved by TPA", "done"],
    ["Final bill submitted", "current"],
    ["Settlement", "todo"],
  ];
  return (
    <Panel title="Cashless claim · CL-5583">
      <ol className="space-y-0">
        {steps.map(([label, state], i) => (
          <li key={label} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span
                className="flex h-5 w-5 items-center justify-center rounded-full"
                style={
                  state === "done"
                    ? { backgroundColor: BRAND, color: "white" }
                    : state === "current"
                      ? { border: `2px solid ${BRAND}`, backgroundColor: TINT }
                      : { border: "1.5px solid rgb(209 213 219)" }
                }
              >
                {state === "done" && <Check className="h-3 w-3" />}
              </span>
              {i < steps.length - 1 && (
                <span
                  className="h-5 w-0.5"
                  style={{
                    backgroundColor:
                      state === "done" ? BRAND : "rgb(229 231 235)",
                  }}
                />
              )}
            </div>
            <span
              className={`text-[11px] ${state === "todo" ? "text-gray-400" : "font-medium"}`}
            >
              {label}
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function ScribeNote() {
  return (
    <Panel title="AI Scribe · Listening">
      <div
        className="flex items-center gap-3 rounded-xl p-2"
        style={{ backgroundColor: TINT }}
      >
        <span
          className="flex h-8 w-8 items-center justify-center rounded-full text-white"
          style={{ backgroundColor: BRAND }}
        >
          <Mic className="h-4 w-4" />
        </span>
        <div className="flex h-8 flex-1 items-center gap-[3px]">
          {[30, 60, 45, 80, 55, 90, 40, 70, 50, 85, 35, 65, 45, 75, 30].map(
            (h, i) => (
              <span
                key={i}
                className="w-1 flex-1 animate-pulse rounded-full motion-reduce:animate-none"
                style={{
                  height: `${h}%`,
                  backgroundColor: BRAND,
                  animationDelay: `${i * 90}ms`,
                }}
              />
            ),
          )}
        </div>
      </div>
      <div className="mt-3 space-y-2.5">
        {["Complaint", "Diagnosis", "Rx"].map((label, i) => (
          <div key={label}>
            <span
              className="text-[9px] font-semibold uppercase tracking-wider"
              style={{ color: BRAND }}
            >
              {label}
            </span>
            <div className="mt-1 space-y-1">
              <Bar w={["90%", "70%", "80%"][i]} dark />
              {i !== 1 && <Bar w={["60%", "", "50%"][i]} />}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

function PortalPhone() {
  return (
    <div className="w-[190px] rounded-[2rem] border-[6px] border-gray-900 bg-white p-3 text-gray-900 shadow-[0_16px_36px_-16px_rgba(15,23,42,0.35)]">
      <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-gray-200" />
      <p className="text-[10px] text-gray-500">Next appointment</p>
      <div
        className="mt-1.5 rounded-xl p-2.5 text-white"
        style={{ backgroundColor: BRAND }}
      >
        <p className="text-[11px] font-semibold">Tue, 10:30 AM</p>
        <p className="mt-0.5 text-[9px] opacity-80">
          General Medicine · Token A-12
        </p>
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        {["Pay bill", "Reports", "Chat", "Book"].map((label) => (
          <span
            key={label}
            className="rounded-lg py-2 text-center text-[10px] font-semibold"
            style={{ backgroundColor: TINT, color: BRAND }}
          >
            {label}
          </span>
        ))}
      </div>
      <div className="mt-2.5 space-y-1.5">
        <Bar w="80%" />
        <Bar w="55%" />
      </div>
    </div>
  );
}

function Branches() {
  const branches: Array<[string, number, number]> = [
    ["Main hospital", 142, 86],
    ["City clinic", 58, 0],
    ["North branch", 77, 64],
  ];
  return (
    <div className="relative w-[min(320px,88%)]">
      {branches.map(([name, opd, beds], i) => (
        <div
          key={name}
          className="relative rounded-xl border border-gray-200 bg-white p-3.5 text-gray-900 shadow-[0_10px_28px_-16px_rgba(15,23,42,0.25)]"
          style={{
            marginTop: i === 0 ? 0 : -6,
            marginLeft: i * 14,
            marginRight: (2 - i) * 14,
            zIndex: 3 - i,
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">{name}</span>
            <Pill tone={i === 0 ? "brand" : "soft"}>
              {i === 0 ? "Primary" : "Branch"}
            </Pill>
          </div>
          <div className="mt-2 flex gap-5 text-[10px] text-gray-500">
            <span>
              OPD <b className="text-gray-900">{opd}</b>
            </span>
            <span>
              Beds <b className="text-gray-900">{beds ? `${beds}%` : "—"}</b>
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

function Dashboard({ currency }: { currency: string }) {
  const bars = [40, 62, 48, 75, 58, 88, 70];
  return (
    <Panel title="Management dashboard">
      <div className="grid grid-cols-2 gap-2">
        {[
          ["Collection", `${currency}4.8L`],
          ["Bed census", "86%"],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-gray-50 p-2.5">
            <p className="text-[9px] text-gray-500">{label}</p>
            <p className="text-sm font-bold">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex h-20 items-end gap-1.5">
        {bars.map((h, i) => (
          <span
            key={i}
            className="flex-1 rounded-t-md"
            style={{
              height: `${h}%`,
              backgroundColor: i === bars.length - 2 ? BRAND : TINT,
            }}
          />
        ))}
      </div>
    </Panel>
  );
}

/** The preview for a module, by its title on the landing page. */
export function ModuleVisual({
  title,
  currency,
}: {
  title: string;
  currency: string;
}) {
  switch (title) {
    case "OPD & Appointments":
      return <OpdQueue />;
    case "IPD & Bed Management":
      return <BedMap />;
    case "OT & Procedures":
      return <OtSchedule />;
    case "Nursing Station":
      return <MedicationChart />;
    case "Pharmacy & POS":
      return <PharmacyStock />;
    case "Laboratory":
      return <LabReport />;
    case "Billing & GST":
      return <Invoice currency={currency} />;
    case "Insurance & TPA":
      return <ClaimTracker />;
    case "AI Scribe":
      return <ScribeNote />;
    case "Patient Portal":
      return <PortalPhone />;
    case "Multi-branch":
      return <Branches />;
    default:
      return <Dashboard currency={currency} />;
  }
}
