"""Which pharmacies and counters a pharmacy staff member is posted at.
Port of PharmacyStaffLocationsService."""

from dataclasses import dataclass

from sqlalchemy.engine import Engine

from app.common.filters.errors import bad_request
from app.common.guards.auth import User
from app.modules.pharmacy_admin.repository import pharmacy_admin_repository as repo
from app.modules.pharmacy_admin.entity.pharmacy_admin_entity import REALM
from app.modules.users.service import users_service as users


@dataclass(frozen=True)
class _PharmacyActor(User):
    """What the users service reads to apply the pharmacy realm."""

    realm: str = REALM


def tenant_of(user: User) -> User:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user


def actor_of(user: User) -> User:
    tenant_of(user)
    return _PharmacyActor(user.id, user.type, user.tenant_id, user.role)


def get_locations(engine: Engine, actor: User, user_id: str) -> dict:
    # The staff read rule first: a hospital account is "not found" here too.
    users.get_user(engine, actor, user_id)
    with engine.connect() as conn:
        return {"userId": user_id, "pharmacyIds": repo.postings(conn, actor.tenant_id, user_id)}


def set_locations(engine: Engine, actor: User, user_id: str, pharmacy_ids: list[str]) -> dict:
    member = users.manageable_user(engine, actor, user_id)
    unique = list(dict.fromkeys(pharmacy_ids))
    with engine.begin() as conn:
        if unique:
            found = repo.branches_of(conn, actor.tenant_id, unique)
            if len(found) != len(unique):
                raise bad_request("One or more pharmacies were not found.")
            # A counter outside the person's branches would be listed for them and then refused.
            branches = {str(b) for b in member["branchIds"] if b}
            if branches and any(str(branch) not in branches for branch in found):
                raise bad_request(
                    "Assign the branch first: a pharmacy is outside this person’s branches.")
        repo.clear_postings(conn, actor.tenant_id, user_id)
        for pharmacy_id in unique:
            repo.add_posting(conn, actor.tenant_id, user_id, pharmacy_id)
    with engine.connect() as conn:
        return {"userId": user_id, "pharmacyIds": repo.postings(conn, actor.tenant_id, user_id)}
