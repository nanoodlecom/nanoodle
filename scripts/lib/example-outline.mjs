// Interact with the visible controls. Expanding a row leaves the camera
// alone. Zoom is a separate action and closes the dock on narrow screens.
export function outlineRow(page, id) {
  return page.locator(`#eglist [data-outline-id="${id}"]`);
}

export async function openOutline(page) {
  const toggle = page.locator('#egtoggle');
  await toggle.waitFor({ state: 'visible' });
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  await page.locator('#egpanel').waitFor({ state: 'visible' });
}

export async function inspectNode(page, id) {
  await openOutline(page);
  const row = outlineRow(page, id);
  const name = row.locator('.eg-name');
  if (await name.getAttribute('aria-expanded') !== 'true') await name.click();
  return row;
}

export async function zoomToNode(page, id) {
  await openOutline(page);
  await outlineRow(page, id).locator('.eg-zoom').click();
}
