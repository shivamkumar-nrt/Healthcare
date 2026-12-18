"""Onboarding entity: the registration table, token purpose and signup/payment constants."""

from datetime import timedelta

REGISTRATIONS = "onboarding_registrations"
PURPOSE = "ONBOARDING_CONTINUE"
NO_SELECTION = dict.fromkeys((
    "selectedPlanId", "selectedDurationMonths", "selectedPricePerMonth",
    "selectedSubtotalAmount", "selectedTaxAmount", "selectedTotalAmount", "selectedCurrency",
    "paymentProviderOrderId", "paymentAmountPaise", "paymentOrderCreatedAt",
))

CODE_TTL = timedelta(minutes=10)
RESEND_COOLDOWN = timedelta(seconds=30)
MAX_ATTEMPTS = 5
SLUG_TAKEN = "Tenant slug already exists."

SESSION_MISSING = "Onboarding session not found."
RAZORPAY = "https://api.razorpay.com/v1/orders"
