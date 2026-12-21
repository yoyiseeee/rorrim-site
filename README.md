# Rorrim Site

An interactive mirror-themed web experience built with Next.js, React, Framer Motion, and Three.js.

Live site: <https://yoyiseeee.github.io/rorrim-site/>

## Active homepage

`app/page.tsx` mounts `DodecahedronExperience`. Press Space to enter the map. The twelfth settled roll completes a journey through all five chapters and opens the [two-volume publication](docs/publication.md).

Press Esc on the intro or map to preview the last completed edition, or a sample if none is available. Press Esc again to resume. The [standalone book](https://yoyiseeee.github.io/rorrim-site/prototypes/book/) also opens directly.

## Local development

```bash
npm ci
npm run dev
```

Open <http://localhost:3000>.

## Production build

```bash
NEXT_PUBLIC_BASE_PATH=/rorrim-site npm run build
npm run pages:prepare -- out
```

The repository deploys automatically to GitHub Pages after a push to `main`. The deployment workflow exports the Next.js app, prefixes root-relative CSS assets with `/rorrim-site`, verifies that referenced fonts and cursor assets exist, and publishes a fresh `gh-pages` branch.

Large source datasets used to generate some experiments are intentionally excluded from Git. The public build uses the checked-in, pre-baked web assets so that it remains deployable on GitHub Pages.

## License

The source code is available under the [MIT License](LICENSE). Fonts, audio, video, images, and other media assets are not covered by that license; see [ASSETS_LICENSE.md](ASSETS_LICENSE.md).
