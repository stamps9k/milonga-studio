import { test, expect, openEditor, addFigure, menu } from "./fixtures.mts";
import { mockYouTube } from "./youtube.mts";
import type { Page } from "@playwright/test";

async function openSong(page: Page, url = "https://youtu.be/M7lc1UVf-VE?t=42") {
  await menu(page, "Music", "Open Song…");
  const dialog = page.getByRole("dialog", { name: "Open Song", exact: true });
  await dialog.getByLabel("YouTube link").fill(url);
  await dialog.getByRole("button", { name: "Open Song", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(
          window.youtubeTest?.player &&
          window.youtubeTest.player.iframe ===
            document.querySelector(".music-panel iframe"),
        ),
      ),
    )
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  // Install before the app starts any timers, then freeze time after setup.
  // Tests advance the 500 ms threshold exactly, without wall-clock sleeps.
  await page.clock.install({ time: new Date("2026-12-10T00:00:00Z") });
  await openEditor(page);
  await addFigure(page);
  await page.clock.pauseAt(new Date("2026-12-10T01:00:00Z"));
});

test("slow loading waits 500 ms, retains its label and delay when Play is queued, and clears on ready", async ({
  page,
}) => {
  await mockYouTube(page, true);
  await openSong(page);
  const feedback = page.locator(".music-playback-feedback");
  await page.clock.runFor(499);
  await expect(feedback).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(feedback.getByRole("status")).toHaveText("Loading music…");
  await page.getByTitle("Play", { exact: true }).click();
  // Queuing Play does not change the loading phase or restart its delay.
  await expect(feedback.getByRole("status")).toHaveText("Loading music…");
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
  await expect(feedback.getByRole("status")).toHaveText("Loading music…");
  await page.evaluate(() => window.youtubeTest.player.ready());
  await expect(feedback).toHaveCount(0);
});

test("ready players show starting feedback and retain the delay when buffering begins", async ({
  page,
}) => {
  await mockYouTube(page, true);
  await openSong(page);
  await page.evaluate(() => {
    window.youtubeTest.player.ready();
    // Hold playback acknowledgement after the player itself is ready.
    Object.assign(window.youtubeTest.player, {
      playVideo: () => window.youtubeTest.commands.push("play"),
    });
  });
  const feedback = page.locator(".music-playback-feedback");
  await page.getByTitle("Play", { exact: true }).click();
  await page.clock.runFor(300);
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  await page.clock.runFor(199);
  await expect(feedback).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(feedback.getByRole("status")).toHaveText("Buffering music…");
  await page.evaluate(() => window.youtubeTest.player.emit(1));
  await expect(feedback).toHaveCount(0);
  await page.getByTitle("Pause", { exact: true }).click();
  await page.getByTitle("Play", { exact: true }).click();
  await page.clock.runFor(500);
  await expect(feedback.getByRole("status")).toHaveText("Starting music…");
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  await expect(feedback.getByRole("status")).toHaveText("Buffering music…");
  await page.evaluate(() => window.youtubeTest.player.emit(1));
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
  await expect(feedback.getByRole("status")).toHaveText("Buffering music…");
  await page.evaluate(() => window.youtubeTest.player.emit(1));
  await expect(feedback).toHaveCount(0);
});

test("cancelling an initial load removes the player and ignores late callbacks", async ({
  page,
}) => {
  await mockYouTube(page, true);
  const scrubber = page.locator(".form-range");
  await scrubber.fill("1");
  await openSong(page);
  await page.evaluate(() => {
    const cancelled = window.youtubeTest.player;
    window.setTimeout(() => {
      cancelled.ready();
      cancelled.emit(1);
      cancelled.fail();
    }, 1000);
  });
  await page.getByTitle("Play", { exact: true }).click();
  await page.clock.runFor(500);
  await page
    .locator(".music-playback-feedback")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(page.locator(".music-playback-feedback")).toHaveCount(0);
  await expect(page.locator(".music-panel iframe")).toHaveCount(0);
  await expect(page.locator(".music-panel")).not.toHaveAttribute("open");
  await expect(scrubber).toHaveValue("1");
  await page.clock.runFor(16000);
  await expect(page.locator(".music-panel [role=status]")).toHaveCount(0);
  await expect(page.locator(".music-playback-feedback")).toHaveCount(0);
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.youtubeTest.commands)).toEqual([
    "destroy",
  ]);
  await menu(page, "Music", "Open Song…");
  const dialog = page.getByRole("dialog", { name: "Open Song", exact: true });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Music", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Close Song", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Music", exact: true }).click();
  // Metronome-only transport works again after the request is undone.
  await page.getByTitle("Play", { exact: true }).click();
  await page.clock.runFor(250);
  await expect
    .poll(async () => Number(await scrubber.inputValue()))
    .toBeGreaterThan(1);
});

test("cancelling before the API arrives restores local playback and the open empty panel", async ({
  page,
}) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("https://www.youtube.com/iframe_api", async (route) => {
    await held;
    await route.abort();
  });
  await page.route("https://www.youtube.com/embed/**", (route) =>
    route.fulfill({ body: "Song" }),
  );
  await page.locator(".music-panel summary").click();
  await page.getByTitle("Play", { exact: true }).click();
  await page.clock.runFor(100);
  const before = await page.locator(".form-range").inputValue();
  await menu(page, "Music", "Open Song…");
  const dialog = page.getByRole("dialog", { name: "Open Song", exact: true });
  await dialog
    .getByLabel("YouTube link")
    .fill("https://youtu.be/M7lc1UVf-VE?t=42");
  await dialog.getByRole("button", { name: "Open Song", exact: true }).click();
  await page.clock.runFor(500);
  await page
    .locator(".music-playback-feedback")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  release();
  await expect(page.locator(".music-panel")).toHaveAttribute("open");
  await expect(page.locator(".music-panel iframe")).toHaveCount(0);
  await expect(page.locator(".form-range")).toHaveValue(before);
  await expect(page.getByTitle("Pause", { exact: true })).toBeVisible();
  await page.clock.runFor(100);
  await expect
    .poll(async () => Number(await page.locator(".form-range").inputValue()))
    .toBeGreaterThan(Number(before));
  await expect(page.locator(".music-panel [role=status]")).toHaveCount(0);
});

test("cancelling a replacement restores the previous paused song and position", async ({
  page,
}) => {
  await mockYouTube(page, true);
  await openSong(page);
  await page.evaluate(() => window.youtubeTest.player.ready());
  await page.locator(".form-range").fill("1.25");
  await openSong(page, "https://youtu.be/dQw4w9WgXcQ?t=10");
  await page.evaluate(() => {
    const cancelled = window.youtubeTest.player;
    window.setTimeout(() => {
      cancelled.ready();
      cancelled.emit(1);
      cancelled.fail();
    }, 1000);
  });
  await page.clock.runFor(500);
  const cancel = page
    .locator(".music-playback-feedback")
    .getByRole("button", { name: "Cancel", exact: true });
  await cancel.focus();
  await cancel.press("Enter");
  await expect(page.locator(".music-panel iframe")).toHaveAttribute(
    "src",
    /M7lc1UVf-VE/,
  );
  await page.evaluate(() => window.youtubeTest.player.ready());
  await expect(page.locator(".music-playback-feedback")).toHaveCount(0);
  await expect(page.locator(".form-range")).toHaveValue("1.25");
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  await page.clock.runFor(16000);
  await expect(page.locator(".music-panel [role=status]")).toHaveCount(0);
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.youtubeTest.commands.at(-1))).toBe(
    "cue:43.25",
  );
});

test("cancelling a replacement resumes previously playing music at its saved beat", async ({
  page,
}) => {
  await mockYouTube(page, true);
  await openSong(page);
  await page.evaluate(() => {
    window.youtubeTest.player.ready();
    window.youtubeTest.player.rate = 0;
  });
  await page.getByTitle("Play", { exact: true }).click();
  await page.evaluate(() => window.youtubeTest.player.setTime(43));
  await page.clock.runFor(100);
  await expect(page.locator(".form-range")).toHaveValue("1");
  await openSong(page, "https://youtu.be/dQw4w9WgXcQ?t=10");
  await page.clock.runFor(500);
  await page
    .locator(".music-playback-feedback")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(page.locator(".music-panel iframe")).toHaveAttribute(
    "src",
    /M7lc1UVf-VE/,
  );
  await page.evaluate(() => {
    window.youtubeTest.player.rate = 0;
    window.youtubeTest.player.ready();
  });
  await expect(page.getByTitle("Pause", { exact: true })).toBeVisible();
  await expect(page.locator(".form-range")).toHaveValue("1");
  expect(await page.evaluate(() => window.youtubeTest.commands.at(-1))).toBe(
    "play",
  );
  expect(await page.evaluate(() => window.youtubeTest.commands)).toContain(
    "seek:43",
  );
});

for (const action of ["pause", "seek", "play"] as const) {
  test(`${action} during song restoration overrides the saved playback intent`, async ({
    page,
  }) => {
    await mockYouTube(page, true);
    await openSong(page);
    await page.evaluate(() => {
      window.youtubeTest.player.rate = 0;
      window.youtubeTest.player.ready();
    });
    const scrubber = page.locator(".form-range");
    await scrubber.fill("1");
    if (action !== "play")
      await page.getByTitle("Play", { exact: true }).click();
    await openSong(page, "https://youtu.be/dQw4w9WgXcQ?t=10");
    await page.clock.runFor(500);
    await page
      .locator(".music-playback-feedback")
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await expect(page.locator(".music-panel iframe")).toHaveAttribute(
      "src",
      /M7lc1UVf-VE/,
    );
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            window.youtubeTest.player.iframe ===
            document.querySelector(".music-panel iframe"),
        ),
      )
      .toBe(true);
    const commandsBeforeReady = await page.evaluate(
      () => window.youtubeTest.commands.length,
    );
    if (action === "seek") await scrubber.fill("0.5");
    else
      await page
        .getByTitle(action === "pause" ? "Pause" : "Play", { exact: true })
        .click();
    await page.evaluate(() => {
      window.youtubeTest.player.rate = 0;
      window.youtubeTest.player.ready();
    });
    await page.clock.runFor(100);
    await expect(scrubber).toHaveValue(action === "seek" ? "0.5" : "1");
    await expect(
      page.getByTitle(action === "play" ? "Pause" : "Play", { exact: true }),
    ).toBeVisible();
    const commands = await page.evaluate(
      (start) => window.youtubeTest.commands.slice(start),
      commandsBeforeReady,
    );
    if (action === "play") {
      expect(commands).toContain("seek:43");
      expect(commands).toContain("play");
    } else {
      expect(commands).toEqual([action === "seek" ? "cue:42.5" : "cue:43"]);
    }
    await expect(page.locator(".music-playback-feedback")).toHaveCount(0);
  });
}

test("buffering events while paused do not show playback feedback", async ({
  page,
}) => {
  await mockYouTube(page);
  await openSong(page);
  const feedback = page.locator(".music-playback-feedback");
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  await page.clock.runFor(600);
  await expect(feedback).toHaveCount(0);
  await page.getByTitle("Play", { exact: true }).click();
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  await page.clock.runFor(500);
  await expect(feedback.getByRole("status")).toHaveText("Buffering music…");
  await page.getByTitle("Pause", { exact: true }).click();
  // A late buffering event from the pause must not reopen the overlay.
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  await page.clock.runFor(600);
  await expect(feedback).toHaveCount(0);
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
});

test("scrubbing and transport changes retain loading feedback until readiness", async ({
  page,
}) => {
  await mockYouTube(page, true);
  await openSong(page);
  const feedback = page.locator(".music-playback-feedback");
  await page.clock.runFor(500);
  await expect(feedback.getByRole("status")).toHaveText("Loading music…");
  await page.locator(".form-range").fill("1.25");
  await expect(feedback.getByRole("status")).toHaveText("Loading music…");
  await page.getByTitle("Play", { exact: true }).click();
  await expect(feedback.getByRole("status")).toHaveText("Loading music…");
  await page.getByTitle("Pause", { exact: true }).click();
  await expect(feedback.getByRole("status")).toHaveText("Loading music…");
  await page.evaluate(() => window.youtubeTest.player.ready());
  await expect(feedback).toHaveCount(0);
  await expect(page.locator(".form-range")).toHaveValue("1.25");
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.youtubeTest.commands.at(-1))).toBe(
    "cue:43.25",
  );
});

test("cancelling buffering pauses at the current beat and allows reopening", async ({
  page,
}) => {
  await mockYouTube(page);
  await openSong(page);
  await page.evaluate(() => {
    window.youtubeTest.player.rate = 0;
  });
  await page.getByTitle("Play", { exact: true }).click();
  await page.evaluate(() => window.youtubeTest.player.setTime(43));
  await page.clock.runFor(100);
  await page.evaluate(() => window.youtubeTest.player.emit(3));
  await page.clock.runFor(500);
  await page
    .locator(".music-playback-feedback")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();
  await expect(page.locator(".music-playback-feedback")).toHaveCount(0);
  await expect(page.locator(".music-panel iframe")).toHaveCount(0);
  await expect(page.locator(".music-panel")).not.toHaveAttribute("open");
  await expect(page.locator(".form-range")).toHaveValue("1");
  await expect(page.getByTitle("Play", { exact: true })).toBeVisible();
  await page.getByTitle("Play", { exact: true }).click();
  await expect(page.locator(".music-panel iframe")).toHaveAttribute(
    "src",
    /M7lc1UVf-VE/,
  );
  await expect(page.getByTitle("Pause", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.youtubeTest.commands)).toContain(
    "seek:43",
  );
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
  await expect(feedback.getByRole("status")).toHaveText("Buffering music…");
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
  await expect(feedback.getByRole("status")).toHaveText("Buffering music…");
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(feedback.getByRole("status")).toHaveText("Buffering music…");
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
