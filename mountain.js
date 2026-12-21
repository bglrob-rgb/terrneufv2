// =========================================================
// Terreneuf: the "Piste map & snow" tab.
//  1. A simple drawn map of La Clusaz's five ski areas. Tap one for tips.
//  2. Live weather at three altitudes from Open-Meteo (free, no key needed).
//  3. "Where to ski today": a rule of thumb from that weather.
// Nothing here comes from the Google Sheet.
// =========================================================

// ---------- 1. The five areas ----------
// x, y = where each area sits on the drawing (not to scale). h = how tall its peak is drawn.
const AREAS = [
  { id: "balme", name: "Balme", x: 690, y: 135, h: 115, best: "Experts, steeps, off-piste",
    tip: "The high one, up to about 2,600 m. Most snow-sure, steepest, and the best off-piste. Furthest from the village, so go early. Lapiaz is the classic black." },
  { id: "aiguille", name: "L'Aiguille", x: 510, y: 185, h: 90, best: "Long reds, snow park",
    tip: "The busy hub above the village, with the snow park. The long red down the Combe du Fernuy is the one to do. Links on to Balme." },
  { id: "etale", name: "L'Étale", x: 430, y: 320, h: 70, best: "Quieter intermediate runs",
    tip: "Usually quieter. Good intermediate skiing, with some steeper north-west-facing slopes that keep their snow. Links across to Manigod." },
  { id: "beauregard", name: "Beauregard", x: 200, y: 175, h: 70, best: "Warm-ups, trees, sunset",
    tip: "Gentle, close to the village by cable car. Good warm-up: the Torchère red is often the best-groomed run in the resort. Decent tree skiing too." },
  { id: "manigod", name: "Manigod", x: 220, y: 320, h: 60, best: "Snowy or flat-light days",
    tip: "Croix Fry and Merdassier. Tree-lined runs that you can still see on in bad weather. The long Guy Périllat blue; La Noire is the black back towards La Clusaz." },
];

function peakPath(a) {
  // A jagged mountain: wide base, two shoulders, one summit.
  const w = a.h * 1.5;
  return `M${a.x - w} ${a.y + 40} L${a.x - w * 0.45} ${a.y - a.h * 0.45} L${a.x - w * 0.25} ${a.y - a.h * 0.3}
          L${a.x} ${a.y - a.h} L${a.x + w * 0.3} ${a.y - a.h * 0.4} L${a.x + w * 0.5} ${a.y - a.h * 0.55} L${a.x + w} ${a.y + 40} Z`;
}
function snowCap(a) {
  const w = a.h * 1.5;
  return `M${a.x - w * 0.3} ${a.y - a.h * 0.58} L${a.x} ${a.y - a.h} L${a.x + w * 0.22} ${a.y - a.h * 0.6}
          L${a.x + w * 0.1} ${a.y - a.h * 0.66} L${a.x - w * 0.05} ${a.y - a.h * 0.55} L${a.x - w * 0.18} ${a.y - a.h * 0.64} Z`;
}

function drawMap() {
  const svg = `
    <svg class="map" viewBox="0 0 820 440" role="img" aria-label="Simple map of the five La Clusaz ski areas around the village">
      <rect width="820" height="440" fill="#eef3f9"/>
      <!-- valley floor -->
      <path d="M0 400 Q410 350 820 400 L820 440 L0 440 Z" fill="#dce6f2"/>
      <!-- Pass 1: all the mountains (back ones first, so front ones overlap them) -->
      ${AREAS.map(a => `
        <g class="area" data-id="${a.id}" tabindex="0" role="button" aria-label="${a.name}: ${a.best}">
          <path d="${peakPath(a)}" fill="#1c3f73"/>
          <path d="${snowCap(a)}" fill="#ffffff"/>
        </g>`).join("")}
      <!-- Pass 2: all the labels on top, so no mountain can cover a name -->
      ${AREAS.map(a => `
        <g class="area-label" data-id="${a.id}">
          <text x="${a.x}" y="${a.y + 58}" text-anchor="middle" class="map-name">${a.name}</text>
          <text x="${a.x}" y="${a.y + 75}" text-anchor="middle" class="map-best">${a.best}</text>
        </g>`).join("")}
      <!-- the village -->
      <g>
        <circle cx="350" cy="250" r="9" fill="#d6402b"/>
        <text x="350" y="276" text-anchor="middle" class="map-name">La Clusaz village</text>
        <text x="350" y="293" text-anchor="middle" class="map-best">1,100 m</text>
      </g>
      <text x="810" y="430" text-anchor="end" class="map-note">Not to scale</text>
    </svg>`;
  document.getElementById("piste-map").innerHTML = svg;

  const tipBox = document.getElementById("area-tip");
  function showArea(id) {
    const a = AREAS.find(x => x.id === id);
    document.querySelectorAll(".area").forEach(g => g.classList.toggle("on", g.dataset.id === id));
    tipBox.innerHTML = `<h4>${a.name}</h4><p><strong>Best for:</strong> ${a.best}.</p><p>${a.tip}</p>`;
  }
  document.querySelectorAll(".area, .area-label").forEach(g => {
    g.addEventListener("click", () => showArea(g.dataset.id));
    g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showArea(g.dataset.id); } });
  });
  showArea("balme");
}


// ---------- 2. Live weather at three altitudes ----------
const LEVELS = [
  { name: "Village", m: 1100 },
  { name: "Mid-mountain", m: 1800 },
  { name: "Top (Balme)", m: 2500 },
];

// Open-Meteo describes the weather with a number; this turns it into words.
function weatherWords(code) {
  if (code === 0) return "Clear";
  if (code <= 2) return "Mostly sunny";
  if (code === 3) return "Cloudy";
  if (code === 45 || code === 48) return "Fog";
  if (code >= 51 && code <= 67) return "Rain or drizzle";
  if (code >= 71 && code <= 77) return "Snow";
  if (code >= 80 && code <= 82) return "Showers";
  if (code === 85 || code === 86) return "Snow showers";
  if (code >= 95) return "Storms";
  return "Mixed";
}

async function loadWeather() {
  const box = document.getElementById("weather");
  // One request asks for all three altitudes at the same spot.
  const params = new URLSearchParams({
    latitude: "45.904,45.904,45.904",
    longitude: "6.424,6.424,6.424",
    elevation: LEVELS.map(l => l.m).join(","),
    current: "temperature_2m,wind_speed_10m,weather_code",
    daily: "snowfall_sum,temperature_2m_min,temperature_2m_max,wind_speed_10m_max,weather_code",
    hourly: "freezing_level_height",
    past_days: "1",
    forecast_days: "4",
    timezone: "Europe/Paris",
  });
  try {
    const response = await fetch("https://api.open-meteo.com/v1/forecast?" + params);
    if (!response.ok) throw new Error(response.status);
    const sites = await response.json();     // a list: one entry per altitude

    // daily[0] is yesterday (past_days=1), daily[1] is today, then the next 3 days.
    box.innerHTML = `
      <div class="levels">
        ${sites.map((s, i) => `
          <article class="card level">
            <h4>${LEVELS[i].name} · ${LEVELS[i].m.toLocaleString("en-GB")} m</h4>
            <p class="temp">${Math.round(s.current.temperature_2m)}°C</p>
            <p>${weatherWords(s.current.weather_code)} · wind ${Math.round(s.current.wind_speed_10m)} km/h</p>
            <p class="muted">Fresh snow, last 24h: ${s.daily.snowfall_sum[0].toFixed(0)} cm</p>
          </article>`).join("")}
      </div>
      <h3>Next few days at mid-mountain</h3>
      <div class="days">
        ${sites[1].daily.time.slice(1).map((t, i) => {
          const d = i + 1;
          return `<div class="day">
            <strong>${niceDate(t)}</strong>
            <span>${weatherWords(sites[1].daily.weather_code[d])}</span>
            <span>${Math.round(sites[1].daily.temperature_2m_min[d])}° to ${Math.round(sites[1].daily.temperature_2m_max[d])}°</span>
            <span class="${sites[1].daily.snowfall_sum[d] >= 1 ? "snow" : "muted"}">${sites[1].daily.snowfall_sum[d].toFixed(0)} cm snow</span>
          </div>`;
        }).join("")}
      </div>`;
    showPick(sites);
  } catch (error) {
    box.innerHTML = `<div class="card">Couldn't reach the weather service. Try the links below.</div>`;
    document.getElementById("pick").textContent = "";
  }
}


// ---------- 3. Where to ski today ----------
// A rule of thumb, not a guarantee: always check which lifts are open.
function showPick(sites) {
  const top = sites[2], mid = sites[1];
  const freshSnow = top.daily.snowfall_sum[0];               // last 24 hours, at the top
  const snowingToday = mid.daily.snowfall_sum[1] >= 3;
  const topWind = top.daily.wind_speed_10m_max[1];
  const noonIndex = 24 + 12;                                   // hourly data starts yesterday at 00:00
  const freezingLevel = mid.hourly.freezing_level_height[noonIndex];
  const code = mid.current.weather_code;
  const poorVisibility = code === 45 || code === 48 || (code >= 71 && code <= 86);

  let pick;
  if (topWind >= 50) {
    pick = `Windy up high (gusts to ${Math.round(topWind)} km/h). The top lifts at Balme may shut: stick to Beauregard, L'Étale and Manigod.`;
  } else if (snowingToday || poorVisibility) {
    pick = "Snowing or flat light. Head for the trees: Manigod and Beauregard, where you can still see the slope.";
  } else if (freshSnow >= 10) {
    pick = `Powder day: ${Math.round(freshSnow)} cm fell up top in the last 24 hours. Balme first thing, before it's tracked out. Off-piste only with a guide.`;
  } else if (freezingLevel > 2200) {
    pick = `Warm: freezing level around ${Math.round(freezingLevel / 100) * 100} m. Ski Balme and the north-facing slopes of L'Étale in the morning, and come down before it turns slushy.`;
  } else {
    pick = "Clear and cold. Balme in the morning while it's quiet, then L'Aiguille and L'Étale after lunch. Beauregard for the last run and the sunset.";
  }
  document.getElementById("pick").innerHTML = `<h4>Where to ski today</h4><p>${pick}</p><p class="muted">A rule of thumb from the forecast. Check the lift status before you set off.</p>`;
}

drawMap();
loadWeather();
