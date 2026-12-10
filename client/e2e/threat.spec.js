import { expect, prepareDatabase, signIn, test } from './fixtures.js';

// Threat response in the browser: an administrator suspends the worker's agency, the worker's journey shows the
// licence notice with the reason and the frozen payments, and restoring the licence clears it. Synthetic data only.
test('a licence suspension reaches the worker, and restoring it recovers the journey', async ({ newPerson, t, axe }) => {
  const { users, agency, corridor } = prepareDatabase();
  const rahim = await newPerson();
  const admin = await newPerson();
  const reason = 'Synthetic registry notice: licence suspended pending inquiry.';

  await test.step('the worker has an active journey with the agency', async () => {
    await signIn(rahim, users.rahim, 'worker');
    const created = await rahim.evaluate(async ([agencyId, corridorId]) => {
      const response = await fetch('http://127.0.0.1:5055/api/journeys', {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: `Bearer ${sessionStorage.getItem('ps_token')}` },
        body: JSON.stringify({ agencyId, corridorId }),
      });
      return response.status;
    }, [agency.id, corridor.id]);
    expect(created).toBe(201);
  });

  const card = () => admin.locator('[data-slot="card"]').filter({ has: admin.getByText(t('licence.title'), { exact: true }) });
  async function changeLicence(status, why) {
    await admin.goto('/admin');
    const row = card().getByRole('row').filter({ hasText: agency.name });
    await row.getByRole('button', { name: t('licence.editTitle', { name: agency.name }) }).click();
    await admin.locator('#licence-status').selectOption(status);
    await admin.locator('#licence-reason').fill(why);
    await admin.getByRole('button', { name: t('licence.apply') }).click();
    // The second click is only offered after the form states how many journeys the change reaches.
    await expect(admin.getByRole('alert').filter({ hasText: t(status === 'verified' ? 'licence.confirmRestore' : 'licence.confirmRollback', { count: 1 }) })).toBeVisible();
    const applied = admin.waitForResponse(response => response.url().endsWith(`/admin/agencies/${agency.id}/status`) && response.ok());
    await admin.getByRole('button', { name: t('licence.confirm') }).click();
    return (await applied).json();
  }

  await test.step('the administrator suspends the licence after a confirmation that states its reach', async () => {
    await signIn(admin, users.admin, 'admin');
    await axe(admin, 'admin with agency licences');
    const result = await changeLicence('suspended', reason);
    expect(result.event.journeysAffected).toBe(1);
    await expect(card().getByRole('row').filter({ hasText: agency.name })).toContainText(t('agency.suspended'));
  });

  await test.step('the worker sees why the journey stopped and what to do', async () => {
    await rahim.goto('/journey');
    const notice = rahim.getByRole('alert').filter({ has: rahim.getByRole('heading', { name: t('licence.noticeTitle', { status: t('agency.suspended') }) }) });
    await expect(notice).toBeVisible();
    await expect(notice).toContainText(reason);
    await expect(notice.getByRole('link', { name: t('licence.noticeComplaint') })).toBeVisible();
    await expect(rahim.getByRole('heading', { name: t('s.journeyBlocked') })).toBeVisible();
    await expect(rahim.getByText(t('action.AGENCY_LICENCE_ALERT')).first()).toBeVisible();
    // The decision trace explains it: the newest decision is open and walks from detection to action.
    const trace = rahim.locator('[data-slot="card"]').filter({ has: rahim.getByText(t('trace.title'), { exact: true }) });
    const newest = trace.locator('details').first();
    await expect(newest.locator('summary')).toContainText(t('trace.kind.agency_licence'));
    for (const stage of ['detect', 'verify', 'rule', 'decide', 'act']) {
      await expect(newest.getByText(t(`trace.stage.${stage}`), { exact: true }).first()).toBeVisible();
    }
    await expect(newest).toContainText(t('trace.stage1Failed'));
    await expect(newest).toContainText(t('trace.paymentsFrozen'));
    await axe(rahim, 'journey with a suspended agency');
  });

  await test.step('restoring the licence recovers the journey', async () => {
    const result = await changeLicence('verified', 'Synthetic registry notice: suspension lifted.');
    expect(result.journeys[0].response).toBe('restored');
    await rahim.reload();
    await expect(rahim.getByRole('heading', { name: t('licence.noticeTitle', { status: t('agency.suspended') }) })).toHaveCount(0);
    await expect(rahim.getByRole('heading', { name: t('s.journeyBlocked') })).toHaveCount(0);
  });
});
