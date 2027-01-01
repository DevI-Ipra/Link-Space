import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { links } from "./app/data.ts";

const read = name => readFileSync(name, "utf8");
const svg = name => "data:image/svg+xml;base64," + readFileSync("public/" + name).toString("base64");
const sound = "data:audio/mpeg;base64," + readFileSync("public/atmosphere.mp3").toString("base64");

// The production app normally fetches audio from the site root. Use a local
// data URL so the same sound also works when opening index.html directly.
const audio = read("app/audio.ts");
if (!audio.includes('"/atmosphere.mp3"')) throw new Error("Check the audio path in app/audio.ts.");

const result = await build({
  entryPoints: ["main.tsx"],
  platform: "browser",
  target: "es2020",
  format: "iife",
  bundle: true,
  minify: true,
  write: false,
  legalComments: "none",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{
    name: "portable-assets",
    setup(build) {
      build.onLoad({ filter: /[\\/]app[\\/]audio\.ts$/ }, () => ({
        loader: "ts",
        contents: audio.replace('"/atmosphere.mp3"', JSON.stringify(sound))
      }));
      // Keep profile URLs together in readable HTML for the single-file copy.
      build.onLoad({ filter: /[\\/]app[\\/]data\.ts$/ }, () => ({
        loader: "js",
        contents: 'export const links = JSON.parse(document.getElementById("profiles").textContent);'
      }));
    }
  }]
});
const js = result.outputFiles[0].text;
if (!js.includes("data:audio/mpeg;base64,") || js.includes("/atmosphere.mp3")) {
  throw new Error("Embedded ambience missing.");
}
const css = read("app/globals.css");
const credits = ["react", "react-dom", "scheduler", "lucide-react"]
  .map(pkg => pkg + "\n" + read("node_modules/" + pkg + "/LICENSE").trim())
  .join("\n\n") + "\n\nPlatform marks from Simple Icons. Trademarks belong to their respective owners.\n";
const profiles = JSON.stringify(links, null, 2).replaceAll("<", "\\u003c");
function html(single) {
  const icon = single ? svg("favicon.svg") : "./assets/favicon.svg";
  const styles = single
    ? "<style>\n" + css.replace("/light.svg", svg("light.svg")) + "</style>"
    : '<link rel="stylesheet" href="./assets/site.css">';
  const script = single
    ? "<script>\n" + js.replace(/<\/script/gi, "<\\/script") + "\n</script>"
    : '<script src="./assets/site.js"></script>';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#020304">
  <meta name="description" content="Explore a constellation of links in an interactive asteroid field.">
  <title>Dev — Link Space</title>
  <link rel="icon" type="image/svg+xml" href="${icon}">
  ${styles}
</head>
<body>
  <div id="root"></div>
  <noscript>Enable JavaScript to explore Dev’s interactive asteroid field.</noscript>
  <!-- Profile destinations. Preserve the eight entries and their order. -->
  <script type="application/json" id="profiles">
${profiles}
  </script>
  ${script}
  ${single ? '<script type="text/plain" id="credits">\n' + credits + '</script>' : '<!-- See THIRD-PARTY.txt for licenses. -->'}
</body>
</html>
`;
}
mkdirSync("dist/assets", { recursive: true });
writeFileSync("dist/index.html", html(false));
writeFileSync("dist/assets/site.js", js);
writeFileSync("dist/assets/site.css", css.replace("/light.svg", "./light.svg"));
for (const name of ["favicon.svg", "light.svg"]) {
  writeFileSync("dist/assets/" + name, readFileSync("public/" + name));
}
writeFileSync("dist/THIRD-PARTY.txt", credits);
writeFileSync("Dev-Link-Space.html", html(true));
console.log("Created dist/ and Dev-Link-Space.html");
