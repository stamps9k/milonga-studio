import { test, expect, openEditor, addFigure, menu } from "./fixtures.mts";
import { mockYouTube } from "./youtube.mts";
import type { Page } from "@playwright/test";

async function openSong(page: Page) {
  await menu(page, "Music", "Open Song…");
  const dialog = page.getByRole("dialog", { name: "Open Song", exact: true });
  await dialog
    .getByLabel("YouTube link")
    .fill("https://youtu.be/M7lc1UVf-VE?t=42");
  await dialog.getByRole("button", { name: "Open Song", exact: true }).click();
  await page.waitForFunction(() => Boolean(window.youtubeTest?.player));
}

test.beforeEach(async ({ page }) => {
  // Install before the app starts any timers, then freeze time after setup.
  // Tests advance the 500 ms threshold exactly, without wall-clock sleeps.
  await page.clock.install({ time: new Date("2026-12-10T00:00:00Z") });
  await openEditor(page);
  await addFigure(page);
  await page.clock.pauseAt(new Date("2026-12-10T01:00:00Z"));
});

test("slow loading waits 500 ms, keeps the delay across status changes and clears on ready", async ({
  page,
}) => {
  await mockYouTube(page, true);
  await openSong(page);
  const feedback = page.locator(".music-playback-feedback");
  await page.clock.runFor(499);
  await expect(feedback).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(feedback).toHaveText("Loading music…");
  await page.getByTitle("Play", { exact: true }).click();
  // Loading -> starting is still one uninterrupted wait, with no flicker.
  await expect(feedback).toHaveText("Starting music…");
  await page.evaluate(() => window.youtubeTest.player.ready());
  await expect(feedback).toHaveCount(0);
  await page.clock.runFor(100);
  await expect(feedback).toHaveCount(0);

  await menu(page, "Music", "Close Song");
  await openSong(page);
  await page.clock.runFor(300);
  await page.getByTitle("Play", { exact: true }).click();
  await page.clock.runFor(199);
  await expect(feedback).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(feedback).toHaveText("Starting music…");
  await page.evaluate(() => window.youtubeTest.player.ready());
  await expect(feedback).toHaveCount(0);
});

test("quick loading and brief repeated buffering never flash the overlay", async ({
  page,
}) => {
  await mockYouTube(page, true);
  await openSong(page);
  const feedback = page.locator(".music-playback-feedback");
  await page.clock.runFor(300);
  await page.evaluate(() => window.youtubeTest.player.ready());
  await page.clock.runFor(600);
  await expect(feedback).toHaveCount(0);
  await page.getByTitle("Play", { exact: true }).click();
  for (let count = 0; count < 4; count++) {
    await page.evaluate(() => window.youtubeTest.player.emit(3));
    await page.clock.runFor(200);
    await expect(feedback).toHaveCount(0);
    await page.evaluate(() => window.youtubeTest.player.emit(1));
    await page.clock.runFor(100);
    await expect(feedback).toHaveCount(0);
  }
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  await page.clock.runFor(499);
  await expect(feedback).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(feedback).toHaveText("Buffering music…");
  await page.evaluate(() => window.youtubeTest.player.emit(1));
  await expect(feedback).toHaveCount(0);
});

test("buffering feedback is non-blocking in both views and clears on pause, close and error", async ({
  page,
}) => {
  await mockYouTube(page);
  await openSong(page);
  await page.getByTitle("Play", { exact: true }).click();
  const feedback = page.locator(".music-playback-feedback");
  const before = await page.locator(".dance-view-card").boundingBox();
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  await page.clock.runFor(500);
  await expect(feedback).toHaveText("Buffering music…");
  expect(await page.locator(".dance-view-card").boundingBox()).toEqual(before);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await feedback
      .locator(".spinner-border")
      .evaluate((element) => getComputedStyle(element).animationName),
  ).toBe("none");
  expect(
    await feedback.evaluate(
      (element) => getComputedStyle(element).pointerEvents,
    ),
  ).toBe("none");
  const box = (await feedback.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(before!.x);
  expect(box.x + box.width).toBeLessThanOrEqual(before!.x + before!.width);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(feedback).toHaveText("Buffering music…");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(feedback).toHaveText("Buffering music…");
  await page.getByTitle("Pause", { exact: true }).click();
  await expect(feedback).toHaveCount(0);
  await page.clock.runFor(600);
  await expect(feedback).toHaveCount(0);

  await page.getByTitle("Play", { exact: true }).click();
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  await page.clock.runFor(500);
  await expect(feedback).toBeVisible();
  await page.evaluate(() => window.youtubeTest.player.fail());
  await expect(feedback).toHaveCount(0);
  await expect(page.locator(".music-panel [role=status]")).toContainText(
    "couldn’t play",
  );

  await page.getByTitle("Play", { exact: true }).click();
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  await page.clock.runFor(200);
  await menu(page, "Music", "Close Song");
  await page.clock.runFor(600);
  await expect(feedback).toHaveCount(0);
  await expect(page.locator(".music-panel iframe")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
});
