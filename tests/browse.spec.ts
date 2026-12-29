import { choose } from "./choose";
import { expect, test, type Page } from '@playwright/test';

async function expectLanguage(page: Page, language: 'ar' | 'en') {
  const html = page.locator('html');
  await expect(html).toHaveAttribute('lang', language);
  await expect(html).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
}

async function expectNoOverflow(page: Page) {
  const overflow = () => page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  await expect.poll(overflow, {
    message: 'The page should fit the viewport horizontally',
  }).toBeLessThanOrEqual(0);
}

async function search(page: Page, query: string) {
  const input = page.getByTestId('search');
  await input.fill(query);
  await input.press('Enter');
}

function products(page: Page) {
  return page.getByTestId('product-link').filter({ visible: true });
}

async function prices(page: Page) {
  return page.getByTestId('product-price').filter({ visible: true }).evaluateAll(
    elements => elements.map(element => {
      const value = element.getAttribute('data-halalas');
      return value && /^\d+$/.test(value) ? Number(value) : NaN;
    }),
  );
}

type CatalogProduct = { slug: string; priceHalalas: number };

async function catalogProducts(page: Page, query = '') {
  const response = await page.request.get('/api/catalog' + query);
  expect(response.ok()).toBe(true);
  const { items, count }: { items: CatalogProduct[]; count: number } = await response.json();
  expect(items).toHaveLength(count);
  expect(new Set(items.map(product => product.slug)).size).toBe(count);
  return items;
}

async function expectProductPages(page: Page, expected: CatalogProduct[]) {
  const pageSize = 18;
  const pageCount = Math.ceil(expected.length / pageSize);
  const pagination = page.getByRole('navigation', { name: 'صفحات النتائج' });
  const next = pagination.getByRole('link', { name: 'التالي', exact: true });
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
    const items = expected.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);
    if (pageCount > 1) {
      await expect(pagination.locator('[aria-current="page"]')).toHaveText(String(pageIndex + 1));
      // Anything else cuts the keyboard focus ring.
      await expect(pagination).toHaveCSS('overflow', 'visible');
    }
    await expect(products(page)).toHaveCount(items.length);
    await expect.poll(() => products(page).evaluateAll(links => links.map(link =>
      new URL((link as HTMLAnchorElement).href).searchParams.get('product')
    ))).toEqual(items.map(product => product.slug));
    await expect.poll(() => prices(page)).toEqual(items.map(product => product.priceHalalas));
    await expectNoOverflow(page);
    if (pageIndex + 1 < pageCount) {
      await next.click();
    } else if (pageCount > 1) {
      await expect(next).toHaveAttribute('aria-disabled', 'true');
    } else {
      await expect(pagination).toHaveCount(0);
    }
  }
}

async function openIPhone(page: Page, name: 'آيفون' | 'iPhone') {
  await search(page, 'iPhone');
  await expect(page.locator("button#sort-products")).toBeVisible();
  const result = products(page).filter({ hasText: name }).first();
  await expect(result).toBeVisible();
  await expectNoOverflow(page);

  await result.click();
  await expect(page.getByTestId('product-title')).toContainText(name);
  await expectNoOverflow(page);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expectLanguage(page, 'ar');
  await expect(page.getByTestId('search')).toBeVisible();
  await expectNoOverflow(page);
});

test('Enter finds an Arabic iPhone listing and Back restores the results', async ({ page }) => {
  await openIPhone(page, 'آيفون');
  await page.goBack();
  await expect(page.locator("button#sort-products")).toBeVisible();
  await expect(products(page).filter({ hasText: 'آيفون' }).first()).toBeVisible();
  await expect(page.getByTestId('search')).toHaveValue('iPhone');
  await expectNoOverflow(page);
});

test('reset recovers from a search with no matches', async ({ page }) => {
  await search(page, 'souqak-no-match-947263');
  await expect(page.getByTestId('empty')).toBeVisible();
  await expect(products(page)).toHaveCount(0);
  await expectNoOverflow(page);

  await page.getByTestId('reset').click();
  await expect(page.getByTestId('empty')).toBeHidden();
  await expect(products(page).first()).toBeVisible();
  await expectNoOverflow(page);
});

test('electronics narrows the catalogue and reset allows sorting all prices', async ({ page }) => {
  await page.getByTestId('category-electronics').click();
  const sort = page.getByTestId('sort');
  await expect(page.locator("button#sort-products")).toBeVisible();
  await expect(products(page).filter({ hasText: 'آيفون' }).first()).toBeVisible();
  const electronics = await catalogProducts(page, '?category=electronics');
  expect(electronics.length).toBeGreaterThan(0);
  await expectProductPages(page, electronics);

  await page.getByTestId('reset').click();
  const original = await catalogProducts(page);
  expect(original.length).toBeGreaterThan(electronics.length);
  expect(original.length).toBeGreaterThan(18);
  expect(original.every(product => Number.isSafeInteger(product.priceHalalas))).toBe(true);
  expect(new Set(original.map(product => product.priceHalalas)).size).toBeGreaterThan(1);
  await expectProductPages(page, original);

  await choose(page, 'sort-products', 'price-asc');
  await expect(sort).toHaveValue('price-asc');
  const ascending = [...original].sort((a, b) => a.priceHalalas - b.priceHalalas);
  await expectProductPages(page, ascending);
});

test('English search leads to an iPhone that stays in the cart after reload', async ({ page }) => {
  await page.getByTestId('language').click();
  await expectLanguage(page, 'en');
  await expectNoOverflow(page);

  await openIPhone(page, 'iPhone');

  const cart = page.getByTestId('cart');
  await expect(cart).toHaveAttribute('data-count', '0');
  await page.getByTestId('add-cart').click();
  await expect(cart).toHaveAttribute('data-count', '1');
  await page.reload();
  await expect(cart).toHaveAttribute('data-count', '1');
  await cart.click();
  const item = page.getByTestId('cart-item');
  await expect(item).toBeVisible();
  await expect(item).toContainText(/iPhone|آيفون/);
  await expectNoOverflow(page);
});

for (const language of ['ar', 'en'] as const) {
  test(`Back returns the focus to the page link that was used in ${language}`, async ({ page }, info) => {
    const [name, previous, next] = language === 'ar'
      ? ['صفحات النتائج', 'السابق', 'التالي'] : ['Result pages', 'Previous', 'Next'];
    if (language === 'en') await page.getByTestId('language').click();
    await expectLanguage(page, language);
    const pagination = page.getByRole('navigation', { name });
    const current = pagination.locator('[aria-current="page"]');
    const link = (text: string) => pagination.getByRole('link', { name: text, exact: true });
    await page.locator('#footer-shop').click();
    await expect(current).toHaveText('1');
    for (const [text, from, to] of [[next, '1', '2'], ['2', '1', '2'], [previous, '2', '1']]) {
      if (from === '2') {
        await link('2').click();
        await expect(page.locator('#main')).toBeFocused();
      }
      await expect(current).toHaveText(from);
      if (info.project.name === 'phone') await link(text).tap();
      else await link(text).press('Enter');
      await expect(current).toHaveText(to);
      await expect(page.locator('#main')).toBeFocused();
      await page.goBack();
      await expect(current).toHaveText(from);
      await expect(link(text)).toBeFocused();
      const ids = await pagination.locator('a[href]').evaluateAll(links => links.map(({ id }) => id));
      expect(ids.every(Boolean)).toBe(true);
      expect(await page.evaluate(all => all.every(id =>
        document.querySelectorAll(`[id="${id}"]`).length === 1), ids)).toBe(true);
    }
  });
}
