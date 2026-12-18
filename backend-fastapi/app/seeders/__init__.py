"""DB seeders: port of backend/src/database/seeders (NestJS).

DEFAULT_SEEDERS is what `RunMigrations.ts --seed` runs; FULL_SEEDERS is what
`seeders/config.ts` (npm run seed) runs, in the same order. Run via scripts/seed.py.
"""

from sqlalchemy.engine import Engine

from .accounts import (admin_user_seeder, email_template_seeder, role_seeder,  # noqa: F401
                       user_seeder)
from .core import feature_seeder, permission_seeder, plan_seeder
from .masters import (allergy_seeder, chief_complaint_seeder, post_op_instruction_seeder,
                      pre_op_checklist_seeder, symptom_seeder, system_diagnosis_seeder,
                      twacha_diagnosis_seeder)
from .procedures import hospital_infrastructure_seeder, procedure_smoke_seeder
from .tenant_data import (branch_seeder, claim_type_seeder, department_seeder,
                          hbp_package_seeder, hospital_insurance_mapping_seeder,
                          insurance_provider_seeder, insurance_provider_type_seeder,
                          insurance_tpa_mapping_seeder, policy_seeder, tpa_seeder)

SEEDERS = {
    "permission": permission_seeder,
    "feature": feature_seeder,
    "email_template": email_template_seeder,
    "user": user_seeder,
    "admin_user": admin_user_seeder,
    "role": role_seeder,
    "system_diagnosis": system_diagnosis_seeder,
    "twacha_diagnosis": twacha_diagnosis_seeder,
    "chief_complaint": chief_complaint_seeder,
    "symptom": symptom_seeder,
    "allergy": allergy_seeder,
    "pre_op_checklist": pre_op_checklist_seeder,
    "post_op_instruction": post_op_instruction_seeder,
    "department": department_seeder,
    "branch": branch_seeder,
    "procedure_smoke": procedure_smoke_seeder,
    "hospital_infrastructure": hospital_infrastructure_seeder,
    "plan": plan_seeder,
    "claim_type": claim_type_seeder,
    "hbp_package": hbp_package_seeder,
    "insurance_provider_type": insurance_provider_type_seeder,
    "insurance_provider": insurance_provider_seeder,
    "tpa": tpa_seeder,
    "insurance_tpa_mapping": insurance_tpa_mapping_seeder,
    "hospital_insurance_mapping": hospital_insurance_mapping_seeder,
    "policy": policy_seeder,
}

# RunMigrations.ts --seed
DEFAULT_SEEDERS = ["permission", "feature", "user", "role", "plan"]

# seeders/config.ts (the dev/demo seed, also seeds the `test` tenant's masters and insurance data)
FULL_SEEDERS = [
    "permission", "feature", "email_template", "user", "role", "system_diagnosis",
    "twacha_diagnosis", "chief_complaint", "symptom", "allergy", "pre_op_checklist",
    "post_op_instruction", "department", "branch", "procedure_smoke", "hospital_infrastructure",
    "plan", "claim_type", "hbp_package", "insurance_provider_type", "insurance_provider", "tpa",
    "insurance_tpa_mapping", "hospital_insurance_mapping", "policy",
]


def run_seeders(engine: Engine, names: list[str]) -> None:
    for name in names:
        seeder = SEEDERS.get(name)
        if seeder is None:
            continue
        with engine.begin() as conn:  # one transaction per seeder
            seeder(conn)
        print(f"{name} seeder executed successfully.")
