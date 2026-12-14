import { apiAs, expect, prepareDatabase, signIn, test } from './fixtures.js';

// The original proposal's 14-step demonstration, end to end in a real browser against the real API and a
// disposable PostgreSQL database, with synthetic data only. Each project repeats it with its own device size,
// language and theme (desktop English light; mobile Bangla dark). Steps that need earlier set-up (a nominee
// invitation, an assigned case, a report with evidence) prepare it before the step that checks it.
test('original proposal demo: offer, audit, pathways, journey, expiry, alerts, complaint and access controls', async ({ newPerson, t, tx, lang, theme, axe }) => {
  const { users, agency, corridor, confidential } = prepareDatabase();
  const rahim = await newPerson();
  const visible = locator => locator.filter({ visible: true });

  await test.step('setup: the chosen language and theme apply, and a wrong password shows an error', async () => {
    await rahim.goto('/login');
    await expect(rahim.locator('html')).toHaveAttribute('lang', lang);
    await expect(rahim.locator('html')).toHaveAttribute('data-theme', theme);
    await axe(rahim, 'login');
    await rahim.locator('#email').fill(users.rahim.email);
    await rahim.locator('#password').fill('not-the-password');
    await rahim.locator('#password').press('Enter');
    await expect(rahim.getByRole('alert')).toBeVisible();
    await signIn(rahim, users.rahim, 'worker');
    // Keyboard users reach the skip link first.
    // The address changes just before the page is drawn, and a Tab pressed in between is lost.
    await expect(rahim.getByRole('heading', { name: t('forensics.title'), level: 1 })).toBeVisible();
    await rahim.keyboard.press('Tab');
    await expect(rahim.getByRole('link', { name: t('skip') })).toBeFocused();
  });

  await test.step('2. the worker enters a document manually; the form validates before sending', async () => {
    await rahim.getByRole('tab', { name: t('upload.manual') }).click();
    await rahim.getByRole('button', { name: t('upload.submitManual') }).click();
    await expect(rahim.getByText(t('field.needOne'))).toBeVisible();
    await rahim.locator('#manual-agency_name').fill(agency.name);
    await rahim.locator('#manual-agency_license').fill(agency.license_no);
    await rahim.locator('#manual-destination_country').fill(corridor.country);
    await rahim.locator('#manual-employer_name').fill('Synthetic Offer Employer');
    const saved = rahim.waitForResponse(response => response.url().endsWith('/documents/upload') && response.status() === 201);
    await rahim.getByRole('button', { name: t('upload.submitManual') }).click();
    await saved;
  });

  await test.step('1. the worker receives a suspicious offer (the synthetic Malaysia case)', async () => {
    const seeded = rahim.waitForResponse(response => response.url().endsWith('/documents/seed-demo-case') && response.ok());
    await rahim.getByRole('button', { name: t('forensics.loadDemo') }).click();
    await seeded;
  });

  await test.step('3. the audit identifies the overcharge and the inconsistencies', async () => {
    const audited = rahim.waitForResponse(response => response.url().endsWith('/documents/audit') && response.status() === 201);
    await rahim.getByRole('button', { name: t('forensics.runAudit') }).click();
    await audited;
    await expect(rahim.getByRole('heading', { name: t('audit.Red') })).toBeVisible();
    await expect(rahim.getByRole('heading', { name: tx('audit.discrepancies') })).toBeVisible();
    await axe(rahim, 'forensics with audit');
  });

  await test.step("the agent's spoken promise is set against the contract, and both reach the evidence pack", async () => {
    const save = async () => {
      const saved = rahim.waitForResponse(response => response.url().endsWith('/documents/upload') && response.status() === 201);
      await rahim.locator('form button[type=submit]').click();
      await saved;
    };
    await rahim.getByRole('button', { name: t('promise.start') }).click();
    await rahim.locator('#promise-text').fill('1,500 ringgit a month, synthetic promise');
    await rahim.locator('#promise-monthly_salary_foreign').fill('1500');
    await rahim.locator('#promise-salary_currency').selectOption('MYR');
    await axe(rahim, 'promise form');
    await save();
    await rahim.locator('#doc-type').selectOption('contract');
    await rahim.locator('#manual-monthly_salary_foreign').fill('1000');
    await rahim.locator('#manual-salary_currency').selectOption('MYR');
    await save();
    const audited = rahim.waitForResponse(response => response.url().endsWith('/documents/audit') && response.status() === 201);
    await rahim.getByRole('button', { name: t('forensics.runAudit') }).click();
    await audited;
    await expect(rahim.getByText(t('mismatch.PROMISE_SALARY_LOWER'), { exact: true })).toBeVisible();
    await rahim.getByRole('link', { name: t('pack.title') }).click();
    const pack = rahim.getByRole('article', { name: t('pack.title') });
    await expect(pack.getByRole('cell', { name: '1,500 MYR' })).toBeVisible();
    await expect(pack.getByRole('cell', { name: /^1,000 MYR/ })).toBeVisible();
    await expect(pack.getByText('1,500 ringgit a month, synthetic promise')).toBeVisible();
    await axe(rahim, 'evidence pack');
    await rahim.goto('/forensics');
  });

  await test.step('4. the worker gets safer pathway suggestions', async () => {
    await rahim.getByRole('link', { name: t('nav.pathways'), exact: true }).last().click();
    await expect(rahim).toHaveURL(/\/pathways$/);
    await expect(visible(rahim.getByRole('link', { name: t('journey.new') })).first()).toBeVisible();
    await axe(rahim, 'pathways');
  });

  let destination;
  await test.step('5. the worker starts a journey; the registry passes stage 1, and Medical is passed', async () => {
    const pathway = visible(rahim.getByRole('link', { name: t('journey.new') })).first();
    await pathway.click();
    await expect(rahim).toHaveURL(/\/journey\?agency=/);
    const created = rahim.waitForResponse(response => response.url().endsWith('/api/journeys') && response.status() === 201);
    await rahim.getByRole('button', { name: t('start.submit') }).click();
    destination = (await (await created).json()).journey.country;
    const stepper = visible(rahim.getByRole('list', { name: t('stepper.label') }));
    const medical = stepper.getByRole('listitem').filter({ hasText: t('step.medical') });
    const passed = rahim.waitForResponse(response => /\/steps\/2$/.test(response.url()) && response.ok());
    await medical.getByRole('button', { name: t('stepper.pass') }).click();
    await passed;
    await expect(medical.getByText(t('status.passed'), { exact: true })).toBeVisible();

    // A planned payment on the Medical stage, approved while Medical is valid.
    await rahim.locator('#payment-stage').selectOption('2');
    await rahim.locator('#payment-amount').fill('25000');
    await rahim.getByRole('button', { name: t('s.paymentAdd') }).click();
    const approved = rahim.waitForResponse(response => /\/approve$/.test(response.url()) && response.ok());
    await rahim.getByRole('button', { name: t('s.paymentApprove') }).click();
    await approved;
    await axe(rahim, 'journey');
  });

  const fatema = await newPerson();
  await test.step('setup for 9: the worker invites Fatema, who accepts with the one-time code', async () => {
    await rahim.goto('/sharing');
    await rahim.getByLabel(t('s.recipient')).fill(users.fatema.email);
    await rahim.getByLabel(t('s.explicit')).check();
    await rahim.getByRole('button', { name: t('s.createCode') }).click();
    const code = (await rahim.locator('code').first().textContent()).trim();
    await signIn(fatema, users.fatema, 'nominee');
    await fatema.locator('#accept-code').fill(code);
    await fatema.getByRole('button', { name: t('s.accept') }).click();
    await expect(fatema.getByRole('heading', { name: destination, level: 3 })).toBeVisible();
    await axe(fatema, 'nominee sharing');
  });

  let tracking;
  await test.step('11. the worker submits a complaint', async () => {
    await rahim.goto('/complaints');
    await rahim.locator('#case-subject').fill('Agent asked for extra fees');
    await rahim.locator('#case-description').fill('Synthetic complaint: the agent asked for more than the recorded cap.');
    const created = rahim.waitForResponse(response => response.url().endsWith('/api/complaints') && response.status() === 201);
    await rahim.getByRole('button', { name: t('s.submitCase') }).click();
    tracking = (await (await created).json()).trackingId;
    await expect(rahim.getByText(tracking)).toBeVisible();
    await axe(rahim, 'complaint');
  });

  const admin = await newPerson();
  await test.step('setup for 10: an administrator assigns the case to a caseworker', async () => {
    await signIn(admin, users.admin, 'admin');
    await axe(admin, 'admin overview');
    await admin.goto(`/complaints/${tracking}`);
    await admin.locator('#case-assignee').selectOption({ label: users.caseworker.name });
    const assigned = admin.waitForResponse(response => response.url().endsWith('/assignment') && response.ok());
    await admin.getByRole('button', { name: t('s.assign') }).click();
    await assigned;
  });

  const narrative = `Synthetic report from Rahim ${Date.now()}: fee asked above the cap.`;
  await test.step('setup for 13 and 14: the worker reports the agency privately, with evidence', async () => {
    await rahim.goto('/risk');
    await rahim.locator('#agencyId').selectOption({ label: `${agency.name} · ${agency.license_no}` });
    await rahim.locator('#corridorId').selectOption({ label: corridor.country });
    await rahim.locator('#visaCategory').selectOption('work');
    await rahim.locator('#pattern').selectOption('overcharge');
    await rahim.locator('#risk-narrative').fill(narrative);
    await rahim.getByRole('button', { name: t('s.saveReport') }).click();
    await expect(rahim.getByText(narrative)).toBeVisible();
    await rahim.getByLabel(t('s.addFile')).setInputFiles({ name: 'evidence.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 synthetic e2e evidence from Rahim') });
    // A file input also has the button role, so pick the submit button.
    await rahim.locator('button[type=submit]', { hasText: t('s.addFile') }).click();
    await expect(rahim.getByText(t('s.fileSaved'))).toBeVisible();
    await axe(rahim, 'risk reports');
  });

  await test.step('6–8. Medical lapses: dependent stages reopen and the payment is blocked', async () => {
    await rahim.goto('/journey');
    const simulated = rahim.waitForResponse(response => response.url().endsWith('/simulate-expiry') && response.ok());
    await rahim.getByRole('button', { name: t('journey.simMedical') }).click();
    await simulated;
    const stepper = visible(rahim.getByRole('list', { name: t('stepper.label') }));
    await expect(stepper.getByRole('listitem').filter({ hasText: t('step.medical') }).getByText(t('status.expired'), { exact: true })).toBeVisible();
    await expect(rahim.getByText(t('action.STEP_EXPIRED_ROLLBACK')).first()).toBeVisible();
    await expect(rahim.getByText(t('s.blocked'), { exact: true }).first()).toBeVisible();
    await expect(rahim.getByRole('list', { name: t('timeline.title') }).getByText(t('timeline.dontPay'))).toBeVisible();
    await expect(rahim.getByRole('button', { name: t('s.paymentApprove') })).toHaveCount(0);
  });

  await test.step('9. the authorized nominee sees the alert', async () => {
    await fatema.reload();
    await expect(fatema.getByText(t('journeyStatus.blocked_recovery')).first()).toBeVisible();
    await expect(fatema.getByText(tx('s.rollbackNotice'))).toBeVisible();
  });

  await test.step('10. the assigned caseworker receives an alert', async () => {
    const caseworker = await newPerson();
    await signIn(caseworker, users.caseworker, 'caseworker');
    await expect(caseworker.getByText(t('s.unread', { count: 1 }))).toBeVisible();
    await axe(caseworker, 'caseworker inbox');
  });

  await test.step("12. another worker cannot open the first worker's records", async () => {
    const karim = await newPerson();
    await signIn(karim, users.karim, 'worker');
    await karim.goto('/journey');
    await karim.getByRole('button', { name: t('journey.isoButton') }).click();
    await expect(karim.getByText(`403 ${t('security.forbidden')}`)).toBeVisible();
    expect((await apiAs(karim, '/journeys/1')).status).toBe(403);
    expect((await apiAs(karim, `/complaints/${tracking}`)).status).toBe(404);
  });

  await test.step('13. the agency sees only published aggregate patterns, never the confidential reports', async () => {
    const agencyUser = await newPerson();
    await signIn(agencyUser, users.agency, 'agency');
    await expect(agencyUser.getByRole('heading', { name: t('s.agencySignals') })).toBeVisible();
    const page = await agencyUser.content();
    for (const secret of [...confidential, narrative]) expect(page).not.toContain(secret);
    const api = await apiAs(agencyUser, '/risk');
    expect(api.status).toBe(200);
    for (const secret of [...confidential, narrative, users.rahim.email]) expect(api.body).not.toContain(secret);
    expect(JSON.parse(api.body).signals.length).toBeGreaterThan(0);
    expect((await apiAs(agencyUser, `/complaints/${tracking}`)).status).toBe(403);
    await axe(agencyUser, 'agency view');
  });

  await test.step('14. an administrator reviews the supporting evidence', async () => {
    await admin.goto('/risk');
    const report = admin.locator('article, [data-slot="card"]').filter({ hasText: narrative }).first();
    await expect(report).toBeVisible();
    const download = admin.waitForEvent('download');
    await report.getByRole('button', { name: tx('s.file') }).first().click();
    expect((await download).suggestedFilename()).toMatch(/^evidence-\d+\.pdf$/);
    await axe(admin, 'admin review');
  });
});
