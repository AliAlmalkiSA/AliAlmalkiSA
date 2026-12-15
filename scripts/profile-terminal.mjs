#!/usr/bin/env node
// Draws the profile README as a terminal window that types out a short session —
// whoami, now, stack, live GitHub stats, contact — as assets/terminal-light.svg and
// assets/terminal-dark.svg.
//
// Runs daily in .github/workflows/github-stats.yml so the stats stay current; also
// runs locally with `node scripts/profile-terminal.mjs` (Node 18+, no dependencies).
//
// The typing is CSS only (a README image can't run JavaScript): every character and
// line is hidden until its own animation-delay, played once on load. Under reduced
// motion everything is shown at once.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MONO, embedFont, esc } from "./lib/svg.mjs";
import { fetchDays, computeStats, parseDay } from "./lib/stats.mjs";

const USER = process.env.STATS_USER || process.env.GITHUB_REPOSITORY_OWNER || "AliAlmalkiSA";
const OUT_DIR = process.env.STATS_OUT_DIR || "assets";

// Site palette (Tailwind v4 stone/teal), as a light and a dark terminal.
const THEMES = {
  light: {
    bg: "#fafaf9", // stone-50
    bar: "#f5f5f4", // stone-100
    border: "#e7e5e4", // stone-200
    dots: "#d6d3d1", // stone-300
    prompt: "#00786f", // teal-700
    cmd: "#1c1917", // stone-900
    out: "#57534d", // stone-600
    key: "#79716b", // stone-500
    val: "#1c1917", // stone-900
    acc: "#00786f", // teal-700
    cursor: "#00bba7", // teal-500
  },
  dark: {
    bg: "#0c0a09", // stone-950
    bar: "#1c1917", // stone-900
    border: "#292524", // stone-800
    dots: "#44403b", // stone-700
    prompt: "#00d5be", // teal-400
    cmd: "#fafaf9", // stone-50
    out: "#a6a09b", // stone-400
    key: "#79716b", // stone-500
    val: "#fafaf9", // stone-50
    acc: "#00d5be", // teal-400
    cursor: "#00bba7", // teal-500
  },
};

// ---------------------------------------------------------------- session

const num = new Intl.NumberFormat("en-US");
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const fmt = (day) => shortDate.format(parseDay(day.date));
const plural = (n, one, many) => `${num.format(n)} ${n === 1 ? one : many}`;
const pad = (s, n) => s.padEnd(n, " ");

// Same skills and order as the Skills page on alialmalki.sa.
const STACK = [
  "html", "css", "javascript", "typescript", "react", "vue",
  "php", "laravel", "livewire", "alpine.js", "filament", "tailwind",
  "framer-motion", "gsap", "mysql", "git", "docker", "figma",
];
// 6 per row in 15-character columns: the longest name (framer-motion, 13) keeps a
// two-space gap and the widest row stays inside the window's ~87 columns.
const STACK_PER_ROW = 6;
const STACK_COL = 15;

// Each block is a command and its output; output lines are lists of [text, class].
function sessionFor(s) {
  const stackRows = [];
  for (let i = 0; i < STACK.length; i += STACK_PER_ROW) {
    stackRows.push([[STACK.slice(i, i + STACK_PER_ROW).map((name) => pad(name, STACK_COL)).join("").trimEnd(), "acc"]]);
  }

  const key = (k) => [pad(k, 15), "key"];
  const streak = s.current
    ? `${plural(s.current, "day", "days")} · ${plural(s.currentSum, "contribution", "contributions")}`
    : s.lastActive
      ? `0 days · last active ${fmt(s.lastActive)}`
      : "0 days";
  const longest = s.longestStart
    ? `${plural(s.longest, "day", "days")} · ${shortDate.formatRange(parseDay(s.longestStart.date), parseDay(s.longestEnd.date))}`
    : "0 days";

  return [
    {
      cmd: "whoami",
      out: [
        [["Ali Almalki", "val"], [" — full-stack web developer", "out"]],
        [["Makkah, Saudi Arabia · UTC+3 · ", "out"], ["open to freelance", "acc"]],
      ],
    },
    {
      cmd: "cat now.txt",
      out: [
        [["Building web systems at Umm Al-Qura University since 2019.", "out"]],
        [["Freelancing on the side. M.Sc. in Software Engineering.", "out"]],
      ],
    },
    { cmd: "ls stack/", out: stackRows },
    {
      cmd: "gh stats --last 12m",
      out: [
        [key("contributions"), [num.format(s.total), "val"], [` · across ${plural(s.activeDays, "active day", "active days")}`, "out"]],
        [key("streak"), [streak, "val"]],
        [key("longest"), [longest, "val"]],
        [key("busiest day"), [plural(s.best.count, "contribution", "contributions"), "val"], [` · ${fmt(s.best)}`, "out"]],
      ],
    },
    {
      cmd: "cat contact.txt",
      out: [
        [key("web"), ["alialmalki.sa", "acc"]],
        [key("linkedin"), ["linkedin.com/in/AliAlmalkiSA", "acc"]],
        [key("email"), ["dev.alialmalki@gmail.com", "acc"]],
      ],
    },
  ];
}

// ---------------------------------------------------------------- layout + timing

const WIDTH = 840;
const FONT = 15;
const CHAR_W = FONT * 0.6; // DM Mono advance
const LINE_H = 24;
const PAD_X = 28;
const BAR_H = 40;
const TOP = BAR_H + 34; // first baseline
const PROMPT = "~ $ ";

const T_START = 0.5; // after the window fades in
const T_CHAR = 0.04; // per typed character
const T_ENTER = 0.25; // pause before output appears
const T_LINE = 0.06; // between output lines
const T_BLOCK = 0.45; // before the next command

function renderSvg(theme, session, fontCss, summary) {
  const c = THEMES[theme];
  const parts = [];
  let y = TOP;
  let t = T_START;
  const at = (s) => `animation-delay:${s.toFixed(2)}s`;

  for (const block of session) {
    // Prompt appears, then the command types out one character at a time.
    const chars = [...block.cmd]
      .map((ch, i) => `<tspan class="k" style="${at(t + 0.2 + i * T_CHAR)}">${esc(ch)}</tspan>`)
      .join("");
    parts.push(
      `<text x="${PAD_X}" y="${y}" class="show" style="${at(t)}"><tspan class="prompt">${PROMPT}</tspan><tspan class="cmd">${chars}</tspan></text>`
    );
    t += 0.2 + block.cmd.length * T_CHAR + T_ENTER;
    y += LINE_H;

    for (const line of block.out) {
      const spans = line.map(([text, cls]) => `<tspan class="${cls}">${esc(text)}</tspan>`).join("");
      parts.push(`<text x="${PAD_X}" y="${y}" class="show" style="${at(t)}">${spans}</text>`);
      t += T_LINE;
      y += LINE_H;
    }
    t += T_BLOCK;
    y += LINE_H; // blank line between blocks
  }

  // Final prompt with a cursor that blinks a few times, then stays.
  const cursorX = PAD_X + PROMPT.length * CHAR_W;
  parts.push(`<text x="${PAD_X}" y="${y}" class="show" style="${at(t)}"><tspan class="prompt">${PROMPT}</tspan></text>`);
  parts.push(
    `<rect x="${cursorX}" y="${y - FONT + 2}" width="${CHAR_W}" height="${FONT + 3}" fill="${c.cursor}" class="cursor" style="animation-delay:${t.toFixed(2)}s, ${t.toFixed(2)}s"/>`
  );

  const height = y + 30;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="title desc">
  <title id="title">Ali Almalki — terminal</title>
  <desc id="desc">${esc(summary)}</desc>
  <style>
    ${fontCss}
    text { font: 400 ${FONT}px ${MONO}; white-space: pre; }
    .prompt { fill: ${c.prompt}; font-weight: 500; }
    .cmd { fill: ${c.cmd}; font-weight: 500; }
    .out { fill: ${c.out}; }
    .key { fill: ${c.key}; }
    .val { fill: ${c.val}; font-weight: 500; }
    .acc { fill: ${c.acc}; }
    .title { font-size: 12px; fill: ${c.key}; letter-spacing: 0.5px; }
    .window { animation: fade 0.5s ease-out both; }
    @keyframes fade { from { opacity: 0; transform: translateY(8px); } }
    .show, .k { animation: show 0.01s linear both; }
    @keyframes show { from { visibility: hidden; } to { visibility: visible; } }
    .cursor { animation: show 0.01s linear both, blink 1.1s steps(1) 8; }
    @keyframes blink { 50% { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .window, .show, .k, .cursor { animation: none; } }
  </style>
  <g class="window">
    <rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${height - 1}" rx="12" fill="${c.bg}" stroke="${c.border}"/>
    <path d="M0.5 ${BAR_H} V12.5 A12 12 0 0 1 12.5 0.5 H${WIDTH - 12.5} A12 12 0 0 1 ${WIDTH - 0.5} 12.5 V${BAR_H} Z" fill="${c.bar}"/>
    <line x1="0.5" y1="${BAR_H + 0.5}" x2="${WIDTH - 0.5}" y2="${BAR_H + 0.5}" stroke="${c.border}"/>
    <circle cx="22" cy="20.5" r="6" fill="${c.dots}"/>
    <circle cx="42" cy="20.5" r="6" fill="${c.dots}"/>
    <circle cx="62" cy="20.5" r="6" fill="${c.dots}"/>
    <text x="${WIDTH / 2}" y="25" text-anchor="middle" class="title">ali@makkah: ~</text>
  </g>
  ${parts.join("\n  ")}
</svg>
`;
}

// ---------------------------------------------------------------- main

const stats = computeStats(await fetchDays(USER));
const session = sessionFor(stats);

const allText = [PROMPT, "ali@makkah: ~", ...session.flatMap((b) => [b.cmd, ...b.out.flat().map(([text]) => text)])].join("");
const fontCss = (await Promise.all([embedFont("DM Mono", 400, allText), embedFont("DM Mono", 500, allText)])).join("");

const summary =
  `Ali Almalki, full-stack web developer in Makkah, Saudi Arabia, open to freelance. ` +
  `Building web systems at Umm Al-Qura University since 2019. Stack: ${STACK.join(", ")}. ` +
  `${num.format(stats.total)} contributions in the last 12 months across ${num.format(stats.activeDays)} active days; ` +
  `longest streak ${plural(stats.longest, "day", "days")}. Website alialmalki.sa.`;

await mkdir(OUT_DIR, { recursive: true });
for (const theme of Object.keys(THEMES)) {
  const file = join(OUT_DIR, `terminal-${theme}.svg`);
  await writeFile(file, renderSvg(theme, session, fontCss, summary));
  console.log(`Wrote ${file}`);
}
