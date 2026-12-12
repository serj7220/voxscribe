# Brand image sources

The mark is a sound wave on the accent colour (indigo-600 `#4f39f6`). The app draws it with
`src/components/brand/LogoMark.tsx` (theme colours); the files here and `public/favicon.svg` draw
the same shape with fixed colours, because a favicon or a link preview can't read our CSS.

| Source                 | Output                        | Size       |
| ---------------------- | ----------------------------- | ---------- |
| `apple-touch-icon.svg` | `public/apple-touch-icon.png` | 180 × 180  |
| `og-image.svg`         | `public/og-image.png`         | 1200 × 630 |

The PNGs are rendered once with headless Chrome — no image tooling in the repo. After changing a
source, render it again from `apps/web` (Git Bash, Windows):

```bash
CHROME="/c/Program Files/Google/Chrome/Application/chrome.exe"
render() { # <source.svg> <width> <height> <output.png>
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
    --window-size="$2,$3" --screenshot="$(cygpath -w "$PWD/$4")" "file:///$(cygpath -m "$PWD/$1")"
}
render brand/og-image.svg 1200 630 public/og-image.png
render brand/apple-touch-icon.svg 180 180 public/apple-touch-icon.png
```

On macOS: `CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`, and plain
paths instead of `cygpath`. The text uses Segoe UI where present (Windows), else the system font.
