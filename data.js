// =========================================================
// Terreneuf: getting the data out of the Google Sheet.
//
// Each WB tab is "published to the web" as a CSV file: plain
// text, one line per row, commas between the cells. We fetch
// those files, turn them into lists of objects, and keep a copy
// on the phone in case the chalet wifi drops.
// =========================================================

const SHEET = {
  // The published sheet's ID: the "2PACX-..." part of the Publish to web link.
  pubId: "2PACX-1vS_ul5TBny0qVwNw3-Ug1L1R5punx0Md7SXbeNxZLplZCFj5X3mrPyKXpGn67wOHNv68tU0bslw0QyT",

  // Each tab's gid (its number in the sheet). The names on the left are what the code uses.
  tabs: {
    people: 9001,
    kit: 9002,
    days: 9003,
    meals: 9004,
    bakery: 9005,
    pastries: 9006,
    rota: 9007,
    rooms: 9008,
    faq: 9009,
    contacts: 9010,
  },
};

function csvUrl(gid) {
  return `https://docs.google.com/spreadsheets/d/e/${SHEET.pubId}/pub?gid=${gid}&single=true&output=csv`;
}

// Turn CSV text into rows of cells.
// It goes character by character because a cell can contain a comma
// if it's wrapped in quotes, e.g.  10:40, after Tim lands  arrives as  "10:40, after Tim lands"
function parseCSV(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }   // "" inside quotes means one "
      else if (c === '"') inQuotes = false;                           // closing quote
      else cell += c;
    } else if (c === '"') inQuotes = true;                            // opening quote
    else if (c === ",") { row.push(cell); cell = ""; }               // end of a cell
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }  // end of a row
    else if (c !== "\r") cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Use the header row as names: ["id","name"] + ["ben","Ben"]  →  { id: "ben", name: "Ben" }
// Empty rows are skipped.
function toObjects(rows) {
  const [header, ...body] = rows;
  return body
    .filter(cells => cells.some(c => c.trim() !== ""))
    .map(cells => Object.fromEntries(header.map((key, i) => [key.trim(), (cells[i] || "").trim()])));
}

async function loadTab(gid) {
  const response = await fetch(csvUrl(gid), { cache: "no-store" });
  if (!response.ok) throw new Error(`Tab ${gid} answered ${response.status}`);
  return toObjects(parseCSV(await response.text()));
}

// Load every tab at the same time.
// - If one tab fails (say it isn't published), it comes back empty and the rest still works.
// - If they ALL fail (no signal), fall back to the last copy saved on this phone.
async function loadAll() {
  try {
    const names = Object.keys(SHEET.tabs);
    const results = await Promise.allSettled(names.map(name => loadTab(SHEET.tabs[name])));
    if (results.every(r => r.status === "rejected")) throw results[0].reason;
    results.forEach((r, i) => { if (r.status === "rejected") console.warn(`Tab "${names[i]}" didn't load:`, r.reason); });
    const data = Object.fromEntries(names.map((name, i) => [name, results[i].status === "fulfilled" ? results[i].value : []]));
    const saved = { data, savedAt: new Date().toISOString() };
    try { localStorage.setItem("terreneuf.data", JSON.stringify(saved)); } catch (e) { /* storage full or blocked: fine */ }
    return { ...saved, offline: false };
  } catch (error) {
    console.warn("Couldn't reach the sheet:", error);
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem("terreneuf.data")); } catch (e) { /* nothing saved */ }
    if (saved) return { ...saved, offline: true };
    throw error;
  }
}
