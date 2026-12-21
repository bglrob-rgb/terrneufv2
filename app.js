// =========================================================
// Terreneuf: the behaviour of the site.
//  1. Tabs: show the section named in the address (#today, #food...)
//  2. "Who are you?": remember which guest is using this phone
//  3. Today: build that person's day from the sheet data
// =========================================================

// ---------- 1. Tabs ----------
const sections = document.querySelectorAll("main section");
const links = document.querySelectorAll("nav a");

function showSection() {
  const wanted = location.hash.slice(1) || "today";
  sections.forEach(section => { section.hidden = section.id !== wanted; });
  links.forEach(link => {
    if (link.getAttribute("href") === "#" + wanted) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  window.scrollTo(0, 0);
}
showSection();
window.addEventListener("hashchange", showSection);


// ---------- Small helpers ----------

// Text from the sheet is never trusted as HTML: esc() turns < > & " ' into safe codes.
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// "2026-12-28" → "Mon 28 Dec". We add T12:00 so the date can't slip a day in any time zone.
function niceDate(iso, long) {
  const d = new Date(iso + "T12:00:00");
  return d.toLocaleDateString("en-GB", long
    ? { weekday: "long", day: "numeric", month: "long" }
    : { weekday: "short", day: "numeric", month: "short" });
}

// Today's date on this phone, as "YYYY-MM-DD".
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Remember things on this phone only (who you are). Wrapped in try because some browsers block it.
const store = {
  get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* ignore */ } },
  remove(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } },
};


// ---------- 2 & 3. Who are you? and Today ----------
let DATA = null;                                // everything from the sheet, filled in by start()
let me = store.get("terreneuf.me");             // the id of the person on this phone, e.g. "livvy"
let day = null;                                 // the day being looked at, e.g. "2026-12-29"

const todayBox = document.getElementById("today-content");
const statusLine = document.getElementById("data-status");

async function start() {
  todayBox.innerHTML = `<div class="card soon">Loading the plan from the sheet…</div>`;
  try {
    const result = await loadAll();
    DATA = result.data;
    const time = new Date(result.savedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    statusLine.textContent = result.offline
      ? `No signal: showing the copy saved on this phone at ${time}.`
      : `Live from the sheet · loaded at ${time}`;

    // Start on today if it's a trip day, otherwise the first day of the trip.
    const tripDays = DATA.days.map(d => d.date);
    day = tripDays.includes(todayISO()) ? todayISO() : tripDays[0];
    if (!DATA.people.some(p => p.id === me)) me = null;   // forget a name that's no longer in the sheet
    renderToday();
  } catch (error) {
    todayBox.innerHTML = `<div class="card">Couldn't load the plan. Check your signal and refresh the page.</div>`;
    statusLine.textContent = "";
  }
}

function renderToday() {
  if (!me) return renderPicker();

  const person = DATA.people.find(p => p.id === me);
  const dayRow = DATA.days.find(d => d.date === day) || {};

  todayBox.innerHTML = `
    <div class="hello">
      <p>Bonjour <strong>${esc(person.name)}</strong> · <button class="link" id="change-me">Not you?</button></p>
    </div>
    <div class="chips" role="tablist" aria-label="Choose a day">
      ${DATA.days.map(d => `
        <button class="chip" data-day="${esc(d.date)}" aria-pressed="${d.date === day}">
          ${esc(niceDate(d.date))}${d.date === todayISO() ? " · today" : ""}
        </button>`).join("")}
    </div>
    <h3 class="day-title">${esc(niceDate(day, true))}${dayRow.title ? ` · ${esc(dayRow.title)}` : ""}</h3>
    <div class="cards">${dayCards(person, day, dayRow)}</div>
  `;

  document.getElementById("change-me").addEventListener("click", () => {
    me = null;
    store.remove("terreneuf.me");
    renderToday();
  });
  todayBox.querySelectorAll(".chip").forEach(chip => {
    chip.addEventListener("click", () => { day = chip.dataset.day; renderToday(); });
  });
}

function renderPicker() {
  todayBox.innerHTML = `
    <h3>Who are you?</h3>
    <p>Tap your name. This phone will remember it.</p>
    <div class="people">
      ${DATA.people.map(p => `<button class="person" data-id="${esc(p.id)}">${esc(p.name)}</button>`).join("")}
    </div>
  `;
  todayBox.querySelectorAll(".person").forEach(button => {
    button.addEventListener("click", () => {
      me = button.dataset.id;
      store.set("terreneuf.me", me);
      renderToday();
    });
  });
}

// Build the cards for one person on one day.
function dayCards(p, d, dayRow) {
  const cards = [];
  const here = p.arrive_date <= d && d <= p.leave_date;   // dates written YYYY-MM-DD compare correctly as text

  if (!here) {
    const when = d < p.arrive_date ? `You arrive on ${niceDate(p.arrive_date, true)}.` : "You've already headed home.";
    return card("Not at the chalet", `<p>${esc(when)}</p>`);
  }

  // Travel
  if (p.arrive_date === d) {
    cards.push(card("You arrive today", `
      <dl>
        ${row("Flight", [p.flight_in, p.arrive_depart_time && `departs ${p.arrive_depart_time}`].filter(Boolean).join(", "))}
        ${row("Lands", p.arrive_land_time)}
        ${row("Taxi", p.taxi_in)}
      </dl>`, "accent"));
  }
  if (p.leave_date === d) {
    cards.push(card("You leave today", `
      <dl>
        ${row("Taxi from the chalet", p.taxi_out)}
        ${row("Flight", [p.flight_out, p.leave_flight_time && `at ${p.leave_flight_time}`].filter(Boolean).join(" "))}
      </dl>`, "accent"));
  }

  // Skiing: rental kit and guide
  const kit = DATA.kit.find(k => k.id === p.id);
  const ski = [];
  if (kit && kit.renting === "yes") {
    const items = [kit.skis === "yes" && "skis", kit.boots === "yes" && "boots", kit.helmet === "yes" && `helmet${kit.helmet_size ? ` (${kit.helmet_size})` : ""}`].filter(Boolean);
    const list = items.length > 1 ? items.slice(0, -1).join(", ") + " and " + items.at(-1) : items[0];   // "skis, boots and helmet"
    if (kit.delivery_date === d) ski.push(`Your rental ${esc(list)} arrive at the chalet this morning from ${esc(kit.shop)}.`);
    if (kit.ski_from <= d && d <= kit.ski_to) ski.push(`Ski day ${dayNumber(kit.ski_from, d)} of ${esc(kit.ski_days)} on your rental kit.`);
    if (kit.return_date === d) ski.push(`Leave your rental kit out this morning: ${esc(kit.shop)} collect it from the chalet.`);
    if (kit.own_boots === "yes" && kit.delivery_date === d) ski.push("Remember you're bringing your own boots.");
  }
  if (dayRow.guide) {
    const guide = DATA.contacts.find(c => c.name === dayRow.guide);
    ski.push(`${esc(dayRow.guide)} is guiding today: ${esc(dayRow.guide_type || "")}${dayRow.guide_group ? `. Group: ${esc(dayRow.guide_group)}` : ""}.`
      + (guide && guide.phone ? ` Phone: <a href="tel:${esc(guide.phone.replace(/\s/g, ""))}">${esc(guide.phone)}</a>` : ""));
  }
  if (ski.length) cards.push(card("Skiing", ski.map(s => `<p>${s}</p>`).join("")));

  // Food: breakfast, lunch, dinner
  const food = [];
  const bakery = DATA.bakery.find(b => b.date === d);
  if (bakery && (Number(bakery.croissants_ordered) || Number(bakery.pain_au_chocolat_ordered))) {
    food.push(`<p><strong>Breakfast</strong> · ${esc(bakery.bread)}, ${esc(bakery.croissants_ordered)} croissants and ${esc(bakery.pain_au_chocolat_ordered)} pains au chocolat, delivered by ${esc(bakery.delivered_by)}.</p>`);
  }
  DATA.meals.filter(m => m.date === d).forEach(m => {
    if (m.meal === "dinner" && p.leave_date === d) return;             // you've gone by dinner time
    const showWhere = m.where && m.where !== "Chalet" && !m.what.includes(m.where);   // don't say the place twice
    const bits = [showWhere && m.where, m.time, m.cook_or_booked_by && (m.in_or_out === "out" ? `booked by ${m.cook_or_booked_by}` : m.cook_or_booked_by)].filter(Boolean);
    food.push(`<p><strong>${m.meal === "lunch" ? "Lunch" : "Dinner"}</strong> · ${esc(m.what)}${bits.length ? ` <span class="muted">(${esc(bits.join(" · "))})</span>` : ""}</p>`);
  });
  if (food.length) cards.push(card("Food", food.join("")));

  // Jobs
  let jobs;
  if (p.on_rota !== "yes") {
    jobs = "<p>No jobs for you this week. Put your feet up.</p>";
  } else {
    const mine = DATA.rota.filter(r => r.date === d && (r.person === p.id || r.person === "everyone"));
    jobs = mine.length
      ? mine.map(r => `<p><strong>${esc(r.job)}</strong>${r.notes ? ` <span class="muted">(${esc(r.notes)})</span>` : ""}</p>`).join("")
      : "<p>No jobs today. Enjoy it.</p>";
  }
  cards.push(card("Your jobs", jobs));

  // Room and who's in
  const tonight = DATA.people.filter(x => x.arrive_date <= d && d < x.leave_date);
  cards.push(card("At the chalet", `
    <p>${p.room ? `You're in <strong>${esc(p.room)}</strong>.` : "Your room is still to be confirmed."}</p>
    ${d < p.leave_date ? `<p>${tonight.length} sleeping here tonight: ${esc(tonight.map(x => x.name).join(", "))}.</p>` : ""}
  `));

  return cards.join("");
}

// Little HTML builders
function card(title, body, style) {
  return `<article class="card ${style || ""}"><h4>${esc(title)}</h4>${body}</article>`;
}
function row(label, value) {
  return value ? `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>` : "";
}
function dayNumber(from, d) {
  return Math.round((new Date(d + "T12:00:00") - new Date(from + "T12:00:00")) / 86400000) + 1;
}

start();
