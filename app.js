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

// ---------- The password screen ----------
// Until the right password is entered, the page shows only the gate (see .locked in style.css).
const gate = document.getElementById("gate");
const gateMessage = document.getElementById("gate-message");

function showGate(message) {
  document.body.classList.add("locked");
  gateMessage.textContent = message || "";
  document.getElementById("password").focus();
}

gate.addEventListener("submit", event => {
  event.preventDefault();                                   // stay on the page; we handle it here
  const typed = document.getElementById("password").value.trim();
  if (!typed) return;
  store.set(KEYS.password, typed);
  gateMessage.textContent = "Checking…";
  start();
});

async function start() {
  const password = store.get(KEYS.password);
  if (!password) return showGate();

  todayBox.innerHTML = `<div class="card soon">Loading the plan from the sheet…</div>`;
  try {
    const result = await loadAll(password);
    document.body.classList.remove("locked");
    document.getElementById("password").value = "";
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
    renderPastryTotals();
    renderPages();                       // the whole-group pages, in pages.js
  } catch (error) {
    if (error.message === "WRONG_PASSWORD") {
      store.remove(KEYS.password);
      return showGate("That password didn't work. Try again.");
    }
    document.body.classList.remove("locked");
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
    ${detailsForm(person)}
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
  todayBox.querySelectorAll(".pastry-choice").forEach(button => {
    button.addEventListener("click", () => choosePastry(button.dataset.choice));
  });

  // Update my details
  const details = document.getElementById("my-details");
  details.addEventListener("toggle", () => { detailsOpen = details.open; });
  document.getElementById("details-form").addEventListener("submit", saveDetails);

  // Jobs: mark done, or hand to someone else
  todayBox.querySelectorAll(".job-done").forEach(button => {
    button.addEventListener("click", () => {
      const r = DATA.rota[button.dataset.i];
      applyEdit("rota", { date: r.date, job: r.job, person: r.person }, { done: r.done === "yes" ? "no" : "yes" }, "jobs-status");
    });
  });
  todayBox.querySelectorAll(".job-hand").forEach(select => {
    select.addEventListener("change", () => {
      const r = DATA.rota[select.dataset.i];
      const to = DATA.people.find(x => x.id === select.value);
      if (!to) return;
      if (!confirm(`Hand "${r.job}" to ${to.name}? It'll show on their page instead.`)) { select.value = ""; return; }
      applyEdit("rota", { date: r.date, job: r.job, person: r.person }, { person: to.id }, "jobs-status");
    });
  });
}

// ---------- Editing from the website ----------
// Every change goes through the Apps Script, which checks it and logs it in WB Changes.
let detailsOpen = false;                        // keep "Update my details" open after saving

async function applyEdit(tab, match, changes, statusId) {
  const say = text => { const el = document.getElementById(statusId); if (el) el.textContent = text; };
  if (!me) { say("Tap your name on the Today page first."); return false; }
  say("Saving…");
  try {
    DATA = await saveEdit(store.get(KEYS.password), me, tab, match, changes);
    renderToday();
    renderPastryTotals();
    renderPages();
    say("Saved. Merci !");
    return true;
  } catch (error) {
    say(`Couldn't save: ${error.message}.`);
    return false;
  }
}

function detailsForm(p) {
  const kit = DATA.kit.find(k => k.id === p.id);
  const renting = kit && kit.renting === "yes";
  const input = (name, label, value, extra) =>
    `<label>${esc(label)}<input name="${name}" value="${esc(value)}" ${extra || ""}></label>`;
  const time = (name, label, value) => input(name, label, value, `type="time"`);
  return `
    <details class="faq edit-details" id="my-details" ${detailsOpen ? "open" : ""}>
      <summary>Update my details</summary>
      <form id="details-form" class="edit-form">
        <fieldset>
          <legend>Getting there · ${esc(niceDate(p.arrive_date))}</legend>
          ${input("flight_in", "Flight", p.flight_in, `placeholder="e.g. EZY2883" autocapitalize="characters"`)}
          ${time("arrive_depart_time", "Takes off", p.arrive_depart_time)}
          ${time("arrive_land_time", "Lands", p.arrive_land_time)}
        </fieldset>
        <fieldset>
          <legend>Going home · ${esc(niceDate(p.leave_date))}</legend>
          ${input("flight_out", "Flight", p.flight_out, `autocapitalize="characters"`)}
          ${time("leave_flight_time", "Takes off", p.leave_flight_time)}
        </fieldset>
        <fieldset>
          <legend>Food and skiing</legend>
          ${input("dietary", "Dietary needs", p.dietary, `placeholder="e.g. vegetarian, no nuts"`)}
          <label>Ski pass sorted?
            <select name="ski_pass_sorted">
              ${["no", "yes"].map(v => `<option value="${v}" ${p.ski_pass_sorted === v ? "selected" : ""}>${v === "yes" ? "Yes" : "Not yet"}</option>`).join("")}
            </select>
          </label>
        </fieldset>
        ${renting ? `
        <fieldset>
          <legend>Rental sizes</legend>
          <p class="muted">The order with ${esc(kit.shop)} is ${esc((kit.order_status || "").toLowerCase() || "in")}. If you change a size, tell Ben too so the shop knows.</p>
          ${input("height_cm", "Height (cm)", kit.height_cm, `inputmode="numeric" data-tab="kit"`)}
          ${input("shoe_eu", "Shoe size (EU)", kit.shoe_eu, `data-tab="kit"`)}
          ${input("mondopoint", "Mondopoint (if you know it)", kit.mondopoint, `data-tab="kit"`)}
          ${kit.helmet === "yes" ? input("helmet_size", "Helmet size", kit.helmet_size, `data-tab="kit"`) : ""}
        </fieldset>` : ""}
        <button type="submit">Save changes</button>
        <p class="edit-status" id="details-status" role="status"></p>
      </form>
    </details>`;
}

// Send only the fields that changed: people fields and kit fields go to their own tabs.
async function saveDetails(event) {
  event.preventDefault();
  const p = DATA.people.find(x => x.id === me);
  const kit = DATA.kit.find(k => k.id === me) || {};
  const changes = { people: {}, kit: {} };
  event.target.querySelectorAll("input, select").forEach(field => {
    const tab = field.dataset.tab || "people";
    const before = (tab === "kit" ? kit : p)[field.name] || "";
    if (field.value.trim() !== before) changes[tab][field.name] = field.value.trim();
  });
  const todo = ["people", "kit"].filter(tab => Object.keys(changes[tab]).length);
  if (!todo.length) { document.getElementById("details-status").textContent = "Nothing has changed."; return; }
  detailsOpen = true;
  for (const tab of todo) {
    if (!(await applyEdit(tab, { id: me }, changes[tab], "details-status"))) return;   // stop at the first problem
  }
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
  if (bakery && atBreakfast(p, d)) cards.push(pastryCard(p, d));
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
    // People who could take a job off you: on the rota and at the chalet that day.
    const others = DATA.people.filter(x => x.id !== p.id && x.on_rota === "yes" && x.arrive_date <= d && d <= x.leave_date);
    jobs = mine.length
      ? mine.map(r => {
          const text = `<p><strong>${esc(r.job)}</strong>${r.notes ? ` <span class="muted">(${esc(r.notes)})</span>` : ""}</p>`;
          if (r.person === "everyone") return text;
          const i = DATA.rota.indexOf(r);
          const done = r.done === "yes";
          return `<div class="job ${done ? "done" : ""}">${text}
            <div class="job-actions">
              <button class="job-done" data-i="${i}" aria-pressed="${done}">${done ? "Done ✓" : "Mark done"}</button>
              ${others.length ? `<select class="job-hand" data-i="${i}" aria-label="Hand ${esc(r.job)} to someone else">
                <option value="">Hand to…</option>
                ${others.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("")}
              </select>` : ""}
            </div>
          </div>`;
        }).join("") + `<p class="edit-status" id="jobs-status" role="status"></p>`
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

// ---------- The pastry ticker ----------
const PASTRIES = { croissant: "Croissant", chocolat: "Pain au chocolat", none: "Nothing for me" };

// You're at breakfast if you slept at the chalet the night before.
function atBreakfast(p, d) { return p.arrive_date < d && d <= p.leave_date; }

// The day before, as "YYYY-MM-DD"
function dayBefore(d) {
  const x = new Date(d + "T12:00:00");
  x.setDate(x.getDate() - 1);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}
// Choices close at 18:00 French time the evening before (the Apps Script checks this too).
function pastriesOpen(d) {
  const nowInFrance = new Date().toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).replace(" ", "T");   // "2026-12-29T17:45:00"
  return nowInFrance < dayBefore(d) + "T18:00";
}
function pastryTally(d) {
  const picks = DATA.pastries.filter(x => x.date === d);
  const count = c => picks.filter(x => x.choice === c).length;
  const eaters = DATA.people.filter(p => atBreakfast(p, d));
  const waiting = eaters.filter(p => !picks.some(x => x.person === p.id));
  return { croissant: count("croissant"), chocolat: count("chocolat"), none: count("none"), waiting };
}

function pastryCard(p, d) {
  const mine = (DATA.pastries.find(x => x.date === d && x.person === p.id) || {}).choice;
  const t = pastryTally(d);
  const totals = `<p class="muted">So far: ${t.croissant} croissant${t.croissant === 1 ? "" : "s"}, ${t.chocolat} pain${t.chocolat === 1 ? "" : "s"} au chocolat.</p>`;
  if (!pastriesOpen(d)) {
    return card("Breakfast pastry", `<p>${mine ? `You picked: <strong>${esc(PASTRIES[mine])}</strong>.` : "You didn't pick one."} Choices for this morning have closed.</p>${totals}`);
  }
  return card("Breakfast pastry", `
    <p>What would you like? Pick by 18:00 on ${esc(niceDate(dayBefore(d)))}.</p>
    <div class="pastry-buttons">
      ${Object.keys(PASTRIES).map(c => `<button class="pastry-choice" data-choice="${c}" aria-pressed="${mine === c}">${PASTRIES[c]}</button>`).join("")}
    </div>
    <p class="pastry-status" id="pastry-status"></p>
    ${totals}`);
}

async function choosePastry(choice) {
  const status = document.getElementById("pastry-status");
  status.textContent = "Saving…";
  try {
    DATA.pastries = await savePastry(store.get(KEYS.password), day, me, choice);
    renderToday();
    renderPastryTotals();
    document.getElementById("pastry-status").textContent = "Saved. Merci !";
  } catch (error) {
    status.textContent = `Couldn't save: ${error.message}. Try again in a moment.`;
  }
}

// On the Food tab: the totals for every morning, and who hasn't picked yet.
function renderPastryTotals() {
  const box = document.getElementById("pastry-totals");
  if (!box) return;
  const days = DATA.bakery.map(b => b.date).filter(d => DATA.people.some(p => atBreakfast(p, d)));
  box.innerHTML = `
    <table class="stack">
      <thead><tr><th>Morning</th><th>Croissants</th><th>Pains au chocolat</th><th>Not picked yet</th></tr></thead>
      <tbody>
        ${days.map(d => {
          const t = pastryTally(d);
          return `<tr>
            <td data-l="Morning">${esc(niceDate(d))}</td>
            <td data-l="Croissants">${t.croissant}</td>
            <td data-l="Pains au chocolat">${t.chocolat}</td>
            <td data-l="Not picked yet">${t.waiting.length ? esc(t.waiting.map(p => p.name).join(", ")) : "Everyone's picked"}</td>
          </tr>`;
        }).join("")}
      </tbody>
    </table>`;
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
