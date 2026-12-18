"""All SQL for buildings, floors, wards and beds. Table and column names are literals of this
module; client values are bound."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.procedure_rooms.entity.procedure_rooms_infrastructure_entity import LIVE


def find_live(conn: Connection, table: str, tenant_id: str, entry_id: str, extra: str = "",
              **params):
    return conn.execute(
        text(f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :tenant AND {LIVE}{extra}'),
        {"id": entry_id, "tenant": tenant_id, **params},
    ).mappings().first()


def find_unique(conn: Connection, table: str, scope: dict, field: str, value):
    where = [LIVE] + [f'"{key}" = :{key}' for key in scope]
    params = dict(scope)
    if isinstance(value, str):
        where.append(f'LOWER("{field}") = :value')
        params["value"] = value.strip().lower()
    else:
        where.append(f'"{field}" = :value')
        params["value"] = int(value)
    return conn.execute(
        text(f"SELECT id FROM {table} WHERE {' AND '.join(where)} LIMIT 1"), params).scalar()


def paginate_list(conn: Connection, query, config, source: str, where: list, params: dict):
    return paginate(conn, query, config, select="t.*", source=source, where=where, params=params)


def delete_row(conn: Connection, table: str, row_id) -> None:
    conn.execute(text(f"DELETE FROM {table} WHERE id = :id"), {"id": row_id})


def count_live(conn: Connection, table: str, column: str, value: str) -> int:
    return conn.execute(
        text(f'SELECT count(*) FROM {table} WHERE "{column}" = :v AND {LIVE}'), {"v": value}
    ).scalar_one()


def update_bed_columns(conn: Connection, sets: str, bed_id: str, features: list) -> None:
    conn.execute(text(f"UPDATE hospital_beds SET {sets} WHERE id = :id"),
                 {"id": bed_id, "features": json.dumps(features)})


def has_history(conn: Connection, table: str, bed_id: str, tenant_id: str) -> bool:
    params = {"bed": bed_id, "tenant": tenant_id}
    return conn.execute(text(f'SELECT 1 FROM {table} WHERE "bedId" = :bed'
                             ' AND "tenantId" = :tenant LIMIT 1'), params).first() is not None


def bed_board_rows(conn: Connection, where: list, params: dict) -> list:
    return conn.execute(text(
        'SELECT bed.id, room.id AS "roomId", bed."branchId", bed."bedNumber", bed.status,'
        ' bed.category, bed.features, bed."isActive", bed."createdAt", bed."updatedAt",'
        ' room.name AS "roomName", room.code AS "roomCode", room.type AS "roomType",'
        ' ward.id AS "wardId", ward.name AS "wardName", ward."wardType",'
        ' floor.id AS "floorId", floor.name AS "floorName", floor."floorNumber",'
        ' building.id AS "buildingId", building.name AS "buildingName"'
        " FROM hospital_beds bed"
        ' JOIN procedure_rooms room ON room.id = bed."roomId" AND room."deletedAt" IS NULL'
        ' JOIN hospital_floors floor ON floor.id = room."floorId"'
        ' AND floor."deletedAt" IS NULL'
        ' JOIN hospital_buildings building ON building.id = floor."buildingId"'
        ' AND building."deletedAt" IS NULL'
        # A ward is only for in-patient rooms: a day-care room's bed stays on the board.
        ' LEFT JOIN hospital_wards ward ON ward.id = room."wardId"'
        ' AND ward."deletedAt" IS NULL'
        f" WHERE {' AND '.join(where)}"
        ' ORDER BY floor."floorNumber", room.name, bed."bedNumber" LIMIT 1000'
    ), params).mappings().all()
