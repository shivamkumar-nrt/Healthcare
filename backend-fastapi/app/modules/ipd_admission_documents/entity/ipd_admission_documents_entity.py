"""Admission-document entity: table and constants."""

TABLE = "ipd_admission_documents"
ENTITY = "ipd_admission_document"
EXTENSIONS = {"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png"}
MAGIC = {"application/pdf": b"%PDF-", "image/jpeg": b"\xff\xd8\xff",
         "image/png": b"\x89PNG\r\n\x1a\n"}
MAX_BYTES = 8 * 1024 * 1024
MAX_DOCUMENTS = 5
SIGNERS = ("Patient", "Attendant", "Other")
