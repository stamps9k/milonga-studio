import { readFile } from "node:fs/promises";
import {
  test,
  expect,
  openEditor,
  library,
  addFigure,
  menu,
  save,
  deferred,
  figureButton,
} from "./fixtures.mts";
import type { Figure, FigureSummary } from "../src/libs/dance/step.mts";
import { mockYouTube } from "./youtube.mts";

test.beforeEach(async ({ page }) => {
  await openEditor(page);
});

test("rapid selections preserve click order, duplicates and pending loading", async ({
  page,
  request,
}) => {
  const { message: summaries } = (await (
    await request.get("/api/figures")
  ).json()) as { message: FigureSummary[] };
  const names = ["Walking Step and Collect", "Side Step and Collect"];
  const figures = await Promise.all(
    names.map(async (name) => {
      const id = summaries.find((item) => item.name === name)!.id;
      return (
        (await (await request.get(`/api/figures/${id}`)).json()) as {
          message: Figure;
        }
      ).message;
    }),
  );
  const gates = [deferred(), deferred(), deferred()];
  const requests: string[] = [];
  // The catalogue prefetches details. Finish those real requests before
  // intercepting only subsequent user additions.
  await library(page, "Collect");
  await expect(page.locator(".figure-library .style-toggle")).not.toHaveCount(
    0,
  );
  // A first completed add also makes the sequence's fit indicators available.
  await addFigure(page, names[0]);
  const panel = await library(page, "Collect");
  await page.route(/\/api\/figures\/\d+$/, async (route) => {
    const index = requests.length;
    requests.push(route.request().url().split("/").at(-1)!);
    await gates[index].promise;
    const selected = figures.find((figure) =>
      route.request().url().endsWith(`/${figure.id}`),
    )!;
    await route.fulfill({ json: { success: true, message: selected } });
  });
  for (const name of [names[0], names[1], names[0]]) {
    await figureButton(panel, name).click();
  }
  await expect.poll(() => requests).toEqual([figures[0].id]);
  // Make B ready before A. A concurrent implementation would append B first.
  gates[1].resolve();
  gates[0].resolve();
  await expect(page.locator(".seq-item")).toHaveCount(3);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeDisabled();
  await expect(page.locator(".sequence-strip")).toContainText("Adding…");
  gates[2].resolve();
  await expect(page.locator(".seq-item")).toHaveCount(4);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await expect(page.locator(".seq-chip-name")).toHaveText([
    names[0],
    names[0],
    names[1],
    names[0],
  ]);
  await expect
    .poll(() => requests)
    .toEqual([figures[0].id, figures[1].id, figures[0].id]);
  await page.unroute(/\/api\/figures\/\d+$/);
});

test("failed additions recover and removals during a fetch are respected", async ({
  page,
}) => {
  await addFigure(page);
  const panel = await library(page, "Side Step and Collect");
  await page.route(/\/api\/figures\/\d+$/, (route) =>
    route.fulfill({
      status: 503,
      json: { success: false, error: "Figure temporarily unavailable" },
    }),
  );
  await figureButton(panel, "Side Step and Collect").click();
  await expect(page.locator(".sequence-panel")).toContainText(
    "Figure temporarily unavailable",
  );
  await expect(page.locator(".seq-item")).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Save", exact: true }),
  ).toBeEnabled();
  await page.unroute(/\/api\/figures\/\d+$/);
  const gate = deferred();
  const started = deferred();
  await page.route(/\/api\/figures\/\d+$/, async (route) => {
    started.resolve();
    await gate.promise;
    await route.continue();
  });
  await figureButton(panel, "Side Step and Collect").click();
  await started.promise;
  // Use the full-sequence dialog: it exposes removal on desktop and touch.
  await page.getByRole("button", { name: "View full sequence" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", {
      name: "Remove Walking Step and Collect from the sequence",
    })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(page.locator(".seq-item")).toHaveCount(0);
  gate.resolve();
  await expect(page.locator(".seq-chip-name")).toHaveText([
    "Side Step and Collect",
  ]);
  await expect(page.locator(".sequence-panel")).not.toContainText(
    "Figure temporarily unavailable",
  );
});

test("local saves survive reload, reopen independently and support Save As", async ({
  page,
}) => {
  await addFigure(page);
  await save(page, "Original practice");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator(".seq-item")).toHaveCount(0);
  await menu(page, "Open", /^Original practice/);
  await expect(page.locator(".seq-item")).toHaveCount(1);
  await menu(page, "File", "Save As…");
  await page
    .getByRole("dialog")
    .getByLabel("Dance name", { exact: true })
    .fill("Practice copy");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save As", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await addFigure(page, "Side Step and Collect");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await menu(page, "Open", /^Original practice/);
  await expect(page.locator(".seq-item")).toHaveCount(1);
  await menu(page, "Open", /^Practice copy/);
  await expect(page.locator(".seq-item")).toHaveCount(2);
  await menu(page, "File", "Manage local dances…");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete Practice copy", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Delete local save", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toContainText("Practice copy");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Done", exact: true })
    .click();
  await expect(page.locator(".seq-item")).toHaveCount(2);
});

test("the status reads saved after saving waltz figures, and unsaved after an edit; the save toast dismisses itself", async ({
  page,
}) => {
  const status = page.locator(".app-toolbar .badge[role='status']");
  await addFigure(page, "Whisk");
  await addFigure(page, "Promenade Chassé");
  await expect(status).toHaveText("Unsaved changes");
  await save(page, "Whisk practice");
  await expect(status).toHaveText("Saved locally");
  // The confirmation toast fades and dismisses itself after 5 s.
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Saved on this browser.");
  await expect(toast).toBeHidden({ timeout: 8000 });
  await addFigure(page, "Open Natural Turn");
  await expect(status).toHaveText("Unsaved changes");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(status).toHaveText("Saved locally");
});

test("unsaved changes can cancel or confirm replacing the editor", async ({
  page,
}) => {
  await addFigure(page);
  await menu(page, "File", "New dance");
  let dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Discard unsaved changes?");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".seq-item")).toHaveCount(1);
  await menu(page, "File", "New dance");
  dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Discard changes", exact: true })
    .click();
  await expect(page.locator(".seq-item")).toHaveCount(0);
  await expect(page.getByTitle("Play", { exact: true })).toBeDisabled();
});

test("JSON download round-trips and invalid imports preserve the editor", async ({
  page,
}) => {
  await addFigure(page);
  await save(page, "Portable practice");
  const downloaded = page.waitForEvent("download");
  await menu(page, "Share", "Export JSON");
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe("portable-practice.json");
  const bytes = await readFile((await download.path())!);
  const snapshot = JSON.parse(bytes.toString());
  expect(snapshot.name).toBe("Portable practice");
  expect(snapshot.sequence.entries).toHaveLength(1);
  await menu(page, "File", "New dance");
  await page.getByLabel("Import dance JSON").setInputFiles({
    name: "practice.json",
    mimeType: "application/json",
    buffer: bytes,
  });
  await expect(page.locator(".dance-document")).toContainText(
    "Portable practice",
  );
  await expect(page.locator(".seq-item")).toHaveCount(1);
  await page.getByLabel("Import dance JSON").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"schemaVersion":999}'),
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.locator(".dance-document")).toContainText(
    "Portable practice",
  );
  await expect(page.locator(".seq-item")).toHaveCount(1);
});

test("share links preload a working copy and malformed links recover", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await addFigure(page);
  await menu(page, "Share", "Copy share link");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("?dance=1.");
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const recipient = await context.newPage();
  await recipient.goto(link, { waitUntil: "domcontentloaded" });
  await expect(recipient.locator(".seq-chip-name")).toHaveText([
    "Walking Step and Collect",
  ]);
  await expect(recipient.locator(".dance-document")).toContainText(
    "Working copy",
  );
  await recipient
    .locator(".app-toolbar")
    .getByRole("button", { name: "Open", exact: true })
    .click();
  await expect(recipient.locator(".dropdown-menu.show")).toContainText(
    "No local saves yet",
  );
  await recipient.goto("/?dance=1.invalid", { waitUntil: "domcontentloaded" });
  await expect(recipient.getByRole("alert")).toContainText(
    "You can open a preset",
  );
  await expect(recipient.locator(".seq-item")).toHaveCount(0);
  await recipient.close();
});

test("playback, seek, tempo and metronome controls remain usable", async ({
  page,
}) => {
  await addFigure(page);
  await page.getByTitle("Play", { exact: true }).click();
  await expect(page.getByTitle("Pause", { exact: true })).toBeVisible();
  await expect(page.locator(".timeline-time")).not.toContainText("0.0 /");
  await page.getByTitle("Pause", { exact: true }).click();
  const scrubber = page.locator(".form-range");
  await scrubber.fill("0.5");
  await expect(page.locator(".timeline-time")).toContainText("0.5 /");
  const bpm = page.getByLabel("Tempo in beats per minute");
  await bpm.fill("80");
  await bpm.press("Enter");
  await page.getByTitle("1 BPM faster").click();
  await expect(bpm).toHaveValue("81");
  await page.getByRole("switch", { name: "Metronome", exact: true }).check();
  await page.getByLabel("Metronome clicks").selectOption("half beat");
  await expect(page.getByLabel("Metronome clicks")).toHaveValue("half beat");
  await expect(
    page.getByRole("switch", { name: "Metronome", exact: true }),
  ).toBeChecked();
  await page.getByRole("switch", { name: "Metronome", exact: true }).uncheck();
});

test("the sequence strip highlights the figure playing now and jumps to a clicked figure", async ({
  page,
}) => {
  await addFigure(page);
  await addFigure(page);
  const chips = page.locator(".seq-chip");
  await expect(chips).toHaveCount(2);
  await expect(chips.nth(0)).toHaveAttribute("aria-current", "step");
  await expect(chips.nth(1)).not.toHaveAttribute("aria-current", "step");
  // The same figure twice: seeking into the second copy moves the
  // highlight to the second chip only.
  await page.locator(".timeline-segment").nth(1).click();
  await expect(chips.nth(1)).toHaveAttribute("aria-current", "step");
  await expect(chips.nth(0)).not.toHaveAttribute("aria-current", "step");
  // Clicking a chip jumps to the start of its figure.
  const time = await page.locator(".timeline-time").textContent();
  const total = time!.split("/")[1].trim();
  await chips.nth(0).click();
  await expect(page.locator(".timeline-time")).toHaveText(`0.0 / ${total}`);
  await expect(chips.nth(0)).toHaveAttribute("aria-current", "step");
  await page.locator(".form-range").fill("0");
  await chips.nth(1).click();
  await expect(chips.nth(1)).toHaveAttribute("aria-current", "step");
  await expect(page.locator(".timeline-segment").nth(1)).toHaveAttribute(
    "aria-current",
    "step",
  );
});

test("the timeline numbers its segments and names the figure under the pointer", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the floating label follows a mouse pointer");
  await addFigure(page, "Walking Step and Collect");
  await addFigure(page, "Side Step and Collect");
  const segments = page.locator(".timeline-segment");
  await expect(segments.locator(".timeline-segment-number")).toHaveText([
    "1",
    "2",
  ]);
  const label = page.locator(".timeline-label");
  await expect(label).toHaveCount(0);
  await segments.nth(1).hover();
  await expect(label).toContainText("2 · Side Step and Collect");
  await expect(label).toContainText("beats");
  // The label stays inside the track.
  const track = (await page.locator(".timeline-track").boundingBox())!;
  const box = (await label.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(track.x - 0.5);
  expect(box.x + box.width).toBeLessThanOrEqual(track.x + track.width + 0.5);
  await page.mouse.move(0, 0);
  await expect(label).toHaveCount(0);
  // Dragging the scrubber names the figure under the thumb.
  const scrubber = (await page.locator(".form-range").boundingBox())!;
  const y = scrubber.y + scrubber.height / 2;
  await page.mouse.move(scrubber.x + 8, y);
  await page.mouse.down();
  await page.mouse.move(scrubber.x + 10, y);
  await expect(label).toContainText("1 · Walking Step and Collect");
  await page.mouse.up();
});

test("hovering the active step bar's figure shows the figure card", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the card follows a mouse pointer");
  const name = "Natural Promenade Turn and Rock Turn (book)";
  await addFigure(page, name);
  const card = page.locator(".figure-card");
  await expect(card).toHaveCount(0);
  await page.locator('.active-step [data-cell="figure"]').hover();
  await expect(card).toBeVisible();
  await expect(card.locator(".figure-card-name")).toHaveText(name);
  await expect(card.locator(".figure-card-place")).toHaveText("1 of 1");
  await expect(card.locator(".figure-card-facts")).toContainText(
    "Ballroom tango · 2/4 · 7 beats",
  );
  await expect(card).toContainText("Tango promenade → Closed");
  await expect(card).toContainText("3/4 to the right");
  // The card stays inside the bar.
  const bar = (await page.locator(".active-step").boundingBox())!;
  const box = (await card.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(bar.x - 0.5);
  expect(box.x + box.width).toBeLessThanOrEqual(bar.x + bar.width + 0.5);
  // A cell that shows all its text gets no tooltip.
  await page.locator('.active-step [data-cell="beat"]').hover();
  await expect(page.locator(".active-step-tip")).toHaveCount(0);
});

test("the space bar plays and pauses, except while typing", async ({
  page,
}) => {
  // Two figures, so playback doesn't reach the end between key presses.
  await addFigure(page);
  await addFigure(page);
  const play = page.getByTitle("Play", { exact: true });
  const pause = page.getByTitle("Pause", { exact: true });
  await expect(play).toBeEnabled();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("Space");
  await expect(pause).toBeVisible();
  await page.keyboard.press("Space");
  await expect(play).toBeVisible();
  // Space on a focused button plays once, without pressing the button too.
  await play.focus();
  await page.keyboard.press("Space");
  await expect(pause).toBeVisible();
  await page.keyboard.press("Space");
  await expect(play).toBeVisible();
  // Typing a space in the figure search types it and leaves playback alone.
  const search = page.getByPlaceholder("Search figures or dances…");
  await search.fill("Box");
  await search.press("Space");
  await expect(search).toHaveValue("Box ");
  await expect(play).toBeVisible();
});

test("full-screen playback: bars, chips, view switch and leaving with F", async ({
  page,
}) => {
  await addFigure(page);
  await addFigure(page);
  const card = page.locator(".dance-view-card");
  await page.getByRole("button", { name: "Full screen", exact: true }).click();
  await expect(card).toHaveClass(/is-fullscreen/);
  const bar = page.locator(".fullscreen-bottom");
  await expect(bar).toBeVisible();
  // The chips are numbered like the timeline's segments, and a click jumps
  // to the start of that figure.
  const chips = bar.locator(".fullscreen-chip");
  await expect(chips.locator(".seq-chip-number")).toHaveText(["1", "2"]);
  await chips.nth(1).click();
  await expect(chips.nth(1)).toHaveAttribute("aria-current", "step");
  // The Lead/Follow footprints and the 2D/3D switch are in the bar.
  await expect(
    bar.getByRole("button", { name: "Lead", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await bar.getByRole("button", { name: "3D", exact: true }).click();
  await expect(bar.getByRole("button", { name: "Camera" })).toBeVisible();
  await bar.getByRole("button", { name: "2D", exact: true }).click();
  await expect(bar.getByRole("button", { name: "Camera" })).toHaveCount(0);
  // F leaves full screen, also with focus on a bar button.
  await page.keyboard.press("f");
  await expect(card).not.toHaveClass(/is-fullscreen/);
  await expect(bar).toHaveCount(0);
});

test("full-screen controls fade while playing and return on a mouse move", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "the fade follows a mouse pointer");
  await addFigure(page);
  await addFigure(page);
  await addFigure(page);
  const card = page.locator(".dance-view-card");
  await page.getByRole("button", { name: "Full screen", exact: true }).click();
  await expect(card).toHaveClass(/is-fullscreen/);
  await page.mouse.move(400, 200);
  await page.keyboard.press("Space");
  await expect(card).toHaveClass(/controls-idle/, { timeout: 6000 });
  await page.mouse.move(420, 220);
  await expect(card).not.toHaveClass(/controls-idle/);
  // Paused, they stay.
  await page.keyboard.press("Space");
  await page.waitForTimeout(3000);
  await expect(card).not.toHaveClass(/controls-idle/);
});

test("figure library names stay on one line, cut with an ellipsis", async ({
  page,
}) => {
  // Searching opens the matching styles: long and short names together.
  const panel = await library(page, "Turn");
  const items = panel.locator(".step-item");
  await expect(items.first()).toBeVisible();
  // Every item is one line tall, however long its name.
  const heights = await items.evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => Math.round(element.getBoundingClientRect().height)),
  );
  expect(new Set(heights).size).toBe(1);
  // A name too long for the panel is cut short, and its tooltip has it whole.
  const cut = items.filter({
    has: panel.locator(".step-name").filter({
      hasText: "Natural Promenade Turn and Rock Turn",
    }),
  });
  await expect(cut.first()).toHaveAttribute(
    "title",
    /^Natural Promenade Turn and Rock Turn/,
  );
});

test("music footer starts collapsed and reserves a player without shifting the dance", async ({
  page,
  isMobile,
}) => {
  const panel = page.locator(".music-panel");
  const toggle = panel.locator("summary");
  const player = panel.getByRole("img", {
    name: "YouTube player placeholder, 200 by 200 pixels",
  });
  await expect(panel).not.toHaveAttribute("open");
  await expect(player).toBeHidden();
  const before = await page.locator(".dance-view-card").boundingBox();
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(player).toBeVisible();
  const box = await player.boundingBox();
  expect(box!.width).toBe(200);
  expect(box!.height).toBe(200);
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  if (!isMobile) {
    const after = await page.locator(".dance-view-card").boundingBox();
    expect(after).toEqual(before);
    const catalogue = await page.locator(".figure-library").boundingBox();
    const footer = await panel.boundingBox();
    expect(catalogue!.y + catalogue!.height).toBeLessThanOrEqual(footer!.y);
  }
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(player).toBeHidden();
  await toggle.click();
  await expect(player).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute("open");
});

test("music menu validates links, loads and replaces songs, and closes playback", async ({
  page,
}) => {
  await mockYouTube(page);
  // Keep workflow tests independent of YouTube availability and advertisements.
  // The real iframe URL/size/lifecycle are exercised; media playback is not.
  const requests: string[] = [];
  await page.route("https://www.youtube.com/embed/**", (route) => {
    requests.push(route.request().url());
    return route.fulfill({
      contentType: "text/html",
      body: "<p>Song preview</p>",
    });
  });
  const panel = page.locator(".music-panel");
  const player = panel.locator("iframe");
  await page.getByRole("button", { name: "Music", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Close Song", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Open Song…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Open Song", exact: true });
  const input = dialog.getByLabel("YouTube link");
  const submit = dialog.getByRole("button", { name: "Open Song", exact: true });
  await expect(input).toBeFocused();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(dialog).toBeVisible();
  await expect(submit).toBeDisabled();
  await input.fill("https://example.com/watch?v=M7lc1UVf-VE");
  await submit.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "valid YouTube video link",
  );
  await expect(player).toHaveCount(0);
  expect(requests).toEqual([]);
  await input.fill(
    "https://music.youtube.com/watch?v=M7lc1UVf-VE&t=1m30s&list=album",
  );
  await submit.click();
  await expect(dialog).toBeHidden();
  await expect(panel).toHaveAttribute("open");
  await expect(player).toBeVisible();
  await expect(player).toHaveAttribute(
    "src",
    "https://www.youtube.com/embed/M7lc1UVf-VE?controls=0&autoplay=0&playsinline=1&start=90&enablejsapi=1&disablekb=1&origin=http%3A%2F%2F127.0.0.1%3A58745",
  );
  await expect.poll(() => requests.length).toBe(1);
  const box = await player.boundingBox();
  expect(box!.width).toBe(200);
  expect(box!.height).toBe(200);
  await expect(page.locator(".dance-document")).toContainText("Working copy");

  await menu(page, "Music", "Open Song…");
  await input.fill("not a link");
  await submit.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(player).toHaveAttribute("src", /M7lc1UVf-VE/);
  await menu(page, "Music", "Open Song…");
  await input.fill("https://youtu.be/dQw4w9WgXcQ?t=42");
  await submit.click();
  await expect(player).toHaveAttribute("src", /dQw4w9WgXcQ.*start=42/);
  await expect(player).toHaveCount(1);

  await panel.locator("summary").click();
  await expect(player).toHaveCount(0);
  await panel.locator("summary").click();
  await expect(player).toBeVisible();
  await expect(player).toHaveAttribute("src", /dQw4w9WgXcQ.*start=42/);
  await menu(page, "Music", "Close Song");
  await expect(player).toHaveCount(0);
  await expect(panel).not.toHaveAttribute("open");
  await page.getByRole("button", { name: "Music", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Close Song", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await panel.locator("summary").click();
  await expect(panel.getByRole("img")).toBeVisible();
  await expect(page.locator(".modal-backdrop")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
});

test("responsive library, long sequences, dialogs and 3D controls fit the screen", async ({
  page,
  isMobile,
}) => {
  const toggle = page.getByRole("button", { name: "Show figure library" });
  if (isMobile) {
    await expect(toggle).toBeVisible();
    await toggle.click();
  }
  const groups = page.locator(".style-toggle");
  await expect(groups.first()).toBeVisible();
  await expect(page.locator('.style-toggle[aria-expanded="true"]')).toHaveCount(
    0,
  );
  for (let index = 0; index < 8; index++) await addFigure(page);
  await expect
    .poll(() =>
      page
        .locator(".sequence-strip")
        .evaluate((element) => element.scrollWidth > element.clientWidth),
    )
    .toBe(true);
  // However narrow its segment, each figure's number shows whole: a
  // segment too narrow for the name shows the number alone.
  await expect
    .poll(() =>
      page.locator(".timeline-segment").evaluateAll((elements) =>
        elements.every((segment) => {
          const number = segment.querySelector(".timeline-segment-number")!;
          const outer = segment.getBoundingClientRect();
          const inner = number.getBoundingClientRect();
          return (
            inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5
          );
        }),
      ),
    )
    .toBe(true);
  if (isMobile)
    await page.getByRole("button", { name: "Hide figure library" }).click();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  const tempo = await page.locator(".tempo-controls").boundingBox();
  if (!isMobile) expect(tempo!.y + tempo!.height).toBeLessThanOrEqual(720);
  await page.getByRole("button", { name: "View full sequence" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("li")).toHaveCount(8);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByTitle("Edit dance name and notes").click();
  await page
    .getByRole("dialog")
    .getByLabel("Dance name", { exact: true })
    .fill("Responsive practice");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Apply changes" })
    .click();
  await expect(page.locator(".dance-document")).toContainText(
    "Responsive practice",
  );
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(
    page.getByRole("group", { name: "Camera", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("group", { name: "Camera", exact: true })
    .getByRole("button", { name: "Above", exact: true })
    .click();
  await expect(page.locator("#view3d canvas")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
});

test("server presets open as working copies and do not change after editing", async ({
  page,
  request,
}) => {
  const { message: presets } = (await (
    await request.get("/api/dances")
  ).json()) as { message: { id: string; name: string }[] };
  expect(presets.length).toBeGreaterThan(0);
  const preset = presets[0];
  const before = await (await request.get(`/api/dances/${preset.id}`)).json();
  const writes: string[] = [];
  page.on("request", (request) => {
    if (
      request.url().includes("/api/") &&
      !["GET", "HEAD"].includes(request.method())
    )
      writes.push(request.method());
  });
  await menu(page, "Open", preset.name);
  await expect(page.locator(".dance-document")).toContainText("Working copy");
  await expect(page.locator(".seq-item")).toHaveCount(
    before.message.sequence.entries.length,
  );
  await page.getByTitle("Edit dance name and notes").click();
  await page
    .getByRole("dialog")
    .getByLabel("Dance name", { exact: true })
    .fill("My preset copy");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Apply changes" })
    .click();
  await save(page, "My preset copy");
  expect(await (await request.get(`/api/dances/${preset.id}`)).json()).toEqual(
    before,
  );
  expect(writes).toEqual([]);
});

test("timing settings show with a dance, follow its first figure's style, persist and reset", async ({
  page,
}) => {
  const settings = page.getByRole("button", { name: "Settings" });
  await expect(settings).toHaveCount(0);

  await addFigure(page, "Two Walks and Progressive Link");
  await settings.click();
  const panel = page.getByRole("group", { name: "Settings" });
  await expect(panel).toContainText("Ballroom tango");
  await expect(panel).toContainText("50% of a slow");
  const reset = panel.getByRole("button", { name: "Reset to defaults" });
  await expect(reset).toBeDisabled();
  await panel.getByLabel("Soft turns").fill("40");
  await expect(panel).toContainText("40%");
  await expect(reset).toBeEnabled();
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.localStorage.getItem("milonga-studio:tango-timing"),
      ),
    )
    .toContain('"softTurn":0.4');
  await reset.click();
  await expect(panel.getByLabel("Soft turns")).toHaveValue("0");
  await page.getByRole("button", { name: "Close settings" }).click();
  await expect(panel).toHaveCount(0);

  await menu(page, "File", "New dance");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Discard changes", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Settings" })).toHaveCount(0);
  await addFigure(page, "Box Turn (forward half)");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("group", { name: "Settings" })).toContainText(
    "No settings for this dance yet.",
  );
  await expect(page.getByLabel("Soft turns")).toHaveCount(0);
});
