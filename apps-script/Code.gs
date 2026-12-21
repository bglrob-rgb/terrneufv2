/**
 * Terreneuf: the small "backend" that lives inside the Google Sheet.
 *
 * Paste this into the sheet via Extensions → Apps Script, set the password in
 * Project Settings → Script properties (name: SITE_PASSWORD), and deploy it as a
 * web app. The website then talks to it instead of reading published CSVs.
 *
 * It does two jobs, and only for someone who sends the right password:
 *   action "load"    → send back every WB tab as rows
 *   action "pastry"  → save someone's croissant / pain au chocolat choice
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
  return reply({ ok: false, error: "Unknown action" });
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
