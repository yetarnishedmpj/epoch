import { expect, test } from "@playwright/test";

test("creates a fixed-seed world, renders 3D world map, advances a month, switches modes, restores on reload, and toggles 3D tactical view", async ({
  page,
}) => {
  const worldName = `E2E Realm ${Date.now()}`;
  await page.goto("/");

  const worldsBtn = page.getByRole("button", { name: "Worlds & Invites" });
  await expect(worldsBtn).toBeEnabled();
  await worldsBtn.click();
  await page.getByLabel("World name").fill(worldName);
  await page.getByLabel("World seed").fill("42042");
  await page.getByRole("button", { name: "New World" }).click();

  await expect(page.getByRole("heading", { name: worldName })).toBeVisible();
  await expect(page.getByText("Tick: 0")).toBeVisible();
  await expect(page.getByText("Revision: 1")).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Three.js 3D interactive world map" }),
  ).toBeVisible();
  await expect(page.getByText("Emberwatch").first()).toBeVisible();

  await page.getByRole("tab", { name: "Characters" }).click();
  await expect(
    page.getByRole("button", { name: "Kaelen of Emberwatch" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Advance 1 Month" }).click();
  await expect(page.getByText("Tick: 1")).toBeVisible();
  await expect(page.getByText("Revision: 2")).toBeVisible();
  await expect(page.getByText("Date: Year 1, Month 2")).toBeVisible();

  await page.getByRole("tab", { name: "Chronicle (4)" }).click();
  await expect(
    page.getByRole("heading", { name: "Chronicle (4)" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Ruler", exact: true }).click();
  await page.getByRole("tab", { name: "Settlement" }).click();
  await page.getByRole("button", { name: "Reedhaven" }).click();
  await expect(page.getByText(/FOG OF WAR — Enemy population/i)).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: worldName })).toBeVisible();
  await expect(page.getByText("Tick: 1")).toBeVisible();
  await expect(page.getByText("Revision: 2")).toBeVisible();

  await page.getByRole("tab", { name: "Diplomacy & War" }).click();
  await page.getByRole("button", { name: "Show 3D Tactical View" }).click();
  await expect(
    page.getByRole("img", { name: "Three.js 3D tactical battle view" }),
  ).toBeVisible();
});
