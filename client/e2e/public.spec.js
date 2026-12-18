import { readFileSync } from 'node:fs';
import { expect, prepareDatabase, test } from './fixtures.js';
import { COUNTRIES, GENERAL_LINKS, HOTLINES } from '../src/data/officialGuide.js';

// A first-time visitor: both checks work straight from the home page without an account, a personal page leads to
// the login page and back, and signing out leaves nothing of that page for the next person.
test('a visitor checks a licence and a message without signing in, and is returned to the page they wanted', async ({ newPerson, t, axe }) => {
  const { users } = prepareDatabase();
  const visitor = await newPerson();
  const signInWith = async (user) => {
    await visitor.locator('#email').fill(user.email);
    await visitor.locator('#password').fill(user.password);
    await visitor.locator('#password').press('Enter');
  };

  await visitor.goto('/');
  await expect(visitor.getByRole('heading', { name: t('home.title') })).toBeVisible();
  await axe(visitor, 'public home');
  await visitor.getByLabel(t('lic.label')).fill('rl-1');
  await visitor.getByRole('button', { name: t('lic.check') }).click();
  await expect(visitor.getByText(/E2E Synthetic Overseas/)).toBeVisible();

  await visitor.getByRole('button', { name: t('scam.example.bn') }).click();
  await expect(visitor.locator('#scam-ai')).toHaveCount(0);
  await visitor.getByRole('button', { name: t('scam.check'), exact: true }).click();
  await expect(visitor.getByRole('heading', { name: t('scam.level.high') })).toBeVisible();
  await expect(visitor.getByText(t('scam.privacyPublic'))).toBeVisible();
  await axe(visitor, 'public home with results');

  // The header link on a desktop, the bottom tab on a phone.
  await visitor.getByRole('link', { name: new RegExp(`^(${t('nav.directory')}|${t('tab.agencies')})$`) }).filter({ visible: true }).first().click();
  await expect(visitor).toHaveURL(/\/directory$/);
  await expect(visitor.getByText('DEMO-RL-001')).toBeVisible();

  await visitor.goto('/journey?agency=1');
  await expect(visitor).toHaveURL(/\/login$/);
  await signInWith(users.rahim);
  await expect(visitor).toHaveURL(/\/journey\?agency=1$/);

  await visitor.getByRole('button', { name: t('header.menu') }).click();
  await visitor.getByRole('menuitem', { name: t('header.logout') }).click();
  await expect(visitor).toHaveURL(/:\d+\/$/);
  await visitor.getByRole('link', { name: t('login.signIn'), exact: true }).click();
  await signInWith(users.karim);
  await expect(visitor).toHaveURL(/\/forensics$/);
});

// An English phone still opens in Bangla, and English stays once chosen. The browser here is en-US.
test('the site opens in Bangla until the visitor picks English', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, locale: 'en-US' });
  const page = await context.newPage();
  const html = page.locator('html');
  // What an earlier version stored by itself on an English phone does not count as a choice.
  await page.addInitScript(() => localStorage.setItem('ps_lang', 'en'));
  await page.goto('/');
  await expect(page.getByRole('radio', { name: 'বাংলা' })).toBeChecked();
  await expect(html).toHaveAttribute('lang', 'bn');
  await page.getByRole('radio', { name: 'English' }).click();
  await expect(html).toHaveAttribute('lang', 'en');
  await page.reload();
  await expect(page.getByRole('radio', { name: 'English' })).toBeChecked();
  await expect(html).toHaveAttribute('lang', 'en');
  await context.close();
});

// The sum runs in the browser, so it needs neither an account nor the server.
test('a visitor sees a loan that can be repaid and one that never is', async ({ newPerson, t, axe }) => {
  const visitor = await newPerson();
  await visitor.goto('/debt');
  await expect(visitor.getByRole('heading', { name: t('debt.months', { months: 14 }) })).toBeVisible();
  await axe(visitor, 'loan calculator');
  await visitor.locator('#debt-salary').fill('২০,০০০');
  await expect(visitor.getByRole('heading', { name: t('debt.never') })).toBeVisible();
});

// The page shows the measured numbers themselves, so a visitor sees exactly what benchmark/run.js wrote.
test('the footer leads to how we measure, with the misses shown too', async ({ newPerson, t, axe }) => {
  const visitor = await newPerson();
  await visitor.goto('/');
  await visitor.getByRole('contentinfo').getByRole('link', { name: t('method.title') }).click();
  await expect(visitor.getByRole('heading', { name: t('method.title') })).toBeVisible();
  await expect(visitor.getByText(t('method.notGovernment'), { exact: true })).toBeVisible();
  const { final2 } = JSON.parse(readFileSync(new URL('../src/data/benchmark.json', import.meta.url), 'utf8')).scam;
  await expect(visitor.getByRole('row').filter({ hasText: t('method.way.rules') })).toContainText(`${Math.round(final2.rules.recall * 100)}%`);
  await axe(visitor, 'how we measure');
});

// Every link and number shows where and when it was checked, and the card opens with no internet at all.
test('the guide names its official sources and its safety card opens offline', async ({ newPerson, t, axe }) => {
  for (const item of [HOTLINES, ...GENERAL_LINKS, ...COUNTRIES.flatMap(country => [...country.links, ...country.missions])]) {
    expect(item.source, 'an official source').toMatch(/^https:\/\//);
    expect(item.checked, 'the date it was checked').toMatch(/^\d{4}-\d{2}-\d{2}$/);
  }
  const visitor = await newPerson();
  await visitor.goto('/guide');
  await visitor.getByLabel(t('guide.country')).selectOption('Cambodia');
  await expect(visitor.getByRole('link', { name: '+66 81 870 8443' })).toHaveAttribute('href', 'tel:+66818708443');
  await axe(visitor, 'guide');

  // The page says the card is kept only once it really is.
  await expect(visitor.getByText(t('guide.offline.saved'))).toBeVisible();
  await visitor.context().setOffline(true);
  await visitor.goto('/guide');
  await expect(visitor.getByRole('link', { name: '+66 81 870 8443' })).toBeVisible();
  await expect(visitor.getByText('16135', { exact: true })).toBeVisible();

  // A page that was never downloaded says so instead of staying empty, and opens once the internet is back.
  await visitor.goto('/login');
  await expect(visitor.getByRole('heading', { name: t('page.offlineTitle') })).toBeVisible();
  await visitor.context().setOffline(false);
  await visitor.getByRole('alert').getByRole('button', { name: t('wake.retry') }).click();
  await expect(visitor.locator('#email')).toBeVisible();
});
