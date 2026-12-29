import { expect, test, type Page } from "@playwright/test";

const sampleText = Array.from({ length: 80 }, (_, n) => `Line ${n + 1}. A little room to think.`).join("\n");
const controls = ["[data-search-text]", "[data-new-board]", "[data-undo]", "[data-page-toggle]", "[data-page-title]", "[data-page-top]"];

async function positions(page: Page) {
  return page.evaluate((selectors) => selectors.map((selector) => {
    const rect = document.querySelector(selector)!.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }), controls);
}

async function caret(page: Page) {
  return page.locator<HTMLTextAreaElement>("[data-page-text]").evaluate(async (ta) => {
    const path = "/src/cherky/lib/pageFeed.ts";
    const { caretLineTop, setMirrorText } = await import(path);
    const mirror = document.querySelector<HTMLElement>("[data-page-mirror]")!;
    const css = getComputedStyle(ta);
    setMirrorText(mirror, ta.value);
    const lineH = parseFloat(css.lineHeight);
    const top = caretLineTop(mirror, ta.selectionEnd, lineH, parseFloat(css.paddingTop));
    return { bottom: top + lineH - ta.scrollTop, center: ta.clientHeight / 2, scrollTop: ta.scrollTop, height: ta.clientHeight, selection: ta.selectionEnd };
  });
}

async function writeLongPage(page: Page) {
  await page.locator("[data-page-text]").fill(sampleText);
  await expect.poll(async () => Math.abs((await caret(page)).bottom - (await caret(page)).center)).toBeLessThan(2);
}

async function readEarlier(page: Page) {
  await page.locator("[data-page-text]").dispatchEvent("wheel", { deltaY: -100 });
  await page.locator("[data-page-text]").evaluate((ta) => { ta.scrollTop = 100; });
  await page.waitForTimeout(150);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("cherky:folder:asked", "1");
    localStorage.setItem("cholo:folder-skip", "1");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { (window as any).__copied = text; } } });
  });
  await page.goto("/");
  await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
  const viewport = page.viewportSize()!;
  await page.mouse.move(viewport.width / 2, viewport.height / 2);
  await page.mouse.down();
  await expect(page.locator("[data-page-text]")).toBeVisible();
  await page.mouse.up();
  await page.getByRole("textbox", { name: "Page title" }).fill("A quiet place");
  await page.getByRole("textbox", { name: "Page title" }).press("Enter");
});

test("typing follows the center while every control stays pinned", async ({ page }) => {
  const before = await positions(page);
  await writeLongPage(page);
  expect(await positions(page)).toEqual(before);
  await readEarlier(page);
  expect((await caret(page)).bottom).toBeGreaterThan((await caret(page)).height);
  expect(await positions(page)).toEqual(before);
  await expect(page.locator("[data-page-toggle]")).toBeVisible();
  await expect(page.locator("[data-page-title]")).toBeVisible();
});

test("the toolbar opens leftward below Undo and its popovers sit below it", async ({ page }) => {
  const toggle = page.locator("[data-page-toggle]");
  await toggle.click();
  await page.waitForTimeout(220);
  const toggleBox = (await toggle.boundingBox())!;
  const undoBox = (await page.locator("[data-undo]").boundingBox())!;
  const bar = (await page.locator("[data-page-bar]").boundingBox())!;
  expect(toggleBox.x).toBe(undoBox.x);
  expect(toggleBox.y).toBeGreaterThan(undoBox.y + undoBox.height);
  expect(bar.y).toBe(toggleBox.y);
  expect(bar.x + bar.width).toBeLessThan(toggleBox.x);
  const buttonBoxes = await page.locator("[data-page-bar] button").evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().y));
  expect(new Set(buttonBoxes).size).toBe(1);

  await page.locator("[data-page-action='color']").click();
  await page.waitForTimeout(180);
  const palette = (await page.locator("[data-page-colors]").boundingBox())!;
  expect(palette.y).toBeGreaterThan(bar.y + bar.height);
  expect(palette.x).toBeGreaterThanOrEqual(0);
  await page.locator("[data-page-action='font']").click();
  await page.waitForTimeout(180);
  const slider = page.getByRole("slider", { name: "Text size" });
  await expect(slider).toHaveAttribute("aria-orientation", "horizontal");
  const sliderBox = (await slider.boundingBox())!;
  expect(sliderBox.y).toBeGreaterThan(bar.y + bar.height);
  expect(sliderBox.x).toBeGreaterThanOrEqual(0);
  expect(sliderBox.width).toBeGreaterThan(sliderBox.height);
});

test("UI buttons never reveal an off-screen caret, including Copy", async ({ page }) => {
  await writeLongPage(page);
  await readEarlier(page);
  const before = await page.locator("[data-page-text]").evaluate((ta) => ta.scrollTop);
  await page.locator("[data-page-toggle]").click();
  await page.waitForTimeout(250);
  await page.locator("[data-page-action='color']").click();
  await page.waitForTimeout(200);
  await page.locator("[data-page-wheel]").click();
  await page.waitForTimeout(150);
  await page.locator("[data-page-action='copy']").click();
  await expect(page.locator("[data-page-bar]")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (window as any).__copied)).toBe(sampleText);
  await page.waitForTimeout(1000);
  expect(await page.locator("[data-page-text]").evaluate((ta) => ta.scrollTop)).toBe(before);
  expect((await caret(page)).bottom).toBeGreaterThan((await caret(page)).height);
  await expect(page.locator("[data-page-text]")).toBeFocused();
  await page.keyboard.type("x");
  await expect.poll(async () => Math.abs((await caret(page)).bottom - (await caret(page)).center)).toBeLessThan(2);
});

test("outside taps, native scroll, wheel, and Escape dismiss the whole menu", async ({ page }, testInfo) => {
  await writeLongPage(page);
  const toggle = page.locator("[data-page-toggle]");
  await toggle.click();
  await page.locator("[data-page-text]").click({ position: { x: 40, y: 110 } });
  await expect(page.locator("[data-page-bar]")).toHaveCount(0);
  await toggle.click();
  await page.locator("[data-page-text]").evaluate((ta) => { ta.scrollTop -= 80; });
  await expect(page.locator("[data-page-bar]")).toHaveCount(0);
  await toggle.click();
  if (testInfo.project.name === "mobile-webkit") await page.locator("[data-page-text]").dispatchEvent("touchmove");
  else await page.mouse.wheel(0, -60);
  await expect(page.locator("[data-page-bar]")).toHaveCount(0);
  await toggle.click();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-page-bar]")).toHaveCount(0);
  await expect(page.locator("[data-page]")).toBeVisible();
});

test("font changes preserve the reading position instead of chasing the caret", async ({ page }) => {
  await writeLongPage(page);
  await readEarlier(page);
  await page.locator("[data-page-toggle]").click();
  await page.locator("[data-page-action='font']").click();
  await page.waitForTimeout(200);
  const slider = page.getByRole("slider", { name: "Text size" });
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuenow", /3[0-9]/);
  await page.waitForTimeout(1000);
  expect(await page.locator("[data-page-text]").evaluate((ta) => ta.scrollTop)).toBe(100);
  expect((await caret(page)).bottom).toBeGreaterThan((await caret(page)).height);
  await expect(page.locator("[data-page-text]")).toBeFocused();
});

test("the panel mirrors the plus-button margin and the covering frame is two pixels lower", async ({ page }) => {
  const plus = (await page.locator("[data-new-board]").boundingBox())!;
  const search = (await page.locator("[data-search-text]").boundingBox())!;
  const frame = (await page.locator("[data-page-frame]").boundingBox())!;
  const midpoint = (search.y + search.height + plus.y) / 2;
  expect(frame.y + frame.height).toBeCloseTo(midpoint + 2, 1);
  expect(frame.y + frame.height).toBeLessThan(plus.y);
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page.waitForTimeout(450);
  const panel = (await page.locator("[data-archive-panel]").boundingBox())!;
  const margin = page.viewportSize()!.width - plus.x - plus.width;
  expect(plus.x - panel.x - panel.width).toBeCloseTo(margin, 1);
});

test("keyboard resizing and browser panning pin controls and Go to Top", async ({ page }) => {
  await writeLongPage(page);
  const before = await positions(page);
  await page.evaluate(() => {
    const vv = window.visualViewport!;
    const mock = { height: 440, offsetTop: 0, scale: 1 };
    (window as any).__viewport = mock;
    Object.defineProperties(vv, {
      height: { configurable: true, get: () => mock.height },
      offsetTop: { configurable: true, get: () => mock.offsetTop },
      scale: { configurable: true, get: () => mock.scale },
    });
    vv.dispatchEvent(new Event("resize"));
  });
  await expect.poll(async () => Math.abs((await caret(page)).bottom - (await caret(page)).center)).toBeLessThan(2);
  const after = await positions(page);
  for (let i = 0; i < 5; i++) expect(after[i]).toEqual(before[i]);
  const edge = before[0].x > 1000 ? 16 : 12;
  expect(440 - after[5].y - after[5].height).toBe(edge);

  await page.evaluate(() => {
    (window as any).__viewport.offsetTop = 110;
    window.visualViewport!.dispatchEvent(new Event("scroll"));
  });
  await page.waitForTimeout(100);
  const panned = await positions(page);
  for (let i = 0; i < panned.length; i++) expect(panned[i].y - 110).toBe(after[i].y);
  const selection = (await caret(page)).selection;
  await page.locator("[data-page-top]").click();
  await expect.poll(() => page.locator("[data-page-text]").evaluate((ta) => ta.scrollTop)).toBe(0);
  await page.waitForTimeout(1000);
  await expect(page.locator("[data-page-text]")).toBeFocused();
  expect((await caret(page)).selection).toBe(selection);
  expect((await caret(page)).scrollTop).toBe(0);
  expect(await positions(page)).toEqual(panned);
});

test("manual hide and reveal keep the selection and reading position", async ({ page }) => {
  await writeLongPage(page);
  await readEarlier(page);
  const before = await caret(page);
  await page.locator("[data-page-action='hide']").click();
  await expect(page.locator("[data-page]")).toHaveAttribute("data-controls-hidden", "true");
  await page.locator("[data-page-text]").click({ position: { x: 80, y: 150 } });
  await expect(page.locator("[data-page]")).toHaveAttribute("data-controls-hidden", "false");
  await page.waitForTimeout(500);
  expect((await caret(page)).selection).toBe(before.selection);
  expect((await caret(page)).scrollTop).toBe(before.scrollTop);
});

test("the feed helper does not scroll without an editing request", async ({ page }) => {
  const results = await page.evaluate(async () => {
    const path = "/src/cherky/lib/pageFeed.ts";
    const { feedTarget } = await import(path);
    const feed = { lineTop: 1000, lineH: 30, viewH: 400, scrollTop: 0, maxScroll: 2000 };
    return [feedTarget({ ...feed, writing: false }), feedTarget({ ...feed, writing: true })];
  });
  expect(results).toEqual([null, 830]);
});

test("Archive, title editing, and Undo do not chase an off-screen caret", async ({ page }) => {
  await writeLongPage(page);
  await page.keyboard.type(" An edit.");
  await page.waitForTimeout(800);
  await readEarlier(page);
  await page.locator("[data-search-text]").click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page.waitForTimeout(1000);
  expect(await page.locator("[data-page-text]").evaluate((ta) => ta.scrollTop)).toBe(100);
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(page.locator("[data-archive-panel]")).toHaveCount(0);
  await page.getByRole("textbox", { name: "Page title" }).fill("Still reading here");
  expect(await page.locator("[data-page-text]").evaluate((ta) => ta.scrollTop)).toBe(100);
  await page.locator("[data-undo]").click();
  await page.waitForTimeout(500);
  await expect(page.locator("[data-page-text]")).toHaveValue(sampleText);
  expect(await page.locator("[data-page-text]").evaluate((ta) => ta.scrollTop)).toBe(100);
});

test("touch activation keeps the keyboard and closes the menu after Copy", async ({ page }, testInfo) => {
  await writeLongPage(page);
  await readEarlier(page);
  const activate = async (selector: string) => {
    if (testInfo.project.use.hasTouch) await page.locator(selector).tap();
    else await page.locator(selector).click();
  };
  await activate("[data-page-toggle]");
  await expect(page.locator("[data-page-bar]")).toBeVisible();
  await activate("[data-page-action='copy']");
  await expect(page.locator("[data-page-bar]")).toHaveCount(0);
  await expect(page.locator("[data-page-text]")).toBeFocused();
  expect(await page.locator("[data-page-text]").evaluate((ta) => ta.scrollTop)).toBe(100);
});

test("explicit caret navigation resumes following without moving chrome", async ({ page }) => {
  await writeLongPage(page);
  await readEarlier(page);
  const before = await positions(page);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => Math.abs((await caret(page)).bottom - (await caret(page)).center)).toBeLessThan(2);
  expect(await positions(page)).toEqual(before);
});

test("colour changes and confirmed page deletion remain functional", async ({ page }) => {
  await page.locator("[data-page-text]").fill("A thought worth keeping.");
  await page.locator("[data-page-toggle]").click();
  await page.locator("[data-page-action='color']").click();
  await page.locator("[data-page-colour='#E3D1A5']").click();
  await expect(page.locator("[data-page]")).toHaveCSS("background-color", "rgb(227, 209, 165)");
  await page.locator("[data-page-action='trash']").click();
  await expect(page.getByRole("alert")).toHaveText("Delete this page?");
  await page.locator("[data-page-action='no']").click();
  await expect(page.locator("[data-page-text]")).toHaveValue("A thought worth keeping.");
  await page.locator("[data-page-action='trash']").click();
  await page.locator("[data-page-action='yes']").click();
  await expect(page.locator("[data-page]")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Board title" })).toBeVisible();
});

test("clipboard fallback restores focus without revealing the old caret", async ({ page }) => {
  await writeLongPage(page);
  await readEarlier(page);
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new Error("Use the legacy clipboard path"); };
    document.execCommand = (command: string) => {
      (window as any).__legacyCopied = command === "copy" && (document.activeElement as HTMLTextAreaElement).value;
      return true;
    };
  });
  await page.locator("[data-page-toggle]").click();
  await page.locator("[data-page-action='copy']").click();
  await expect.poll(() => page.evaluate(() => (window as any).__legacyCopied)).toBe(sampleText);
  await expect(page.locator("[data-page-text]")).toBeFocused();
  await page.waitForTimeout(1000);
  expect((await caret(page)).scrollTop).toBe(100);
  await expect(page.locator("[data-page-bar]")).toHaveCount(0);
});

test("wrapped mixed-script writing follows the same caret rule", async ({ page }) => {
  const text = ("A longer thought, with room for ideas to unfold and wrap naturally. ".repeat(12) + "\n\n" + "\u0627\u0644\u0643\u062a\u0627\u0628\u0629 \u0645\u0633\u0627\u062d\u0629 \u0644\u0644\u0623\u0641\u0643\u0627\u0631. ".repeat(20) + "\n\n").repeat(4);
  const before = await positions(page);
  await page.locator("[data-page-text]").fill(text);
  await expect.poll(async () => Math.abs((await caret(page)).bottom - (await caret(page)).center)).toBeLessThan(2);
  await expect(page.locator("[data-page-text]")).toHaveValue(text);
  expect(await positions(page)).toEqual(before);
});