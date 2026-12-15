#!/usr/bin/env node
// Draws the GitHub stats cards from alialmalki.sa/about as SVG images for the profile
// README: assets/github-stats-light.svg and assets/github-stats-dark.svg.
//
// Runs in .github/workflows/github-stats.yml on a schedule; also runs locally with
// `node scripts/github-stats.mjs` (Node 18+, no dependencies).
//
// A README image can't run JavaScript and GitHub's image proxy blocks external
// requests, so everything is baked in: the stats, the colours, and subsetted fonts
// embedded as data: URIs (falling back to system fonts if Google Fonts is unreachable).

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const USER = process.env.STATS_USER || process.env.GITHUB_REPOSITORY_OWNER || "AliAlmalkiSA";
const OUT_DIR = process.env.STATS_OUT_DIR || "assets";
// Public, CORS-enabled mirror of GitHub's contribution calendar — the same source the
// website uses, so both always show the same numbers. No token needed.
const API_URL = `https://github-contributions-api.jogruber.de/v4/${USER}?y=last`;

// Tailwind v4 palette values used by the site (teal-500 is the README banner's #00bba7).
const THEMES = {
  light: {
    border: "#e7e5e4", // stone-200
    muted: "#57534d", // stone-600
    strong: "#1c1917", // stone-900
    accent: "#00786f", // teal-700
  },
  dark: {
    border: "#292524", // stone-800
    muted: "#a6a09b", // stone-400
    strong: "#fafaf9", // stone-50
    accent: "#00d5be", // teal-400
  },
};

// ---------------------------------------------------------------- data + stats

const parseDay = (iso) => new Date(`${iso}T00:00:00Z`);

async function fetchDays() {
  const res = await fetch(API_URL);
  if (!res.ok) throw new Error(`Contributions API answered HTTP ${res.status}`);
  const json = await res.json();
  const today = new Date().toISOString().slice(0, 10);
  const days = (json.contributions || []).filter((d) => d.date <= today);
  if (!days.length) throw new Error("Contributions API returned no days");
  return days;
}

// Same rules as the website's GithubContributions component.
function computeStats(days) {
  let longest = 0;
  let longestEnd = -1;
  let run = 0;
  let best = days[0];
  let lastActive = null;
  let activeDays = 0;
  days.forEach((day, i) => {
    run = day.count > 0 ? run + 1 : 0;
    if (run > longest) {
      longest = run;
      longestEnd = i;
    }
    if (day.count > best.count) best = day;
    if (day.count > 0) {
      lastActive = day;
      activeDays++;
    }
  });

  // Today with zero contributions doesn't break the current streak (the day isn't over).
  let current = 0;
  let currentSum = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].count > 0) {
      current++;
      currentSum += days[i].count;
    } else if (i === days.length - 1) continue;
    else break;
  }

  return {
    total: days.reduce((sum, d) => sum + d.count, 0),
    activeDays,
    current,
    currentSum,
    lastActive,
    longest,
    longestStart: longest ? days[longestEnd - longest + 1] : null,
    longestEnd: longest ? days[longestEnd] : null,
    best,
  };
}

// ---------------------------------------------------------------- copy

const num = new Intl.NumberFormat("en-US");
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const fmt = (day) => shortDate.format(parseDay(day.date));
const plural = (n, one, many) => `${num.format(n)} ${n === 1 ? one : many}`;

function cardsFor(s) {
  return [
    {
      label: "Total contributions",
      value: num.format(s.total),
      hint: s.activeDays ? `across ${plural(s.activeDays, "active day", "active days")}` : "No activity yet",
    },
    {
      label: "Current streak",
      value: plural(s.current, "day", "days"),
      hint: s.current
        ? `${plural(s.currentSum, "contribution", "contributions")} in this streak`
        : s.lastActive
          ? `last active ${fmt(s.lastActive)}`
          : "No activity yet",
    },
    {
      label: "Longest streak",
      value: plural(s.longest, "day", "days"),
      hint: s.longestStart
        ? shortDate.formatRange(parseDay(s.longestStart.date), parseDay(s.longestEnd.date))
        : "No activity yet",
    },
    {
      label: "Busiest day",
      value: num.format(s.best.count),
      hint: `${s.best.count === 1 ? "contribution" : "contributions"} on ${fmt(s.best)}`,
    },
  ];
}

// ---------------------------------------------------------------- fonts

// Google Fonts subsets a family to just the characters passed in `text`, so each
// embedded font is a few KB. Any failure falls back to the system font stacks below.
async function embedFont(family, weight, text) {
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

// ---------------------------------------------------------------- layout

const WIDTH = 840;
const GAP = 16;
const CARD_W = (WIDTH - GAP * 3) / 4;
const PAD = 20;
const CARD_TOP = 82;
const CARD_H = 142;
const HEIGHT = CARD_TOP + CARD_H + 2;

// Rough Inter advance widths (in em) for wrapping the third line; errs wide so text
// never overflows a card.
function textWidth(text, size) {
  let em = 0;
  for (const ch of text) {
    if (ch === " ") em += 0.28;
    else if (/[il.,:'|!]/.test(ch)) em += 0.3;
    else if (/[mwMW]/.test(ch)) em += 0.88;
    else if (/[A-Z0-9–]/.test(ch)) em += 0.66;
    else em += 0.58;
  }
  return em * size;
}

// One line if it fits; otherwise the two-line split with the most even widths, so a
// lone word ("streak", "2026") is never left on the second line.
function wrap(text, size, maxWidth) {
  if (textWidth(text, size) <= maxWidth) return [text];
  const words = text.split(" ");
  let best = [text];
  let bestWidth = Infinity;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const widest = Math.max(...lines.map((l) => textWidth(l, size)));
    if (widest < bestWidth) {
      best = lines;
      bestWidth = widest;
    }
  }
  return best;
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function renderSvg(theme, cards, fontCss, summary) {
  const c = THEMES[theme];
  const sans = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
  const mono = "'DM Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

  const cardSvg = cards
    .map((card, i) => {
      const x = i * (CARD_W + GAP);
      const hintLines = wrap(card.hint, 12, CARD_W - PAD * 2);
      // Same stagger as the site: cards fade up 0.2s + 0.08s apart.
      return `
  <g class="rise" style="animation-delay:${(0.2 + i * 0.08).toFixed(2)}s">
    <rect x="${x + 0.5}" y="${CARD_TOP + 0.5}" width="${CARD_W - 1}" height="${CARD_H - 1}" rx="12" fill="none" stroke="${c.border}"/>
    <text x="${x + PAD}" y="${CARD_TOP + PAD + 14}" class="label">${esc(card.label)}</text>
    <text x="${x + PAD}" y="${CARD_TOP + PAD + 58}" class="value">${esc(card.value)}</text>
    <text x="${x + PAD}" y="${CARD_TOP + PAD + 84}" class="hint">${hintLines
      .map((line, j) => `<tspan x="${x + PAD}" dy="${j ? 16 : 0}">${esc(line)}</tspan>`)
      .join("")}</text>
  </g>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="title desc">
  <title id="title">GitHub contributions for @${esc(USER)}</title>
  <desc id="desc">${esc(summary)}</desc>
  <style>
    ${fontCss}
    .eyebrow { font: 400 12px ${mono}; letter-spacing: 2.4px; fill: ${c.muted}; }
    .handle { font: 400 12px ${mono}; letter-spacing: 1.8px; fill: ${c.accent}; }
    .title { font: 800 30px ${sans}; letter-spacing: -0.75px; fill: ${c.strong}; }
    .label { font: 500 14px ${sans}; fill: ${c.muted}; }
    .value { font: 800 30px ${sans}; letter-spacing: -0.75px; fill: ${c.strong}; font-variant-numeric: tabular-nums; }
    .hint { font: 400 12px ${sans}; fill: ${c.muted}; }
    /* Plays once when the image loads, like the site's scroll reveal. */
    .rise { animation: rise 0.9s cubic-bezier(0.16, 1, 0.3, 1) both; }
    @keyframes rise { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) { .rise { animation: none; } }
  </style>
  <g class="rise">
    <text x="0" y="14" class="eyebrow">ON GITHUB</text>
    <text x="0" y="56" class="title">A year of contributions</text>
    <text x="${WIDTH}" y="52" text-anchor="end" class="handle">@${esc(USER.toUpperCase())} ↗</text>
  </g>${cardSvg}
</svg>
`;
}

// ---------------------------------------------------------------- main

const days = await fetchDays();
const stats = computeStats(days);
const cards = cardsFor(stats);

const monoText = `ON GITHUB @${USER.toUpperCase()} ↗`;
const fontCss = (
  await Promise.all([
    embedFont("Inter", 400, cards.map((k) => k.hint).join("")),
    embedFont("Inter", 500, cards.map((k) => k.label).join("")),
    embedFont("Inter", 800, `A year of contributions${cards.map((k) => k.value).join("")}`),
    embedFont("DM Mono", 400, monoText),
  ])
).join("");

const summary =
  `${num.format(stats.total)} contributions in the last 12 months across ${num.format(stats.activeDays)} active days. ` +
  `Current streak ${cards[1].value}, longest streak ${cards[2].value}, busiest day ${num.format(stats.best.count)} contributions on ${fmt(stats.best)}.`;

await mkdir(OUT_DIR, { recursive: true });
for (const theme of Object.keys(THEMES)) {
  const file = join(OUT_DIR, `github-stats-${theme}.svg`);
  await writeFile(file, renderSvg(theme, cards, fontCss, summary));
  console.log(`Wrote ${file}`);
}
console.log(summary);
