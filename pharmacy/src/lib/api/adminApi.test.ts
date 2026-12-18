import assert from 'node:assert/strict';
import test from 'node:test';

import { buildLoginHistoryQuery, buildRolesQuery, buildUsersQuery } from './adminApi';

/**
 * The query strings are the contract with nestjs-paginate and with the EMR's
 * own services: a filter spelled differently is silently ignored by the API
 * and the list quietly shows everyone.
 */

const params = (query: string) => new URLSearchParams(query.replace(/^\?/, ''));

test('users: role and status become nestjs-paginate $eq filters, as the EMR sends them', () => {
  const query = params(
    buildUsersQuery({
      search: '  asha ',
      roleId: 'r-1',
      status: 'inactive',
      page: 2,
      limit: 25,
      sortBy: 'createdAt:DESC',
    }),
  );
  assert.equal(query.get('search'), 'asha');
  assert.equal(query.get('filter.roleId'), '$eq:r-1');
  assert.equal(query.get('filter.isActive'), '$eq:false');
  assert.equal(query.get('page'), '2');
  assert.equal(query.get('limit'), '25');
  assert.equal(query.get('sortBy'), 'createdAt:DESC');
});

test('users: "all" filters and a blank search send nothing', () => {
  const query = params(
    buildUsersQuery({ search: '  ', roleId: 'all', status: 'all', page: 1, limit: 10, sortBy: 'email:ASC' }),
  );
  assert.equal(query.has('search'), false);
  assert.equal(query.has('filter.roleId'), false);
  assert.equal(query.has('filter.isActive'), false);
  assert.equal(params(buildUsersQuery({ status: 'active', page: 1, limit: 10, sortBy: 'email:ASC' })).get('filter.isActive'), '$eq:true');
});

test('roles: predefined and custom map to isPrimary 1 and 0', () => {
  assert.equal(
    params(buildRolesQuery({ kind: 'primary', page: 1, limit: 10, sortBy: 'name:ASC' })).get('filter.isPrimary'),
    '$eq:1',
  );
  assert.equal(
    params(buildRolesQuery({ kind: 'custom', page: 1, limit: 10, sortBy: 'name:ASC' })).get('filter.isPrimary'),
    '$eq:0',
  );
  assert.equal(
    params(buildRolesQuery({ kind: 'all', page: 1, limit: 10, sortBy: 'name:ASC' })).has('filter.isPrimary'),
    false,
  );
});

test('login history: always the login-history view, search only when typed', () => {
  assert.equal(buildLoginHistoryQuery(), '?view=login-history');
  assert.equal(params(buildLoginHistoryQuery(' 10.0.0.1 ')).get('search'), '10.0.0.1');
});
