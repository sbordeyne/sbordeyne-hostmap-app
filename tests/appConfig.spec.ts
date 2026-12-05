import { test, expect } from './fixtures';

test('saves the node-exporter node label', async ({ appConfigPage, page }) => {
  const input = page.getByRole('textbox', { name: /Node label on node-exporter metrics/i });
  await expect(input).toHaveValue('instance');

  await input.fill('instance');
  const saveResponse = appConfigPage.waitForSettingsResponse();
  await page.getByRole('button', { name: /Save settings/i }).click();
  await expect(saveResponse).toBeOK();
});
