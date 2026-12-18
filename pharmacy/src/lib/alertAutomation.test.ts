import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AUTOMATIONS,
  DEFAULT_JOB_HOURS,
  automationEnabled,
  buildAlertSettingsPatch,
  defaultAlertSettings,
  describeLastRun,
  formatJobHour,
  normaliseAlertSettings,
  validateAlertSettings,
} from './alertAutomation';

test('normaliseAlertSettings fills every missing piece with the default', () => {
  assert.deepEqual(normaliseAlertSettings(undefined), defaultAlertSettings());
  assert.deepEqual(normaliseAlertSettings('nope'), defaultAlertSettings());

  const partial = normaliseAlertSettings({
    customerDues: { minOutstanding: 1200 },
    stockWatch: { enabled: false },
  });
  assert.deepEqual(partial.customerDues, { enabled: true, minOutstanding: 1200, minAgeDays: 30 });
  assert.equal(partial.stockWatch.enabled, false);
  assert.equal(partial.coldChain.enabled, true);
});

test('buildAlertSettingsPatch sends only what changed, or null', () => {
  const saved = defaultAlertSettings();
  assert.equal(buildAlertSettingsPatch(saved, defaultAlertSettings()), null);

  const draft = defaultAlertSettings();
  draft.customerDues.minAgeDays = 45;
  draft.transitOverdue.enabled = false;
  assert.deepEqual(buildAlertSettingsPatch(saved, draft), {
    customerDues: { minAgeDays: 45 },
    transitOverdue: { enabled: false },
  });
});

test('validateAlertSettings mirrors the API bounds', () => {
  assert.deepEqual(validateAlertSettings(defaultAlertSettings()), {});

  const draft = defaultAlertSettings();
  draft.customerDues.minOutstanding = -1;
  draft.customerDues.minAgeDays = 2.5;
  draft.supplierDues.dueWithinDays = 91;
  draft.transitOverdue.olderThanDays = Number.NaN;
  const errors = validateAlertSettings(draft);
  assert.match(errors.minOutstanding ?? '', /Between 0/);
  assert.equal(errors.minAgeDays, 'Whole days only.');
  assert.match(errors.dueWithinDays ?? '', /90/);
  assert.equal(errors.olderThanDays, 'Enter a number.');
});

test('every automation has a schedule, and the switchable ones map to a setting', () => {
  const settings = defaultAlertSettings();
  for (const definition of AUTOMATIONS) {
    assert.equal(typeof DEFAULT_JOB_HOURS[definition.job], 'number', definition.id);
    const enabled = automationEnabled(definition, settings);
    assert.equal(enabled, definition.settingKey ? true : null, definition.id);
  }
  // Both halves of the dues job are listed on their own rows.
  assert.deepEqual(
    AUTOMATIONS.filter((row) => row.job === 'dues-watch').map((row) => row.settingKey),
    ['customerDues', 'supplierDues'],
  );
  // Rows run in the order of the day.
  const hours = AUTOMATIONS.map((row) => DEFAULT_JOB_HOURS[row.job]);
  assert.deepEqual(hours, [...hours].sort((a, b) => a - b));
});

test('automationEnabled follows an explicit switch-off', () => {
  const settings = normaliseAlertSettings({ coldChain: { enabled: false } });
  const coldChain = AUTOMATIONS.find((row) => row.settingKey === 'coldChain');
  assert.ok(coldChain);
  assert.equal(automationEnabled(coldChain, settings), false);
});

test('formatJobHour reads as a 24-hour clinic time', () => {
  assert.equal(formatJobHour(9), '09:00');
  assert.equal(formatJobHour(21), '21:00');
  assert.equal(formatJobHour(99), '23:00');
});

test('describeLastRun distinguishes never, failed and ran', () => {
  assert.deepEqual(describeLastRun(undefined), { label: 'Not run yet', detail: null, tone: 'muted' });
  assert.deepEqual(
    describeLastRun({
      job: 'dues-watch',
      hour: 10,
      lastRunOn: '2026-09-24',
      lastRunSucceeded: false,
      lastRunNote: 'db timeout',
      lastRunAffected: 0,
    }),
    { label: 'Failed 2026-09-24', detail: 'db timeout', tone: 'danger' },
  );
  assert.equal(
    describeLastRun({
      job: 'stock-watch',
      hour: 15,
      lastRunOn: '2026-09-24',
      lastRunSucceeded: true,
      lastRunNote: null,
      lastRunAffected: 3,
    }).tone,
    'success',
  );
});
