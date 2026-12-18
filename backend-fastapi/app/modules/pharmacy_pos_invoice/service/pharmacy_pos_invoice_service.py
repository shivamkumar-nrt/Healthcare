"""getSaleInvoicePdf: the stored bill as a PDF (pdfkit layout, drawn by pharmacy_pdf)."""

import re

from sqlalchemy.engine import Connection

from app.core import pharmacy_pdf
from app.common.guards.auth import User
from app.modules.pharmacy_pos_invoice.repository import pharmacy_pos_invoice_repository as repo
from app.modules.pharmacy_pos_register.service import pharmacy_pos_register_service as register


def letterhead(conn: Connection, user: User, sale_id: str, invoice: dict) -> dict:
    """buildInvoiceLetterhead: who the PDF says the bill is from, and how it looks.

    The GST profile wins where it is filled in; the clinic's name and the dispensing branch's
    address stand in elsewhere. The brand colour, logo and time zone are the clinic's branding.
    """
    tenant = user.tenant_id
    sale = repo.find_sale(conn, tenant, sale_id) or {}
    clinic = repo.clinic_name_row(conn, tenant) or {}
    branding = repo.branding_row(conn, tenant) or {}
    branch = repo.find_branch(conn, tenant, sale["branchId"]) if sale.get("branchId") else None
    identity = pharmacy_pdf.build_letterhead(invoice["supplier"], clinic.get("name"), branch)
    return {**identity, "brandColor": branding.get("primaryColor"),
            "logo": pharmacy_pdf.load_invoice_logo(branding.get("logoUrl"), tenant),
            "timeZone": branding.get("timezone")}


def build(conn: Connection, user: User, sale_id: str) -> tuple[str, bytes]:
    """(filename, content). The filename keeps only letters, digits and `._-`."""
    invoice = register.invoice(conn, user, sale_id)
    reference = invoice["invoiceNumber"] or invoice["code"]
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", reference) + ".pdf"
    return name, pharmacy_pdf.render_invoice(invoice, letterhead(conn, user, sale_id, invoice))
