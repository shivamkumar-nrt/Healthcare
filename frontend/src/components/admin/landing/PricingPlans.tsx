"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/contexts/ThemeContext";
import { Routes } from "@/config/routes";
import { plansService, type PlanEntity } from "@/services/plans.service";
import {
  hasVaryingMonthlyPrice,
  lowestMonthlyPrice,
} from "@/lib/plan-duration-options";
import { EASE_OUT } from "@/components/admin/landing/MarketingPrimitives";

/*
 * Live plan cards, read from the plans the platform admin publishes, so
 * pricing on the home page and /pricing is never edited by hand.
 */

interface PlanCard {
  id: string;
  name: string;
  description: string;
  pricePerMonth: number;
  priceVaries: boolean;
  highlights: string[];
  usersLimit: number;
  branchesLimit: number;
}

function toPlanCard(plan: PlanEntity): PlanCard {
  const basePrice = Number(plan.basePrice || 0);
  const options =
    plan.durationOptions?.length > 0
      ? plan.durationOptions
      : [{ durationMonths: 1, pricePerMonth: basePrice }];
  const highlights =
    plan.popularFeatures?.length > 0
      ? plan.popularFeatures
      : plan.features.map((feature) => feature.title).filter(Boolean);
  return {
    id: plan.id,
    name: plan.name,
    description: plan.description ?? "",
    pricePerMonth: lowestMonthlyPrice(options, basePrice),
    priceVaries: hasVaryingMonthlyPrice(options),
    highlights: highlights.slice(0, 6),
    usersLimit: plan.usersLimit,
    branchesLimit: plan.branchesLimit,
  };
}

/** The plan most clinics are on; the middle one when nobody has subscribed yet. */
function pickFeaturedPlanId(plans: PlanEntity[]): string | null {
  if (plans.length === 0) return null;
  const top = [...plans].sort(
    (a, b) => (b.totalSubscriptions ?? 0) - (a.totalSubscriptions ?? 0),
  )[0];
  if ((top.totalSubscriptions ?? 0) > 0) return top.id;
  return plans[Math.floor((plans.length - 1) / 2)].id;
}

function formatPrice(value: number): string {
  return value.toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

/** Evenly spread `limit` plans (cheapest … priciest) out of a price-sorted list. */
function pickSpread(plans: PlanEntity[], limit: number): PlanEntity[] {
  if (limit <= 0 || plans.length <= limit) return plans;
  if (limit === 1) return [plans[Math.floor((plans.length - 1) / 2)]];
  const picked = new Set<number>();
  for (let i = 0; i < limit; i++) {
    picked.add(Math.round((i * (plans.length - 1)) / (limit - 1)));
  }
  return plans.filter((_, index) => picked.has(index));
}

/**
 * Live plans from the platform admin. `limit` shows only a representative few
 * (the home page uses 3); the pricing page shows them all.
 */
export function PricingPlans({ limit }: { limit?: number } = {}) {
  const { currencySymbol } = useTheme();
  const [plans, setPlans] = useState<PlanEntity[]>([]);
  const [plansState, setPlansState] = useState<"loading" | "ready" | "error">(
    "loading",
  );

  useEffect(() => {
    let cancelled = false;
    plansService
      .getPublicPlans()
      .then((rows) => {
        if (cancelled) return;
        const active = rows
          .filter((plan) => plan.isActive)
          .sort((a, b) => Number(a.basePrice) - Number(b.basePrice));
        setPlans(active);
        setPlansState("ready");
      })
      .catch(() => {
        if (!cancelled) setPlansState("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const shownPlans = useMemo(
    () => (limit ? pickSpread(plans, limit) : plans),
    [plans, limit],
  );
  const planCards = useMemo(() => shownPlans.map(toPlanCard), [shownPlans]);
  const featuredPlanId = useMemo(
    () => pickFeaturedPlanId(shownPlans),
    [shownPlans],
  );

  if (plansState === "loading") {
    return (
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-[420px] animate-pulse rounded-2xl border border-gray-200 bg-white"
          />
        ))}
      </div>
    );
  }

  if (plansState === "error") {
    return <PricingNotice text="Pricing could not be loaded right now." />;
  }

  if (planCards.length === 0) {
    return (
      <PricingNotice text="Plans are being set up. Create your account and we will get you started." />
    );
  }

  return (
    <div
      className={`mx-auto grid gap-6 ${
        planCards.length === 1
          ? "max-w-md"
          : planCards.length === 2
            ? "max-w-4xl md:grid-cols-2"
            : "md:grid-cols-2 lg:grid-cols-3"
      }`}
    >
      {planCards.map((plan, i) => (
        <PlanCardView
          key={plan.id}
          plan={plan}
          index={i}
          featured={plan.id === featuredPlanId}
          currencySymbol={currencySymbol}
        />
      ))}
    </div>
  );
}

/**
 * One plan. The featured plan is a dark card inside a slowly turning brand
 * light, so it reads as the recommendation without a heavier badge.
 */
function PlanCardView({
  plan,
  index,
  featured,
  currencySymbol,
}: {
  plan: PlanCard;
  index: number;
  featured: boolean;
  currencySymbol: string;
}) {
  const body = (
    <div
      className={`relative flex h-full flex-col rounded-[15px] p-8 ${
        featured ? "bg-gray-950 text-white" : "bg-white"
      }`}
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">{plan.name}</h3>
        {featured && (
          <span
            className="rounded-full px-3 py-1 text-xs font-semibold text-white"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            Most popular
          </span>
        )}
      </div>
      {plan.description && (
        <p
          className={`mt-2 min-h-10 text-sm ${featured ? "text-gray-400" : "text-gray-600"}`}
        >
          {plan.description}
        </p>
      )}
      <div className="mt-6 flex items-baseline gap-1">
        {plan.priceVaries && (
          <span
            className={`mr-1 text-sm ${featured ? "text-gray-400" : "text-gray-500"}`}
          >
            from
          </span>
        )}
        <span className="text-4xl font-bold tracking-tight">
          {currencySymbol}
          {formatPrice(plan.pricePerMonth)}
        </span>
        <span className={`text-sm ${featured ? "text-gray-400" : "text-gray-500"}`}>
          /month
        </span>
      </div>
      <p className={`mt-2 text-xs ${featured ? "text-gray-400" : "text-gray-500"}`}>
        Up to {plan.usersLimit} users · {plan.branchesLimit}{" "}
        {plan.branchesLimit === 1 ? "branch" : "branches"}
      </p>

      <Button
        className="group mt-8 w-full"
        variant={featured ? "default" : "outline"}
        asChild
      >
        <Link href={Routes.Register}>
          Get started
          <ArrowRight className="ml-1.5 h-4 w-4 transition-transform group-hover:translate-x-1" />
        </Link>
      </Button>

      {plan.highlights.length > 0 && (
        <ul
          className={`mt-8 space-y-3 border-t pt-6 ${
            featured ? "border-white/10" : "border-gray-100"
          }`}
        >
          {plan.highlights.map((highlight) => (
            <li
              key={highlight}
              className={`flex items-start gap-3 text-sm ${
                featured ? "text-gray-300" : "text-gray-700"
              }`}
            >
              <Check
                className="mt-0.5 h-4 w-4 shrink-0"
                style={{ color: "var(--brand-primary)" }}
              />
              {highlight}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      whileHover={{ y: -6 }}
      viewport={{ once: true, margin: "0px 0px 20% 0px" }}
      transition={{ duration: 0.4, delay: Math.min(index, 3) * 0.05, ease: EASE_OUT }}
      className={`relative overflow-hidden rounded-2xl p-px transition-shadow ${
        featured
          ? "shadow-2xl shadow-[color-mix(in_srgb,var(--brand-primary)_30%,transparent)]"
          : "bg-gray-200 hover:shadow-xl hover:shadow-gray-200/70"
      }`}
    >
      {featured && (
        <motion.div
          aria-hidden
          className="absolute inset-[-60%]"
          style={{
            background:
              "conic-gradient(from 0deg, transparent 0deg, transparent 250deg, var(--brand-primary) 320deg, white 345deg, transparent 360deg)",
          }}
          animate={{ rotate: 360 }}
          transition={{ duration: 6, repeat: Infinity, ease: "linear" }}
        />
      )}
      {featured && (
        <div aria-hidden className="absolute inset-0 rounded-2xl bg-white/10" />
      )}
      {body}
    </motion.div>
  );
}

function PricingNotice({ text }: { text: string }) {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-gray-200 bg-white p-8 text-center">
      <p className="text-gray-600">{text}</p>
      <Button className="mt-6" asChild>
        <Link href={Routes.Register}>Create your account</Link>
      </Button>
    </div>
  );
}

/** Dot-patterned band the plans sit on, shared by home and /pricing. */
export function PricingBackdrop() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0"
      style={{
        backgroundImage:
          "radial-gradient(rgb(15 23 42 / 0.07) 1px, transparent 1px)",
        backgroundSize: "22px 22px",
        maskImage:
          "radial-gradient(ellipse 70% 60% at 50% 40%, black, transparent)",
        WebkitMaskImage:
          "radial-gradient(ellipse 70% 60% at 50% 40%, black, transparent)",
      }}
    />
  );
}
