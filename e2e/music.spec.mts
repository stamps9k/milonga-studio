import { test, expect, openEditor, menu } from "./fixtures.mts";
import { mockYouTube } from "./youtube.mts";
import type { Page } from "@playwright/test";

async function openSong(page: Page) {
  await menu(page, "Music", "Open Song…");
  const dialog = page.getByRole("dialog", { name: "Open Song", exact: true });
  await dialog
    .getByLabel("YouTube link")
    .fill("https://youtu.be/M7lc1UVf-VE?t=42");
  await dialog.getByRole("button", { name: "Open Song", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await openEditor(page);
  // Playback needs a routine, not the catalogue's asynchronous fit filtering.
  await menu(page, "Open", "Argentine Tango Routine 1");
  await expect(page.locator(".dance-document")).toContainText(
    "Argentine Tango Routine 1",
  );
  await page.getByLabel("Tempo in beats per minute").fill("60");
  await page.getByLabel("Tempo in beats per minute").press("Enter");
});

test("dance transport waits for YouTube and follows its clock, buffering, seeks and replay", async ({
  page,
}) => {
  await mockYouTube(page, true);
  await openSong(page);
  await page.waitForFunction(() => Boolean(window.youtubeTest?.player));
  expect(await page.evaluate(() => window.youtubeTest.commands)).toEqual([]);
  await page.getByTitle("Play", { exact: true }).click();
  const scrubber = page.locator(".form-range");
  await expect(scrubber).toHaveValue("0");
  expect(await page.evaluate(() => window.youtubeTest.commands)).toEqual([]);
  await page.evaluate(() => window.youtubeTest.player.ready());
  await expect
    .poll(() => page.evaluate(() => window.youtubeTest.commands))
    .toContain("seek:42");
  await expect(page.getByTitle("Pause", { exact: true })).toBeVisible();
  await page.evaluate(() => window.youtubeTest.player.setTime(44));
  await expect
    .poll(async () => Number(await scrubber.inputValue()))
    .toBeGreaterThanOrEqual(2);
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  const buffered = await scrubber.inputValue();
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(scrubber).toHaveValue(buffered);
  await page.evaluate(() => window.youtubeTest.player.emit(1));
  await page.getByTitle("Pause", { exact: true }).click();
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  const playsBeforeSeek = await page.evaluate(
    () =>
      window.youtubeTest.commands.filter((command) => command === "play")
        .length,
  );
  await scrubber.fill("1");
  await expect
    .poll(() => page.evaluate(() => window.youtubeTest.commands))
    .toContain("cue:43");
  await expect(scrubber).toHaveValue("1");
  expect(
    await page.evaluate(
      () =>
        window.youtubeTest.commands.filter((command) => command === "play")
          .length,
    ),
  ).toBe(playsBeforeSeek);
  await page.getByTitle("Play", { exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.youtubeTest.commands))
    .toContain("seek:43");

  // Direct clicks/pauses in the unmodified video are reflected by the dance.
  await page.evaluate(() => window.youtubeTest.player.emit(2));
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  await page.evaluate(() => window.youtubeTest.player.emit(1));
  await expect(page.getByTitle("Pause", { exact: true })).toBeVisible();
  const end = Number(await scrubber.getAttribute("max"));
  await page.evaluate(
    (seconds) => window.youtubeTest.player.setTime(seconds),
    42 + end,
  );
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  await expect(scrubber).toHaveValue(String(end));
  expect(await page.evaluate(() => window.youtubeTest.commands.at(-1))).toBe(
    "pause",
  );
  await page.getByTitle("Play", { exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.youtubeTest.commands.filter((command) => command === "seek:42")
            .length,
      ),
    )
    .toBe(2);
  await expect
    .poll(async () => Number(await scrubber.inputValue()))
    .toBeLessThan(1);
  await page.evaluate(() => {
    window.youtubeTest.player.duration = 42.75;
  });
  await page.evaluate(() => window.youtubeTest.player.emit(0));
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.youtubeTest.commands.filter((command) => command === "seek:42")
            .length,
      ),
    )
    .toBe(3);
  await expect(page.getByTitle("Pause", { exact: true })).toBeVisible();
  await expect
    .poll(async () => Number(await scrubber.inputValue()))
    .toBeGreaterThanOrEqual(0.75);
  // Every natural song end repeats, rather than only the first one.
  await page.evaluate(() => window.youtubeTest.player.emit(0));
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.youtubeTest.commands.filter((command) => command === "seek:42")
            .length,
      ),
    )
    .toBe(4);
  await expect
    .poll(async () => Number(await scrubber.inputValue()))
    .toBeGreaterThanOrEqual(1.5);
  await page.getByTitle("Pause", { exact: true }).click();
  // A late ended event after an explicit pause must not restart playback.
  await page.evaluate(() => window.youtubeTest.player.emit(0));
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        window.youtubeTest.commands.filter((command) => command === "seek:42")
          .length,
    ),
  ).toBe(4);
});

test("song loops carry dance progress through pause, scrubbing and the routine end", async ({
  page,
}) => {
  await mockYouTube(page);
  await openSong(page);
  await page.waitForFunction(() => Boolean(window.youtubeTest?.player));
  await page.evaluate(() => {
    window.youtubeTest.player.duration = 43;
    window.youtubeTest.player.rate = 0;
  });
  const scrubber = page.locator(".form-range");
  await page.getByTitle("Play", { exact: true }).click();
  await page.evaluate(() => window.youtubeTest.player.emit(0));
  await expect
    .poll(async () => Number(await scrubber.inputValue()))
    .toBeGreaterThanOrEqual(1);
  await page.getByTitle("Pause", { exact: true }).click();
  const pausedBeat = Number(await scrubber.inputValue());
  await page.getByTitle("Play", { exact: true }).click();
  const expectedResume = 42 + (pausedBeat % 1);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const command = window.youtubeTest.commands
          .filter((command) => command.startsWith("seek:"))
          .at(-1)!;
        return Number(command.slice(5));
      }),
    )
    .toBeCloseTo(expectedResume, 5);

  // The cached song duration still maps a seek correctly while YouTube's
  // metadata is temporarily unavailable after cueing/reopening a video.
  await page.evaluate(() => {
    window.youtubeTest.player.duration = 0;
  });
  await scrubber.fill("2.5");
  await expect
    .poll(() => page.evaluate(() => window.youtubeTest.commands))
    .toContain("cue:42.5");
  await expect(scrubber).toHaveValue("2.5");
  await page.evaluate(() => {
    window.youtubeTest.player.duration = 43;
  });
  await page.getByTitle("Play", { exact: true }).click();
  await page.evaluate(() => window.youtubeTest.player.setTime(42.75));
  await expect
    .poll(async () => Number(await scrubber.inputValue()))
    .toBeGreaterThanOrEqual(2.75);
  await page.evaluate(() => window.youtubeTest.player.emit(0));
  await expect
    .poll(async () => Number(await scrubber.inputValue()))
    .toBeGreaterThanOrEqual(3);
  const routineEnd = Number(await scrubber.getAttribute("max"));
  for (let nextBeat = 4; nextBeat < routineEnd; nextBeat++) {
    await page.evaluate(() => window.youtubeTest.player.emit(0));
    await expect(scrubber).toHaveValue(String(nextBeat));
    await expect(page.getByTitle("Pause", { exact: true })).toBeVisible();
  }
  const repeatsBeforeEnd = await page.evaluate(
    () =>
      window.youtubeTest.commands.filter((command) => command === "seek:42")
        .length,
  );
  await page.evaluate(() => window.youtubeTest.player.emit(0));
  await expect(scrubber).toHaveValue(
    (await scrubber.getAttribute("max")) as string,
  );
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.youtubeTest.commands.at(-1))).toBe(
    "pause",
  );
  expect(
    await page.evaluate(
      () =>
        window.youtubeTest.commands.filter((command) => command === "seek:42")
          .length,
    ),
  ).toBe(repeatsBeforeEnd);

  await page.getByTitle("Play", { exact: true }).click();
  await page.evaluate(() => window.youtubeTest.player.setTime(42.25));
  await expect
    .poll(async () => Number(await scrubber.inputValue()))
    .toBeGreaterThanOrEqual(0.25);
  await expect
    .poll(async () => Number(await scrubber.inputValue()))
    .toBeLessThan(1);
});

test("collapsing, closing, blocked playback and video errors stop the dance", async ({
  page,
}) => {
  await mockYouTube(page);
  await openSong(page);
  await page.waitForFunction(() => Boolean(window.youtubeTest?.player));
  await page.getByTitle("Play", { exact: true }).click();
  await expect
    .poll(async () => Number(await page.locator(".form-range").inputValue()))
    .toBeGreaterThan(0);
  await page.locator(".music-panel summary").click();
  await expect(page.locator(".music-panel iframe")).toHaveCount(0);
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  await page.getByTitle("Play", { exact: true }).click();
  await expect(page.locator(".music-panel iframe")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.youtubeTest.commands.filter((command) => command === "play")
            .length,
      ),
    )
    .toBeGreaterThan(1);
  await page.evaluate(() => window.youtubeTest.player.fail());
  await expect(page.locator(".music-panel [role=status]")).toContainText(
    "couldn’t play",
  );
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.youtubeTest.player.block = true;
  });
  await page.getByTitle("Play", { exact: true }).click();
  await expect(page.locator(".music-panel [role=status]")).toContainText(
    "browser blocked playback",
  );
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.youtubeTest.player.block = false;
  });
  await page.getByTitle("Play", { exact: true }).click();
  await expect(page.getByTitle("Pause", { exact: true })).toBeVisible();
  await menu(page, "Music", "Close Song");
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  await expect(page.locator(".music-panel")).not.toHaveAttribute("open");
  await expect(page.locator(".music-panel iframe")).toHaveCount(0);
  // Local metronome-only playback still works after removing the music source.
  await page.getByTitle("Play", { exact: true }).click();
  await expect(page.getByTitle("Pause", { exact: true })).toBeVisible();
});

test("a failed YouTube API download can be retried by reopening the song", async ({
  page,
}) => {
  await page.route("https://www.youtube.com/embed/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "Song" }),
  );
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.abort(),
  );
  await openSong(page);
  await expect(page.locator(".music-panel [role=status]")).toContainText(
    "Couldn’t load YouTube",
  );
  await menu(page, "Music", "Close Song");
  await page.unroute("https://www.youtube.com/iframe_api");
  await mockYouTube(page);
  await openSong(page);
  await page.getByTitle("Play", { exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.youtubeTest?.commands))
    .toContain("play");
});
