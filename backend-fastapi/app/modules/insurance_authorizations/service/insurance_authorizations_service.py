"""Insurance authorisations service entry point.

The business logic lives in service_preauth.py (pre-authorisations) and service_discharge.py
(discharge authorisations); the controller and other modules reach both through here.
"""

from app.modules.insurance_authorizations.service import insurance_authorizations_discharge_service as discharge
from app.modules.insurance_authorizations.service import insurance_authorizations_preauth_service as preauth

__all__ = ["discharge", "preauth"]
