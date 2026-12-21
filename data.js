// =========================================================
// Terreneuf: talking to the Google Sheet.
//
// The sheet isn't public any more. A small Google Apps Script
// (see apps-script/Code.gs) sits in front of it and only answers
// if you send the group password. It can:
//   - "load":   send back every WB tab
//   - "pastry": save a croissant / pain au chocolat choice
// A copy of the data is kept on the phone for when there's no signal.
// =========================================================

// The web app address you get when you deploy the Apps Script.
// It's fine for this to be public: without the password it returns nothing.
const API_URL = "https://script.google.com/macros/s/AKfycbw6wcmbqSyAKasv0R5UeLUiGAeGL1fDI8bdnJD-XbyUuP52cLF0npeCkcpRZeidnmar/exec";

const KEYS = { password: "terreneuf.password", data: "terreneuf.data" };

function saved(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function save(key, value) { try { localStorage.setItem(key, value); } catch (e) { /* ignore */ } }
function forget(key) { try { localStorage.removeItem(key); } catch (e) { /* ignore */ } }

// Send one request to the Apps Script.
// No "Content-Type" header on purpose: that keeps it a "simple" request,
// which Google's servers accept from any website.
async function callSheet(body) {
  const response = await fetch(API_URL, { method: "POST", body: JSON.stringify(body) });
  if (!response.ok) throw new Error("The sheet answered " + response.status);
  return response.json();
}

// Load everything. Returns { data, savedAt, offline }.
// Throws "WRONG_PASSWORD" if the password is wrong.
async function loadAll(password) {
  try {
    const result = await callSheet({ action: "load", password });
    if (!result.ok) throw new Error(result.error === "Wrong password" ? "WRONG_PASSWORD" : result.error);
    const copy = { data: result.data, savedAt: new Date().toISOString() };
    save(KEYS.data, JSON.stringify(copy));
    return { ...copy, offline: false };
  } catch (error) {
    if (error.message === "WRONG_PASSWORD") throw error;
    console.warn("Couldn't reach the sheet:", error);
    let copy = null;
    try { copy = JSON.parse(saved(KEYS.data)); } catch (e) { /* nothing saved */ }
    if (copy) return { ...copy, offline: true };
    throw error;
  }
}

// Save a pastry choice. Returns the updated list of everyone's choices.
async function savePastry(password, date, person, choice) {
  const result = await callSheet({ action: "pastry", password, date, person, choice });
  if (!result.ok) throw new Error(result.error);
  return result.pastries;
}

// Change some cells in one row, e.g.
//   saveEdit(pw, "livvy", "people", { id: "livvy" }, { dietary: "Vegetarian" })
// The Apps Script decides what's allowed (see EDITABLE in Code.gs) and logs the change.
// Returns the fresh data for the whole site, and refreshes the copy on the phone.
async function saveEdit(password, by, tab, match, changes) {
  const result = await callSheet({ action: "edit", password, by, tab, match, changes });
  if (!result.ok) throw new Error(result.error);
  save(KEYS.data, JSON.stringify({ data: result.data, savedAt: new Date().toISOString() }));
  return result.data;
}
