"""All SQL for the cold-chain register. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, find, insert
from app.modules.pharmacy_core2_coldchain.entity.pharmacy_core2_coldchain_entity import LOCATION_TABLE, LOG_TABLE


def find_location(conn, tenant: str, location_id: str):
    return find(conn, LOCATION_TABLE, tenant, location_id)


def insert_log(conn, values: dict):
    return insert(conn, LOG_TABLE, values)


def list_logs(conn, sql_extra: str, params: dict):
    sql = ('SELECT * FROM pharmacy_temperature_logs WHERE "tenantId" = :t'
           ' AND "deletedAt" IS NULL')
    return fetch_all(conn, sql + sql_extra + ' ORDER BY "readingAt" DESC LIMIT 500', **params)


def monitored_locations(conn, tenant: str):
    return fetch_all(conn, '''
        SELECT l.id, l."fullCode", (SELECT MAX(g."readingAt") FROM pharmacy_temperature_logs g
                 WHERE g."storageLocationId" = l.id AND g."deletedAt" IS NULL) "lastReadingAt"
          FROM pharmacy_storage_locations l
         WHERE l."tenantId" = :t AND l."deletedAt" IS NULL AND l."isActive"
           AND l."minCelsius" IS NOT NULL''', t=tenant)
