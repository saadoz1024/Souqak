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
  const electronicsCount = await products(page).count();
  await expectNoOverflow(page);

  await page.getByTestId('reset').click();
  await expect.poll(() => products(page).count()).toBeGreaterThan(electronicsCount);
  const pagination = page.getByRole('navigation', { name: 'صفحات النتائج' });
  const nextPage = pagination.getByRole('link', { name: 'التالي' });
  const previousPage = pagination.getByRole('link', { name: 'السابق' });
  const originalFirst = await prices(page);
  await nextPage.click();
  await expect(previousPage).toBeVisible();
  const original = [...originalFirst, ...await prices(page)];
  await expect(page.getByTestId('result-status')).toContainText(`(${original.length})`);
  expect(original.every(Number.isSafeInteger)).toBe(true);
  expect(new Set(original).size).toBeGreaterThan(1);

  await choose(page,'sort-products','price-asc');
  await expect(sort).toHaveValue('price-asc');
  const ascending = [...original].sort((a, b) => a - b);
  await expect.poll(() => prices(page)).toEqual(ascending.slice(0, originalFirst.length));
  await nextPage.click();
  await expect(previousPage).toBeVisible();
  await expect.poll(() => prices(page)).toEqual(ascending.slice(originalFirst.length));
  await expectNoOverflow(page);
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
