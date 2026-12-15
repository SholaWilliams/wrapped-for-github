# Loopfolio A01 reference checks

Keep the screenshots and numerical expectations frozen for later comparison. F01 values come from the case sheet. The PNGs are unmodified browser screenshots of the existing demo opened from disk with the music paused at 0:00. Captures use fresh browser profiles.

From the repository root, use Node 24 and an installed Playwright package. Set LOOPFOLIO_ROOT to the checkout if you run the test from an overlay. Set LOOPFOLIO_CHROME to a local Chrome executable to use it in place of Playwright's Chromium. Set LOOPFOLIO_CAPTURE_DIR to a new writable directory to save screenshots. Omit it to run without writing captures.

    node --test browser/tests/reference/year.test.mjs
    node browser/tests/reference/browser.mjs

Set LOOPFOLIO_WRONG_COUNT=1 to reproduce the deliberate count failure. Both commands should exit 1 and report 1,455 versus 1,456. Clear that variable before running the checks normally.

The browser test reads the file build. It intercepts requests within a clean browser context for the missing-font and missing-audio cases. These cases use an allowlist of the demo HTML, script, stylesheet and fonts. Nothing is served to the network. Phone sizes use touch-capable Chrome emulation. The zoom pass selects 200% Page zoom in Chrome settings with a fresh temporary profile. The check confirms the resulting CSS viewport and device pixel ratio. It then taps every chapter mark with a pointer click, because keyboard navigation does not detect controls that cover the marks. Every pass also fails if another control covers a chapter mark. Use a full Chromium or Chrome executable for this pass. Check the PNGs for text and visible artwork in addition to the script's layout findings.
