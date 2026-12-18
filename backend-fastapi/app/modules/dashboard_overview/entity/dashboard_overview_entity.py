"""Dashboard overview constants and SQL fragments."""

MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
CUSTOMER = ("""t."deletedAt" IS NULL AND lower(t.slug) <> 'admin'"""
            """ AND lower(t.type::text) <> 'admin'""")
RUNNING = ("""s."deletedAt" IS NULL AND s.status != 'cancelled' AND s."startDate" <= :end"""
           f""" AND s."endDate" >= :start AND {CUSTOMER}""")
JOINED = 'FROM subscriptions s JOIN tenants t ON t.id = s."tenantId"'
PLAN = 'plans p ON p.id = s."planId" AND p."deletedAt" IS NULL'
MRR = 'COALESCE(SUM(s."totalAmount"::numeric / NULLIF(s."durationMonths", 0)), 0)'
