import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect } from '@playwright/test';
import bn from '../src/i18n/bn.js';
import en from '../src/i18n/en.js';
import { safetyBn, safetyEn } from '../src/i18n/safety.js';

const dictionaries = { en: { ...en, ...safetyEn }, bn: { ...bn, ...safetyBn } };
const homes = { worker: '/forensics', nominee: '/sharing', admin: '/admin', caseworker: '/complaints', agency: '/risk' };

// Resets the disposable E2E database and returns the synthetic fixture (accounts, agency, corridor).
export function prepareDatabase() {
  const script = fileURLToPath(new URL('../../server/e2e/prepare.js', import.meta.url));
  return JSON.parse(execFileSync(process.execPath, [script], { encoding: 'utf8', env: process.env }));
}

export const test = base.extend({
  lang: ['en', { option: true }],
  theme: ['light', { option: true }],

  // The app's own strings, so one spec drives the English and the Bangla interface.
  t: async ({ lang }, use) => {
    const dictionary = dictionaries[lang];
    await use((key, vars = {}) => (dictionary[key] ?? dictionaries.en[key] ?? key)
      .replace(/\{(\w+)\}/g, (match, name) => (vars[name] ?? match)));
  },
  // A translated template as a pattern, with every {placeholder} matching any text.
  tx: async ({ lang }, use) => {
    const dictionary = dictionaries[lang];
    await use(key => new RegExp((dictionary[key] ?? dictionaries.en[key])
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\w+\\\}/g, '.+?')));
  },

  // One browser context per person, with the project's device, language and theme.
  newPerson: async ({ browser, viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL, lang, theme }, use) => {
    const contexts = [];
    await use(async () => {
      const context = await browser.newContext({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor, baseURL, acceptDownloads: true });
      await context.addInitScript(([language, colour]) => {
        if (!localStorage.getItem('ps_lang_choice')) localStorage.setItem('ps_lang_choice', language);
        if (!localStorage.getItem('shottikina_theme')) localStorage.setItem('shottikina_theme', colour);
      }, [lang, theme]);
      contexts.push(context);
      return context.newPage();
    });
    await Promise.all(contexts.map(context => context.close()));
  },

  // Accessibility scan (WCAG 2 A and AA rules) of the current page. Every result goes in the report; a serious or
  // critical violation fails the test (softly, so the remaining steps and pages are still checked).
  axe: async ({}, use, testInfo) => {
    const results = [];
    await use(async (page, label) => {
      // Let entrance animations and transitions (fades, rises, a button re-enabling after its data loads) finish
      // first: axe would otherwise measure text mid-fade. Data arriving late can start a new transition after the
      // first wait, so wait for the network to settle and repeat until a frame passes with nothing running.
      // Endless decorative loops are skipped because they never finish.
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      await page.evaluate(async () => {
        const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        for (let round = 0; round < 10; round += 1) {
          const running = document.getAnimations()
            .filter(animation => animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime));
          if (!running.length) return;
          await Promise.all(running.map(animation => animation.finished.catch(() => {})));
          await frame();
        }
      });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      results.push({ page: label, violations: violations.map(({ id, impact, help, nodes }) => ({
        id, impact, help, nodes: nodes.length,
        examples: nodes.slice(0, 6).map(node => ({ target: node.target.join(' '), detail: node.any[0]?.message })),
      })) });
      const blocking = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')
        .map(({ id, impact, nodes }) => `${impact}:${id} (${nodes.length})`);
      expect.soft(blocking, `serious or critical axe violations on ${label}`).toEqual([]);
    });
    const body = JSON.stringify(results, null, 2);
    writeFileSync(testInfo.outputPath('axe-results.json'), body);
    await testInfo.attach('axe-results.json', { body, contentType: 'application/json' });
    testInfo.annotations.push({ type: 'axe', description: JSON.stringify(results.map(({ page, violations }) => ({
      page, violations: violations.map(violation => `${violation.impact}:${violation.id}`),
    }))) });
  },
});

export async function signIn(page, user, role) {
  await page.goto('/login');
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.locator('#password').press('Enter');
  await expect(page).toHaveURL(new RegExp(`${homes[role]}$`));
}

// The token the client keeps for this tab, for direct API checks.
export function apiAs(page, path) {
  return page.evaluate(async ([url]) => {
    const token = sessionStorage.getItem('ps_token');
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    return { status: response.status, body: await response.text() };
  }, [`http://127.0.0.1:5055/api${path}`]);
}

export { expect };
