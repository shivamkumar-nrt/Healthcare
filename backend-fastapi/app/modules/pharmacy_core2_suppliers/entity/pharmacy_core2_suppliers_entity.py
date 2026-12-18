"""Supplier entity: column lists, pagination config and lookup tables."""

import re

from app.common.pipes.pagination import Config

LICENCES = ("drugLicense", "drugLicense20", "drugLicense20B", "drugLicense21", "drugLicense21B")
COLUMNS = ("id", "code", "tenantId", "name", "contactPerson", "phone", "email", "address",
           "gstin", *LICENCES, "drugLicenseValidUpto", "status", "rating", "totalOrders",
           "lastOrderDate", "paymentTerms", "creditDays", "creditLimit", "isActive", "createdAt",
           "updatedAt")

CONFIG = Config(
    columns={k: f's."{k}"' for k in (
        "name", "code", "status", "totalOrders", "lastOrderDate", "createdAt", "updatedAt",
        "contactPerson", "phone", "email", "gstin", "isActive")},
    sortable=("name", "code", "status", "totalOrders", "lastOrderDate", "createdAt",
              "updatedAt"),
    searchable=("name", "code", "contactPerson", "phone", "email", "gstin"),
    filterable={"status": ("$eq", "$in"), "isActive": ("$eq",)},
    default_sort=(("createdAt", "DESC"),),
)


IMMEDIATE = ("cod", "cash", "cash on delivery", "on delivery", "immediate", "advance",
             "prepaid", "against delivery", "due on receipt")
TERMS = (r"[0-9]+(?:\.[0-9]+)?\s*/\s*[0-9]+\s*,?\s*net\s*([0-9]+)",
         r"net\s*([0-9]+)(?:\s*days?)?", r"([0-9]+)\s*(?:days?)?(?:\s*credit)?")


DOCTOR_TEXT = (("registrationNo", 60), ("qualification", 120), ("phone", 30), ("clinicName", 200),
               ("notes", 2000))


GSTIN = re.compile(r"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]")
STATES = dict(zip(
    [f"{n:02d}" for n in (*range(1, 28), *range(29, 39), 97)],
    ("Jammu and Kashmir|Himachal Pradesh|Punjab|Chandigarh|Uttarakhand|Haryana|Delhi|Rajasthan|"
     "Uttar Pradesh|Bihar|Sikkim|Arunachal Pradesh|Nagaland|Manipur|Mizoram|Tripura|Meghalaya|"
     "Assam|West Bengal|Jharkhand|Odisha|Chhattisgarh|Madhya Pradesh|Gujarat|Daman and Diu|"
     "Dadra and Nagar Haveli and Daman and Diu|Maharashtra|Karnataka|Goa|Lakshadweep|Kerala|"
     "Tamil Nadu|Puducherry|Andaman and Nicobar Islands|Telangana|Andhra Pradesh|Ladakh|"
     "Other Territory").split("|")))
