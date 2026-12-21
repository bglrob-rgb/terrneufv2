// =========================================================
// Terreneuf: the whole-group pages.
// The Today page (app.js) shows one person's day. These show
// everyone at once, from the same sheet data (DATA):
//   Day by day · Travel · Skiing · Food · Rooms & jobs · Chalet
// renderPages() is called by app.js once the data has loaded.
// =========================================================

// Helpers shared by the pages
const nameOf = id => (DATA.people.find(p => p.id === id) || {}).name || id;
const names = list => list.map(p => p.name).join(", ");
const sleepingOn = d => DATA.people.filter(p => p.arrive_date <= d && d < p.leave_date);
const yes = v => String(v).toLowerCase() === "yes";

function renderPages() {
  renderPlan();
  renderTravel();
  renderSkiing();
  renderFood();
  renderRooms();
  renderChalet();
}


// ---------- Day by day ----------
function renderPlan() {
  const box = document.getElementById("plan-content");
  box.innerHTML = DATA.days.map(day => {
    const d = day.date;
    const arriving = DATA.people.filter(p => p.arrive_date === d);
    const leaving = DATA.people.filter(p => p.leave_date === d);
    const meals = DATA.meals.filter(m => m.date === d);
    const bakery = DATA.bakery.find(b => b.date === d);
    const tonight = sleepingOn(d);
    const lines = [];

    if (arriving.length) lines.push(["Arriving", arriving.map(p => `${p.name}${p.arrive_land_time ? ` (lands ${p.arrive_land_time})` : ""}`).join(", ")]);
    if (leaving.length) lines.push(["Leaving", leaving.map(p => `${p.name}${p.taxi_out ? ` (taxi ${p.taxi_out})` : ""}`).join(", ")]);
    if (day.kit) lines.push(["Ski kit", day.kit]);
    if (day.guide) lines.push(["Guide", `${day.guide}: ${day.guide_type || ""}${day.guide_group ? `, group ${day.guide_group}` : ""}`]);
    if (bakery && (Number(bakery.croissants_ordered) || Number(bakery.pain_au_chocolat_ordered))) {
      lines.push(["Breakfast", `${bakery.bread}, ${bakery.croissants_ordered} croissants, ${bakery.pain_au_chocolat_ordered} pains au chocolat (${bakery.delivered_by})`]);
    }
    meals.forEach(m => lines.push([m.meal === "lunch" ? "Lunch" : "Dinner", mealLine(m)]));
    if (day.notes) lines.push(["Notes", day.notes]);
    if (tonight.length) lines.push(["Sleeping here", `${tonight.length}: ${names(tonight)}`]);

    return `
      <article class="card plan-day" id="day-${esc(d)}">
        <h4>${esc(niceDate(d, true))}${day.title ? ` · ${esc(day.title)}` : ""}</h4>
        <dl class="facts">${lines.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
      </article>`;
  }).join("");
}

// "Bistro des Cimes, 19:30, booked by Ben" — leaving out whatever is blank
function mealLine(m) {
  const where = m.where && m.where !== "Chalet" && !m.what.includes(m.where) ? m.where : "";
  const who = m.cook_or_booked_by ? (m.in_or_out === "out" ? `booked by ${m.cook_or_booked_by}` : `cooking: ${m.cook_or_booked_by}`) : "";
  const size = m.booked_for ? `table for ${m.booked_for}` : "";
  return [m.what, where, m.time, size, who].filter(Boolean).join(", ");
}


// ---------- Travel ----------
// People who share a date and a taxi time are one group.
function groupBy(list, keyOf) {
  const groups = new Map();
  list.forEach(item => {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  });
  return [...groups.values()];
}

function renderTravel() {
  const box = document.getElementById("travel-content");
  const byArrival = [...DATA.people].sort((a, b) => (a.arrive_date + a.arrive_land_time).localeCompare(b.arrive_date + b.arrive_land_time));
  const byDeparture = [...DATA.people].sort((a, b) => (a.leave_date + a.taxi_out).localeCompare(b.leave_date + b.taxi_out));

  const arrivals = groupBy(byArrival, p => p.arrive_date + "|" + p.taxi_in);
  const departures = groupBy(byDeparture, p => p.leave_date + "|" + p.taxi_out);

  const flightList = (group, flight, time, label) => group.map(p => {
    const bits = [p[flight], p[time] ? `${label} ${p[time]}` : ""].filter(Boolean).map(esc);
    return `<li><strong>${esc(p.name)}</strong>${bits.length ? " · " + bits.join(" · ") : ""}</li>`;
  }).join("");

  box.innerHTML = `
    <h3>Getting there</h3>
    <div class="cards">
      ${arrivals.map(g => `
        <article class="card">
          <h4>${esc(niceDate(g[0].arrive_date))} · taxi: ${esc(g[0].taxi_in || "TBC")}</h4>
          <ul class="plain">${flightList(g, "flight_in", "arrive_land_time", "lands")}</ul>
        </article>`).join("")}
    </div>
    <h3>Going home</h3>
    <div class="cards">
      ${departures.map(g => `
        <article class="card">
          <h4>${esc(niceDate(g[0].leave_date))} · taxi from the chalet ${esc(g[0].taxi_out || "TBC")}</h4>
          <ul class="plain">${flightList(g, "flight_out", "leave_flight_time", "flies")}</ul>
        </article>`).join("")}
    </div>
    <p class="muted">${DATA.people.every(p => yes(p.transfer_sorted)) ? "All transfers are booked." : `Transfers still to book: ${esc(names(DATA.people.filter(p => !yes(p.transfer_sorted))))}.`}</p>`;
}


// ---------- Skiing ----------
function renderSkiing() {
  const box = document.getElementById("skiing-content");
  const guideDays = DATA.days.filter(d => d.guide);
  const renters = DATA.kit.filter(k => yes(k.renting));
  const ownKit = DATA.kit.filter(k => !yes(k.renting)).map(k => nameOf(k.id));
  const noPass = DATA.people.filter(p => !yes(p.ski_pass_sorted));
  const shop = renters[0] ? renters[0].shop : "";
  const deliveries = groupBy(renters, k => k.delivery_date);
  const tick = v => (yes(v) ? "✓" : "");

  box.innerHTML = `
    <h3>Guide days</h3>
    <div class="cards">
      ${guideDays.length ? guideDays.map(d => {
        const g = DATA.contacts.find(c => c.name === d.guide);
        return `<article class="card">
          <h4>${esc(niceDate(d.date, true))}</h4>
          <p><strong>${esc(d.guide)}</strong> · ${esc(d.guide_type || "")}</p>
          <p class="muted">Group: ${esc(d.guide_group || "TBC")}${g && g.phone ? ` · <a href="tel:${esc(g.phone.replace(/\s/g, ""))}">${esc(g.phone)}</a>` : ""}</p>
        </article>`;
      }).join("") : `<p>No guide days booked yet.</p>`}
    </div>

    <h3>Rental kit</h3>
    <p>From <strong>${esc(shop)}</strong>${renters[0] && renters[0].order_status ? ` · ${esc(renters[0].order_status)}` : ""}. Delivered to the chalet and collected from it.</p>
    <div class="cards">
      ${deliveries.map(group => `
        <article class="card">
          <h4>Delivery · ${esc(niceDate(group[0].delivery_date, true))} morning</h4>
          <p>${esc(group.map(k => nameOf(k.id)).join(", "))}</p>
          <p class="muted">Collected ${esc(niceDate(group[0].return_date, true))} morning</p>
        </article>`).join("")}
    </div>
    <div class="scroll">
      <table class="stack">
        <thead><tr><th>Who</th><th>Level</th><th>Skis</th><th>Boots</th><th>Helmet</th><th>Height</th><th>Shoe (EU)</th><th>Ski days</th></tr></thead>
        <tbody>
          ${renters.map(k => {
            const p = DATA.people.find(x => x.id === k.id) || {};
            return `<tr>
              <td data-l="Who"><strong>${esc(nameOf(k.id))}</strong></td>
              <td data-l="Level">${esc(p.ski_level || "")}</td>
              <td data-l="Skis">${tick(k.skis)}</td>
              <td data-l="Boots">${yes(k.boots) ? "✓" : yes(k.own_boots) ? "Own" : ""}</td>
              <td data-l="Helmet">${yes(k.helmet) ? `✓ ${esc(k.helmet_size)}` : ""}</td>
              <td data-l="Height">${k.height_cm ? esc(k.height_cm) + " cm" : ""}</td>
              <td data-l="Shoe (EU)">${esc(k.shoe_eu)}${k.mondopoint ? ` <span class="muted">(${esc(k.mondopoint)})</span>` : ""}</td>
              <td data-l="Ski days">${esc(k.ski_days)} <span class="muted">(${esc(niceDate(k.ski_from))} to ${esc(niceDate(k.ski_to))})</span></td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
    </div>
    ${ownKit.length ? `<p class="muted">Bringing their own kit: ${esc(ownKit.join(", "))}.</p>` : ""}

    <h3>Ski passes</h3>
    <p>${noPass.length ? `Not sorted yet for: ${esc(names(noPass))}.` : "Everyone's pass is sorted."}</p>`;
}


// ---------- Food ----------
function renderFood() {
  const box = document.getElementById("food-content");
  const days = DATA.days.map(d => d.date).filter(d => DATA.meals.some(m => m.date === d));

  box.innerHTML = `
    <h3>Lunches and dinners</h3>
    <div class="scroll">
      <table class="stack">
        <thead><tr><th>Day</th><th>Meal</th><th>What</th><th>Where and when</th><th>Who</th><th>Status</th></tr></thead>
        <tbody>
          ${days.map(d => DATA.meals.filter(m => m.date === d).map(m => `
            <tr>
              <td data-l="Day">${esc(niceDate(d))}</td>
              <td data-l="Meal">${m.meal === "lunch" ? "Lunch" : "Dinner"}</td>
              <td data-l="What"><strong>${esc(m.what)}</strong>${m.notes ? `<br><span class="muted">${esc(m.notes)}</span>` : ""}</td>
              <td data-l="Where and when">${esc([m.what.includes(m.where) ? "" : m.where, m.time].filter(Boolean).join(", "))}${m.booked_for ? ` <span class="muted">(${esc(m.booked_for)} people)</span>` : ""}</td>
              <td data-l="Who">${esc(m.cook_or_booked_by)}</td>
              <td data-l="Status">${statusPicker(m)}</td>
            </tr>`).join("")).join("")}
        </tbody>
      </table>
    </div>

    <p class="edit-status" id="meals-status" role="status"></p>

    <h3>Bakery order with Melanie</h3>
    <div class="scroll">
      <table class="stack">
        <thead><tr><th>Morning</th><th>Bread</th><th>Croissants</th><th>Pains au chocolat</th></tr></thead>
        <tbody>
          ${DATA.bakery.map(b => `<tr>
            <td data-l="Morning">${esc(niceDate(b.date))}</td>
            <td data-l="Bread">${esc(b.bread)}</td>
            <td data-l="Croissants">${esc(b.croissants_ordered)}</td>
            <td data-l="Pains au chocolat">${esc(b.pain_au_chocolat_ordered)}</td>
          </tr>`).join("")}
        </tbody>
      </table>
    </div>`;

  // Changing a status saves it straight away.
  box.querySelectorAll(".meal-status").forEach(select => {
    select.addEventListener("change", () =>
      applyEdit("meals", { date: select.dataset.date, meal: select.dataset.meal }, { status: select.value }, "meals-status"));
  });
}

// A dropdown for a meal's booking status (the Apps Script only accepts these words).
const MEAL_STATUSES = ["", "Not booked yet", "Booked", "Confirmed", "Shopping ordered", "Cancelled"];
function statusPicker(m) {
  const options = MEAL_STATUSES.includes(m.status) ? MEAL_STATUSES : [...MEAL_STATUSES, m.status];
  return `<select class="meal-status" data-date="${esc(m.date)}" data-meal="${esc(m.meal)}" aria-label="Status of ${esc(m.what)}">
    ${options.map(s => `<option value="${esc(s)}" ${s === m.status ? "selected" : ""}>${s ? esc(s) : "–"}</option>`).join("")}
  </select>`;
}


// ---------- Rooms & jobs ----------
function renderRooms() {
  const box = document.getElementById("rooms-content");
  const assigned = DATA.people.filter(p => p.room);
  const rooms = DATA.rooms.map(r => ({ ...r, who: DATA.people.filter(p => p.room === r.room) }));
  const onRota = DATA.people.filter(p => yes(p.on_rota));
  const count = id => DATA.rota.filter(r => r.person === id).length;

  box.innerHTML = `
    <h3>Rooms</h3>
    ${assigned.length ? `
      <div class="cards">
        ${rooms.map(r => `<article class="card">
          <h4>${esc(r.room)}${r.floor ? ` · ${esc(r.floor)} floor` : ""}</h4>
          <p>${r.who.length ? esc(names(r.who)) : "<span class='muted'>Free</span>"}</p>
          ${r.beds || r.ensuite ? `<p class="muted">${esc([r.beds, yes(r.ensuite) ? "ensuite" : ""].filter(Boolean).join(" · "))}</p>` : ""}
        </article>`).join("")}
      </div>` : `<p class="card soon">Rooms are still to be confirmed.</p>`}

    <h3>Chalet jobs</h3>
    <div class="scroll">
      <table class="stack">
        <thead><tr><th>Day</th><th>Job</th><th>Who</th></tr></thead>
        <tbody>
          ${DATA.rota.map((r, i) => `<tr class="${i > 0 && DATA.rota[i - 1].date !== r.date ? "new-day" : ""}">
            <td data-l="Day">${i === 0 || DATA.rota[i - 1].date !== r.date ? esc(niceDate(r.date)) : ""}</td>
            <td data-l="Job">${esc(r.job)}${r.notes ? ` <span class="muted">(${esc(r.notes)})</span>` : ""}</td>
            <td data-l="Who"><strong>${r.person === "everyone" ? "Everyone" : esc(nameOf(r.person))}</strong>${yes(r.done) ? ` <span class="done-tick">✓ done</span>` : ""}</td>
          </tr>`).join("")}
        </tbody>
      </table>
    </div>
    <h3>Jobs each</h3>
    <div class="tally">
      ${onRota.map(p => `<span><strong>${esc(p.name)}</strong> ${count(p.id)}</span>`).join("")}
    </div>
    <p class="muted">${esc(names(DATA.people.filter(p => !yes(p.on_rota))))} are off the rota.</p>`;
}


// ---------- Chalet ----------
function renderChalet() {
  const box = document.getElementById("chalet-content");
  const categories = [...new Set(DATA.faq.map(f => f.category))];

  box.innerHTML = `
    ${categories.map(c => `
      <h3>${esc(c)}</h3>
      ${DATA.faq.filter(f => f.category === c).map(f => `
        <details class="faq">
          <summary>${esc(f.question)}</summary>
          <p>${f.answer && f.answer.startsWith("TBC") ? `<span class="muted">${esc(f.answer)}</span>` : esc(f.answer)}</p>
        </details>`).join("")}`).join("")}

    <h3>Useful contacts</h3>
    <div class="cards">
      ${DATA.contacts.map(c => `<article class="card">
        <h4>${esc(c.role)}</h4>
        <p><strong>${esc(c.name)}</strong></p>
        <p>${c.phone ? `<a href="tel:${esc(c.phone.replace(/\s/g, ""))}">${esc(c.phone)}</a>` : `<span class="muted">No number yet</span>`}</p>
        ${c.notes ? `<p class="muted">${esc(c.notes)}</p>` : ""}
      </article>`).join("")}
    </div>`;
}
