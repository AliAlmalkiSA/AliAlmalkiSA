// Contribution data and stats, computed with the same rules as the GitHub section on
// alialmalki.sa/about so the README and the site always agree.

// Public, CORS-enabled mirror of GitHub's contribution calendar — the same source the
// website uses. No token needed.
const apiUrl = (user) => `https://github-contributions-api.jogruber.de/v4/${user}?y=last`;

export const parseDay = (iso) => new Date(`${iso}T00:00:00Z`);

export async function fetchDays(user) {
  const res = await fetch(apiUrl(user));
  if (!res.ok) throw new Error(`Contributions API answered HTTP ${res.status}`);
  const json = await res.json();
  const today = new Date().toISOString().slice(0, 10);
  const days = (json.contributions || []).filter((d) => d.date <= today);
  if (!days.length) throw new Error("Contributions API returned no days");
  return days;
}

export function computeStats(days) {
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
