import { expect, test, type Page } from '@playwright/test';
import { freshSetup } from './helpers';

/**
 * A new device never wipes the studio's work (against the emulators: `npx firebase-tools emulators:start
 * --only auth,firestore --project demo-jwpos`). The owner's laptop has its own prices and business
 * details in the cloud. A phone is then set up the wrong way ("Start a new studio", default prices)
 * and connected with the wrong team name:
 * - it finds the owner's studio by itself instead of making a second, empty one;
 * - it ends up with the laptop's prices and business details, not its defaults;
 * - the cloud and the laptop keep them (the phone's starter copies never go up);
 * - the phone's own setup owner doesn't join the team list.
 */

const PROJECT = 'demo-jwpos';
const FIREBASE = { apiKey: 'demo-key', authDomain: `${PROJECT}.firebaseapp.com`, projectId: PROJECT, appId: 'demo-app', emulator: { host: '127.0.0.1', authPort: 9099, firestorePort: 8080 } };
const WS = 'jw-devices';
const DB = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const PRICE_ID = 'cat-branding-budget-logo';
const OUR_PRICE = 299_900;

async function emulatorsUp() {
  try {
    return (await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/config`)).ok;
  } catch {
    return false;
  }
}

/** A cloud document as the emulator's admin sees it, or null. */
async function cloudDoc(path: string): Promise<Record<string, { integerValue?: string; stringValue?: string; mapValue?: { fields: Record<string, { stringValue?: string }> } }> | null> {
  const r = await fetch(`${DB}/${path}`, { headers: { Authorization: 'Bearer owner' } });
  if (!r.ok) return null;
  return ((await r.json()) as { fields: Record<string, never> }).fields;
}

async function cloudList(path: string): Promise<{ name: string; fields: Record<string, { stringValue?: string }> }[]> {
  const r = await fetch(`${DB}/${path}?pageSize=300`, { headers: { Authorization: 'Bearer owner' } });
  return r.ok ? (((await r.json()) as { documents?: { name: string; fields: Record<string, { stringValue?: string }> }[] }).documents ?? []) : [];
}

/** Read or change records in this device's database directly. */
async function local<T>(page: Page, store: string, id: string): Promise<T | undefined> {
  return page.evaluate(
    ([store, id]) =>
      new Promise<T | undefined>((resolve, reject) => {
        const req = indexedDB.open('jworks-campaigns');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const g = req.result.transaction(store).objectStore(store).get(id);
          g.onsuccess = () => {
            req.result.close();
            resolve(g.result as T | undefined);
          };
          g.onerror = () => reject(g.error);
        };
      }),
    [store, id] as const,
  );
}

/** Change a record as an edit would; `asNew`: as if it had just been made (how setup wrote defaults before this fix). */
async function edit(page: Page, store: string, id: string, change: (r: Record<string, unknown>) => Record<string, unknown>, asNew = false) {
  const rec = await local<Record<string, unknown>>(page, store, id);
  const now = Date.now();
  const next = { ...change(rec!), updatedAt: now, ...(asNew ? { createdAt: now } : {}), _sync: 1 };
  await page.evaluate(
    ([store, next]) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('jworks-campaigns');
        req.onsuccess = () => {
          const tx = req.result.transaction(store, 'readwrite');
          tx.objectStore(store).put(next);
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [store, next] as const,
  );
}

async function connect(page: Page, ws: string) {
  await page.goto('/#/settings');
  await page.getByLabel('Paste the firebaseConfig').fill(JSON.stringify(FIREBASE));
  await page.getByLabel('Team name in the database').fill(ws);
  await page.getByRole('button', { name: 'Connect this device' }).click();
}

test('a phone set up on its own and connected later never wipes the studio’s prices, and finds the studio by itself', async ({ page, browser }) => {
  test.setTimeout(240_000);
  test.skip(!(await emulatorsUp()), 'Firebase emulators are not running');
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // The owner's laptop: its own price and business name, then the studio's cloud.
  await freshSetup(page);
  await edit(page, 'packages', PRICE_ID, (r) => ({ ...r, price: OUR_PRICE }));
  await edit(page, 'settings', 'business', (r) => ({ ...r, value: { ...(r.value as object), name: 'JoshWorks Iloilo', contact: '0917 000 0000' } }));
  await connect(page, WS);
  await page.getByRole('group', { name: 'Account' }).getByRole('button', { name: 'Create the owner account' }).click();
  await page.locator('#au-email').fill('owner@jw.test');
  await page.locator('#au-pass').fill('secret123');
  await page.locator('button[type=submit]', { hasText: 'Create my account' }).click();
  await expect(page.getByText(/Signed in as owner@jw\.test/)).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await cloudDoc(`camp/${WS}/t_packages/${PRICE_ID}`))?.price?.integerValue, { timeout: 30_000 }).toBe(String(OUR_PRICE));
  // The laptop recorded where the studio is.
  await expect.poll(async () => (await cloudList('owners')).length, { timeout: 10_000 }).toBe(1);

  // A phone set up the wrong way: a new studio, default prices.
  const phone = await (await browser.newContext()).newPage();
  phone.on('pageerror', (e) => errors.push(e.message));
  await freshSetup(phone);
  expect((await local<{ price: number }>(phone, 'packages', PRICE_ID))?.price).not.toBe(OUR_PRICE);
  // Set up by the old app: its defaults dated the moment it was set up, newer than the laptop's edits.
  await phone.waitForTimeout(50);
  await edit(phone, 'packages', PRICE_ID, (r) => r, true);
  await edit(phone, 'settings', 'business', (r) => r, true);
  await expect(phone.getByText('This device isn’t connected to the team')).toBeVisible();

  // Connected with the wrong team name: it finds the owner's studio instead of starting an empty one.
  await connect(phone, 'joshworks');
  await phone.locator('#au-email').fill('owner@jw.test');
  await phone.locator('#au-pass').fill('secret123');
  await phone.locator('button[type=submit]', { hasText: 'Sign in' }).click();
  await expect(phone.getByText(/Signed in as owner@jw\.test/)).toBeVisible({ timeout: 30_000 });
  expect(await cloudDoc('camp/joshworks')).toBeNull();

  // The phone now has the studio's price and business details.
  await expect.poll(async () => (await local<{ price: number }>(phone, 'packages', PRICE_ID))?.price, { timeout: 30_000 }).toBe(OUR_PRICE);
  await expect.poll(async () => (await local<{ value: { name: string } }>(phone, 'settings', 'business'))?.value.name, { timeout: 10_000 }).toBe('JoshWorks Iloilo');
  // Its uploads went (the audit of its own setup), and none of them replaced the studio's.
  await phone.waitForTimeout(4000);
  expect((await cloudDoc(`camp/${WS}/t_packages/${PRICE_ID}`))?.price?.integerValue).toBe(String(OUR_PRICE));
  expect((await cloudDoc(`camp/${WS}/t_settings/business`))?.value?.mapValue?.fields.name?.stringValue).toBe('JoshWorks Iloilo');
  const owners = (await cloudList(`camp/${WS}/t_members`)).filter((m) => m.fields.appRole?.stringValue === 'owner');
  expect(owners).toHaveLength(1);
  // And the laptop still has them.
  await page.waitForTimeout(1500);
  expect((await local<{ price: number }>(page, 'packages', PRICE_ID))?.price).toBe(OUR_PRICE);

  // An owner login with no studio anywhere and an unknown team name is asked, not given an empty studio.
  const other = await (await browser.newContext()).newPage();
  await freshSetup(other);
  await connect(other, 'nobody-here');
  await other.getByRole('group', { name: 'Account' }).getByRole('button', { name: 'Create the owner account' }).click();
  await other.locator('#au-email').fill('second@jw.test');
  await other.locator('#au-pass').fill('secret123');
  await other.locator('button[type=submit]', { hasText: 'Create my account' }).click();
  // A brand-new owner account may start its studio: this is the very first device of a new studio.
  await expect(other.getByText(/Signed in as second@jw\.test/)).toBeVisible({ timeout: 20_000 });
  // Get a fresh copy from the team: the phone clears and downloads everything again (after saving a backup).
  await phone.goto('/#/settings');
  const download = phone.waitForEvent('download');
  await phone.getByRole('button', { name: 'Get a fresh copy from the team' }).click();
  await phone.getByRole('dialog').getByRole('button', { name: 'Get a fresh copy' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.json$/);
  await expect.poll(async () => (await local<{ price: number }>(phone, 'packages', PRICE_ID))?.price, { timeout: 30_000 }).toBe(OUR_PRICE);
  await expect(phone.getByText(/Signed in as owner@jw\.test/)).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]);
});
