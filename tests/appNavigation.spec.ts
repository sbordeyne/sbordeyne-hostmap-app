import { test, expect } from './fixtures';
import { ROUTES } from '../src/constants';

test.describe('nodes page', () => {
  test('draws the nodes with the hostmap panel', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Nodes}`);
    await expect(page.getByText('CPU usage by node')).toBeVisible();
    await expect(page.locator('svg polygon').first()).toBeAttached();
  });

  test('follows the metric picker', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Nodes}?var-metric=pods`);
    await expect(page.getByText('Pods per node by node')).toBeVisible();
  });

  test('drills down into a node from the table', async ({ gotoPage, page }) => {
    await gotoPage(`/${ROUTES.Nodes}`);
    const link = page.getByRole('link', { name: /^gke-prod-/ }).first();
    const node = (await link.innerText()).trim();
    await link.click();

    await expect(page.getByRole('heading', { name: node })).toBeVisible();
    await expect(page.getByTestId('data-testid node-info')).toContainText('Kubelet');

    await page.getByRole('tab', { name: 'Pods' }).click();
    await expect(page.getByText('CPU requests by namespace')).toBeVisible();
    await expect(page.getByRole('gridcell', { name: 'DaemonSet' }).first()).toBeVisible();
  });
});

test('packing page shows node packing', async ({ gotoPage, page }) => {
  await gotoPage(`/${ROUTES.Packing}`);
  await expect(page.getByText('Idle CPU requests')).toBeVisible();
  await expect(page.getByText('Node packing by node')).toBeVisible();
});
