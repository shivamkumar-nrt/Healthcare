/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck
const tenantRolesData = [
  { "id": 1, "name": "Doctor", "description": "Medical practitioners with full patient management access", "permissions": ["Patient Management", "Prescriptions", "Lab Orders", "Appointments", "Medical Records", "Reports"], "userCount": 5, "color": "var(--brand-primary)", "createdDate": "Jan 01, 2022" },
  { "id": 2, "name": "Nurse", "description": "Nursing staff with patient care and vitals management access", "permissions": ["Patient Vitals", "Ward Management", "Appointments", "Medical Records"], "userCount": 8, "color": "#10b981", "createdDate": "Jan 01, 2022" },
  { "id": 3, "name": "Receptionist", "description": "Front desk staff managing appointments and patient registration", "permissions": ["Appointments", "Patient Registration", "Billing", "Front Desk"], "userCount": 3, "color": "#f59e0b", "createdDate": "Jan 15, 2022" },
  { "id": 4, "name": "Lab Technician", "description": "Laboratory staff managing tests and reports", "permissions": ["Lab Tests", "Lab Reports", "Sample Management"], "userCount": 4, "color": "#8b5cf6", "createdDate": "Feb 01, 2022" },
  { "id": 5, "name": "Pharmacist", "description": "Pharmacy staff managing medicine inventory and dispensing", "permissions": ["Pharmacy", "Inventory", "Prescriptions", "Billing"], "userCount": 2, "color": "#ef4444", "createdDate": "Feb 15, 2022" },
  { "id": 6, "name": "Admin", "description": "Full administrative access to all clinic/hospital modules", "permissions": ["All Modules", "User Management", "Settings", "Billing", "Reports", "CMS"], "userCount": 2, "color": "#6366f1", "createdDate": "Jan 01, 2022" }
];

export default tenantRolesData;

