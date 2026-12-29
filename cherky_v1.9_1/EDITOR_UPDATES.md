# Cherky Page Editor Updates

The original board, page, storage, language, and theme functionality is preserved.

## Changes

- The textarea is the only writing scroll container. Caret following stops at the middle of the visible writing area.
- Page controls, the title, and the top covering frame are pinned to the visual viewport. Go to Top is the bottom-most control, directly above the keyboard's safe margin.
- Only direct editing and caret gestures request caret following. Buttons, title edits, Undo, clipboard fallback, font changes, and menu interactions preserve the reading position.
- The Page buttons toggle sits below Undo on the right. Its toolbar opens to the left, with the horizontal palette and font slider underneath.
- Outside presses, scrolling, typing, Copy, and Escape close the page toolbar and its popovers.
- The archive panel's gap to the plus button equals the plus button's right-hand screen margin.
- The covering frame ends two pixels below the midpoint between Search in text and the plus button.

## Main Files

- `src/cherky/components/PageView.tsx`: page editor and toolbar layout.
- `src/cherky/lib/usePageWriting.ts`: editing intent, caret feed, and reading-position preservation.
- `src/cherky/lib/pageViewport.ts`: visual viewport and keyboard geometry.
- `src/cherky/lib/pageFeed.ts`: caret measurements and smooth scrolling.
- `src/cherky/components/ArchivePanel.tsx`: panel width.
- `src/cherky/App.tsx` and `src/index.css`: fixed chrome and motion.

## Verification

```sh
npx tsc --noEmit
npm run build
npx playwright install --with-deps chromium webkit
npx playwright test
```

All 45 browser regression checks, the TypeScript check, and the production build pass. Browser regressions cover desktop Chromium, mobile Chromium, and mobile WebKit. Keyboard resizing and browser panning are simulated using visual viewport geometry; physical iOS and Android keyboards still require a device check.

## Apply To The Linked Repository

`public/cherky-editor-updates.patch` contains the application changes, relative to the original repository's `cherky_v1.9` application folder. From that folder:

```sh
git apply --check /path/to/cherky-editor-updates.patch
git apply /path/to/cherky-editor-updates.patch
npm run build
```

The patch does not change package manifests or Vite configuration. The additional Playwright suite in this workspace uses `@playwright/test` as a development dependency.