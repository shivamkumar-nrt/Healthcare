"""Blood bank dashboard controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.common.interceptors.response import success
from app.modules.blood_bank_dashboard.service import blood_bank_dashboard_service as service

READ = http.guard("tenant:blood_bank.dashboard:read")
QUERY = {"bloodBankId": http.uuid_field("bloodBankId", optional=True)}

router = APIRouter(prefix="/api/v1/blood-bank/dashboard", tags=["tenant-blood-bank-dashboard"])


def _route(path: str, build, message: str) -> None:
    def handler(request: Request, user: User = Depends(READ)):
        bank = http.check_query(request, QUERY).get("bloodBankId")
        return success(build(request.app.state.engine, user.tenant_id, bank), message)

    router.add_api_route(path, handler, methods=["GET"], name=build.__name__)


_route("/summary", service.summary, "Blood Bank summary retrieved successfully")
_route("/blood-groups", service.blood_groups, "Blood group dashboard retrieved successfully")
_route("/alerts", service.alerts, "Blood Bank alerts retrieved successfully")
_route("/donors", service.donors, "Donor dashboard retrieved successfully")
_route("/expiry-disposal", service.expiry_disposal,
       "Expiry and disposal dashboard retrieved successfully")
_route("/activity", service.activity, "Blood Bank activity retrieved successfully")
