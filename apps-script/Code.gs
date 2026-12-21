/**
 * Terreneuf: the small "backend" that lives inside the Google Sheet.
 *
 * Paste this into the sheet via Extensions → Apps Script, set the password in
 * Project Settings → Script properties (name: SITE_PASSWORD), and deploy it as a
 * web app. The website then talks to it instead of reading published CSVs.
 *
 * It does three jobs, and only for someone who sends the right password:
 *   action "load"    → send back every WB tab as rows
 *   action "pastry"  → save someone's croissant / pain au chocolat choice
 *   action "edit"    → change one of the few cells listed in EDITABLE below,
 *                      and note the change in the WB Changes tab
 *
 * After changing this code: Deploy → Manage deployments → ✏️ → Version: New version → Deploy.
 * The web app address stays the same.
 *
 * The password itself is never in this code (which is public on GitHub):
 * it lives in Script properties, which only you can see.
 */

const TABS = {
  people: "WB People",
  kit: "WB Kit",
  days: "WB Days",
  meals: "WB Meals",
  bakery: "WB Bakery",
  pastries: "WB Pastry ticks",
  rota: "WB Rota",
  rooms: "WB Rooms",
  faq: "WB FAQ",
  contacts: "WB Contacts",
};

const CHOICES = ["croissant", "chocolat", "none"];
const CUTOFF_HOUR = 18;          // choices for a morning close at 18:00 the evening before
const TIMEZONE = "Europe/Paris";

// The website sends everything as a POST with a JSON body.
function doPost(e) {
  let request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (err) {
    return reply({ ok: false, error: "Bad request" });
  }

  const password = PropertiesService.getScriptProperties().getProperty("SITE_PASSWORD");
  if (!password || request.password !== password) {
    return reply({ ok: false, error: "Wrong password" });
  }

  if (request.action === "load") return reply({ ok: true, data: readAll() });
  if (request.action === "pastry") return reply(savePastry(request));
  if (request.action === "edit") return reply(saveEdit(request));
  return reply({ ok: false, error: "Unknown action" });
}


// ---------- Editing from the website ----------
// Only these tabs and columns can be changed from the site. Everything else
// (rooms, the meal plan, the rota layout, contacts, FAQs) is sheet-only.
//   match:  the columns that pick out the row
//   fields: the columns that may change, and the check each new value must pass
const MEAL_STATUSES = ["", "Not booked yet", "Booked", "Confirmed", "Shopping ordered", "Cancelled"];
const EDITABLE = {
  people: {
    match: ["id"],
    fields: {
      flight_in: "text", arrive_depart_time: "time", arrive_land_time: "time",
      flight_out: "text", leave_flight_time: "time",
      dietary: "text", ski_pass_sorted: "yesno",
    },
  },
  kit: {
    match: ["id"],
    fields: { height_cm: "number", shoe_eu: "text", mondopoint: "text", helmet_size: "text" },
  },
  rota: {
    match: ["date", "job", "person"],
    fields: { done: "yesno", person: "rotaPerson" },
  },
  meals: {
    match: ["date", "meal"],
    fields: { status: "mealStatus" },
  },
};

// Is this new value acceptable? Returns an error message, or "" if it's fine.
function checkValue(kind, value, row, people) {
  if (value.length > 100) return "That's too long";
  if (value === "" && kind !== "rotaPerson") return "";                       // blanking a field is fine
  if (kind === "text") return "";
  if (kind === "time") return /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? "" : "Times look like 14:50";
  if (kind === "number") return /^\d{2,3}$/.test(value) ? "" : "Use a plain number, like 175";
  if (kind === "yesno") return value === "yes" || value === "no" ? "" : "Use yes or no";
  if (kind === "mealStatus") return MEAL_STATUSES.indexOf(value) > -1 ? "" : "Unknown status";
  if (kind === "rotaPerson") {
    // Hand a job only to someone on the rota who is at the chalet that day.
    const p = people.filter(x => x.id === value)[0];
    if (!p || p.on_rota !== "yes") return "They're not on the rota";
    if (!(p.arrive_date <= row.date && row.date <= p.leave_date)) return "They're not at the chalet that day";
    return "";
  }
  return "Can't change that";
}

function saveEdit(request) {
  const tab = String(request.tab || "");
  const rule = EDITABLE[tab];
  if (!rule) return { ok: false, error: "That can't be changed from the website" };

  const match = request.match || {};
  const changes = request.changes || {};
  const fields = Object.keys(changes);
  if (!fields.length) return { ok: false, error: "Nothing to change" };
  for (let i = 0; i < fields.length; i++) {
    if (!rule.fields[fields[i]]) return { ok: false, error: "That can't be changed from the website" };
  }

  const data = readAll();
  const by = String(request.by || "");
  if (!data.people.some(p => p.id === by)) return { ok: false, error: "Unknown person" };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TABS[tab]);
    const rows = sheet.getDataRange().getDisplayValues();
    const header = rows[0].map(h => String(h).trim());

    // Find the row whose match columns all equal what the website sent.
    let found = -1;
    for (let i = 1; i < rows.length && found < 0; i++) {
      if (rule.match.every(col => rows[i][header.indexOf(col)] === String(match[col] || ""))) found = i;
    }
    if (found < 0) return { ok: false, error: "Couldn't find that row: refresh the page and try again" };

    const row = {};
    header.forEach((h, i) => { row[h] = rows[found][i]; });

    // Check every value before writing any of them.
    const clean = {};
    for (let i = 0; i < fields.length; i++) {
      const value = String(changes[fields[i]] == null ? "" : changes[fields[i]]).trim();
      const problem = checkValue(rule.fields[fields[i]], value, row, data.people);
      if (problem) return { ok: false, error: problem };
      clean[fields[i]] = value;
    }

    const log = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("WB Changes");
    const stamp = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd HH:mm");
    const where = rule.match.map(col => row[col]).join(" · ");

    fields.forEach(field => {
      const col = header.indexOf(field);
      if (col < 0) return;                                   // column missing from the sheet: skip it
      const old = row[field];
      const value = clean[field];
      if (old === value) return;
      // The leading ' keeps it as plain text, so "14:50" stays a time and "=..." can't become a formula.
      sheet.getRange(found + 1, col + 1).setValue(value === "" ? "" : "'" + value);
      if (log) log.appendRow([stamp, by, TABS[tab], "'" + where, field, "'" + old, "'" + value]);
    });
  } finally {
    lock.releaseLock();
  }

  return { ok: true, data: readAll() };
}

// Read every WB tab: the header row becomes the names, like the website used to do with CSV.
function readAll() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const data = {};
  Object.keys(TABS).forEach(key => {
    const sheet = book.getSheetByName(TABS[key]);
    data[key] = sheet ? toObjects(sheet.getDataRange().getDisplayValues()) : [];
  });
  return data;
}

function toObjects(rows) {
  const header = rows[0].map(h => String(h).trim());
  return rows.slice(1)
    .filter(r => r.some(c => String(c).trim() !== ""))
    .map(r => {
      const obj = {};
      header.forEach((key, i) => { if (key) obj[key] = String(r[i]).trim(); });
      return obj;
    });
}

function savePastry(request) {
  const date = String(request.date || "");
  const person = String(request.person || "");
  const choice = String(request.choice || "");

  // Check what we've been sent before writing anything.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Bad date" };
  if (CHOICES.indexOf(choice) === -1) return { ok: false, error: "Bad choice" };
  const people = readAll().people.map(p => p.id);
  if (people.indexOf(person) === -1) return { ok: false, error: "Unknown person" };

  // Too late? Compare "now in France" with 18:00 the evening before.
  const now = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd'T'HH:mm");
  if (now >= cutoffFor(date)) return { ok: false, error: "Choices for that morning have closed" };

  // A lock stops two phones writing to the sheet at the same moment.
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TABS.pastries);
    sheet.getRange("A:A").setNumberFormat("@");          // keep dates as plain text
    const rows = sheet.getDataRange().getDisplayValues();
    const stamp = Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd HH:mm");

    // Update the person's existing row for that date, or add a new one.
    let found = -1;
    for (let i = 1; i < rows.length; i++) {
      if (rows[i][0] === date && rows[i][1] === person) { found = i; break; }
    }
    if (found > 0) sheet.getRange(found + 1, 3, 1, 2).setValues([[choice, stamp]]);
    else sheet.appendRow([date, person, choice, stamp]);
  } finally {
    lock.releaseLock();
  }

  return { ok: true, pastries: toObjects(SpreadsheetApp.getActiveSpreadsheet().getSheetByName(TABS.pastries).getDataRange().getDisplayValues()) };
}

// "2026-12-30" → "2026-12-29T18:00"
function cutoffFor(date) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  return Utilities.formatDate(d, "UTC", "yyyy-MM-dd") + "T" + String(CUTOFF_HOUR).padStart(2, "0") + ":00";
}

function reply(object) {
  return ContentService.createTextOutput(JSON.stringify(object)).setMimeType(ContentService.MimeType.JSON);
}
