// Shared pieces for the README's SVG images: the mono font stack, embedded font
// subsets and XML escaping.
//
// A README image can't run JavaScript and GitHub's image proxy blocks external
// requests, so fonts are embedded as data: URIs (falling back to system fonts if
// Google Fonts is unreachable).

export const MONO = "'DM Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

// Google Fonts subsets a family to just the characters in `text`, so each embedded
// font is a few KB. Any failure returns "" and the SVG falls back to system fonts.
export async function embedFont(family, weight, text) {
  try {
    const chars = [...new Set(text)].join("");
    const cssUrl = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}&text=${encodeURIComponent(chars)}`;
    // A modern browser user agent makes Google Fonts serve woff2.
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
    const css = await (await fetch(cssUrl, { headers: { "User-Agent": ua } })).text();
    const match = css.match(/url\((https:[^)]+)\)\s*format\(['"]?([\w-]+)['"]?\)/);
    if (!match) return "";
    const font = Buffer.from(await (await fetch(match[1])).arrayBuffer()).toString("base64");
    const mime = match[2] === "woff2" ? "font/woff2" : match[2] === "woff" ? "font/woff" : "font/ttf";
    return `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:${mime};base64,${font}) format('${match[2]}');}`;
  } catch (err) {
    console.warn(`Could not embed ${family} ${weight}: ${err.message}`);
    return "";
  }
}

export const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
