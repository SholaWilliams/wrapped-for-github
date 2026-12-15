# Loopfolio sample year

Open `local/loopfolio-demo/site/index.html` in a browser after building. The page works from disk or a static web server. No account or local history server is required.

From the repository root on Node 24, use the existing project dependencies.

```
node --test demo/*.test.mjs
npx --no-install tsc -p demo
node demo/build.mjs
```

The build uses the three locally supplied fonts described in the main README. For sound, supply the approved 38-second Eastender excerpt at `local/loopfolio-demo/media/eastender.mp3`. Keep private inputs and built media out of Git. Use a clean output folder for a silent build.

Select **Play story** to follow the music. Select **Explore year** and press Play to read at your own pace. When you open records, select a date or use the arrows, the music continues. Turn **Auto-advance** back on to move forward at the next musical cue.

**Repeat** is on by default. The 38-second excerpt fades out and restarts. The last chapter stays open until you select **Replay** or move to another page. Use the chapter arrows, the progress marks at the top, a horizontal swipe, or the left and right arrow keys. The player collapses to a waveform after a few seconds of playback. Tap the waveform or move the pointer to show the controls. Select the track name or **…** to adjust volume. Use the full-screen button where supported. Keep the demo tab open to listen while you use another app. The demo holds your chapter while the tab is hidden. When you return, Auto-advance continues on a musical cue. Manual mode stays on the selected chapter. Closing or reloading the demo stops the music.

The optional local analysis in `local/eastender-brass/features.json` supplies the timing for the artwork. If that file is absent, the demo still plays without the beat accents.

The demo uses fictional data and one illustrative title. It has no GitHub connection, general personality engine or account storage. The poster contains artwork and sample statistics. It contains no audio.

Below 240 CSS pixels, for example a 390 pixel phone at 200 percent browser zoom, the story stacks the player controls, shows icon-only header buttons and moves the chapter arrows below the progress marks. The rules are in the last block of `style.css`. Check this layout in Chrome Page zoom, not only in a resized window.
