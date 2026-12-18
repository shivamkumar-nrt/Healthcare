"""Subscription entity: table mapping, column lists, list-query config and constants."""

from app.common.pipes.pagination import Config

OWN = ("subscriptionId", "status", "paymentStatus", "billingCycle", "planId", "tenantId",
       "totalAmount", "nextBillingDate", "createdAt")
PAGINATION = Config(
    columns={**{c: f's."{c}"' for c in OWN}, "tenant.name": "t.name", "plan.name": "p.name"},
    sortable=("subscriptionId", "tenant.name", "plan.name", "status", "paymentStatus",
              "billingCycle", "totalAmount", "nextBillingDate", "createdAt"),
    searchable=("subscriptionId", "tenant.name", "plan.name"),
    filterable={"status": ("$eq", "$in"), "paymentStatus": ("$eq", "$in"),
                "billingCycle": ("$eq", "$in"), "planId": ("$eq", "$in"),
                "plan.name": ("$eq", "$in"), "tenantId": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
)
SELECT = 's.*, t.name AS "tenantName", p.name AS "planName", p.color AS "planColor"'
SOURCE = ('subscriptions s LEFT JOIN tenants t ON t.id = s."tenantId" AND t."deletedAt" IS NULL'
          ' LEFT JOIN plans p ON p.id = s."planId" AND p."deletedAt" IS NULL')

# Add-on catalogue
ADD_ON_ORDER = 'ORDER BY "sortOrder", name'
