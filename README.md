# DEV · Link Space

This is the portable edition of Dev’s personal website, version 7. It uses the
same scene, audio, controls and eight profile destinations as the deployed site.
The static entry point replaces the hosted framework and sign-in layer.

## Open or host the build

Extract the ZIP first, then open `dist/index.html` in a current browser.
Keep the assets folder beside that file. No installation or local server is
required. The animation and audio work offline. Opening a profile requires an
internet connection.

For static hosting, upload only the contents of `dist/` with index.html at the
top level. Relative paths also work in a subdirectory. The exported site has
no access gate. Use a private host if you want to limit who can see the links.

## Controls

- Click, tap or press Enter to start. The speaker switches sound on or off.
- Hover over a marked asteroid or use Tab to identify it. Click or press Enter
  to open its profile in a new tab. On touchscreens, tap once to identify the
  asteroid and again to open the link.
- Drag and release a rock to fling it. Hold empty space for gentle attraction.
- Scroll or pinch to zoom. Right-drag or use two fingers to rotate the view.
- Space pauses or resumes the scene. Home restores the view.

## Edit and rebuild

The application source is in `app/`. Change the URLs in `app/data.ts` to
update the eight destinations. The file `public/atmosphere.mp3` contains the
ambient recording. The build embeds the recording into the JavaScript so
local playback works even when the browser restricts requests to local files.

With Node.js 24 and npm, run these commands from the extracted project folder.

```sh
npm ci
npm test
npm run build
```

The build writes the ready-to-host folder `dist/` and a self-contained
`Dev-Link-Space.html` alongside it. Rebuilding overwrites changes made
directly to the generated copies. The independent HTML also has a readable
profiles block. For a quick edit to that copy alone, replace a URL in that
block using a text editor and keep the JSON valid.

Third-party notices are in `dist/THIRD-PARTY.txt` and inside the single HTML.
