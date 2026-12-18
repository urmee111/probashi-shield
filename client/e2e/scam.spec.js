import { expect, prepareDatabase, signIn, test } from './fixtures.js';

// The scam message check in the browser, with the page's own synthetic examples: a scam is high risk with its
// warning signs, a fair offer from a verified agency is low risk, and a nominee can use the check too.
test('the scam check flags a scam message and passes a fair offer', async ({ newPerson, t, axe }) => {
  const { users } = prepareDatabase();
  const rahim = await newPerson();
  await signIn(rahim, users.rahim, 'worker');
  await rahim.getByRole('link', { name: t('nav.scam') }).filter({ visible: true }).first().click();
  await expect(rahim.getByRole('heading', { name: t('scam.title') })).toBeVisible();
  await axe(rahim, 'scam check, empty');

  await rahim.getByRole('button', { name: t('scam.example.bn') }).click();
  await rahim.getByRole('button', { name: t('scam.check') }).click();
  await expect(rahim.getByRole('heading', { name: t('scam.level.high') })).toBeVisible();
  for (const code of ['guarantee', 'advancePayment', 'passportRetention', 'feeAboveCap']) {
    await expect(rahim.getByText(t(`scam.code.${code}`), { exact: true })).toBeVisible();
  }
  await expect(rahim.getByText('01700000000')).toHaveCount(0);
  await rahim.getByText(t('trace.show')).click();
  await expect(rahim.getByText(t('trace.scamNotStored'))).toBeVisible();
  await axe(rahim, 'scam check, high risk');
  await rahim.screenshot({ path: test.info().outputPath('scam-high.png'), fullPage: true });

  await rahim.getByRole('button', { name: t('scam.example.legit') }).click();
  await rahim.getByRole('button', { name: t('scam.check') }).click();
  await expect(rahim.getByRole('heading', { name: t('scam.level.low') })).toBeVisible();
  await expect(rahim.getByText(t('scam.positive.licenceVerified'))).toBeVisible();

  // A screenshot needs consent before it is sent; with no Gemini key in CI the reader asks for the text instead.
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  await rahim.getByLabel(t('scam.shot.file')).setInputFiles({ name: 'ad.png', mimeType: 'image/png', buffer: png });
  await rahim.getByRole('button', { name: t('scam.shot.read') }).click();
  await expect(rahim.getByRole('alert').filter({ hasText: t('scam.shot.consent') })).toBeVisible();
  await rahim.getByLabel(t('scam.shot.consent')).check();
  await rahim.getByRole('button', { name: t('scam.shot.read') }).click();
  await expect(rahim.getByText(t('scam.shot.error.screenshotUnreadable'))).toBeVisible();
  await axe(rahim, 'scam check, screenshot reader');

  const fatema = await newPerson();
  await signIn(fatema, users.fatema, 'nominee');
  await expect(fatema.getByRole('link', { name: t('nav.scam') }).filter({ visible: true }).first()).toBeVisible();
});
