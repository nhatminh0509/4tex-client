/**
 * Google Apps Script web app that keeps the app's shared data in a Google Sheet: a generic store of tabs, each a table
 * whose first row names its columns. The app decides what each tab holds (address book, ABI library, pool whitelist,
 * and whatever comes next), so new kinds of data need no change to this script. The app reads and writes it through
 * src/lib/address-book-sheet.ts.
 *
 * Setup (once):
 *   1. Create a Google Sheet. Open Extensions > Apps Script and replace the code with this file.
 *   2. Project Settings > Script Properties: add TOKEN with a long random string. Share it only with the people
 *      who may change shared data: the app asks for it on every change.
 *   3. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Copy the URL ending in /exec.
 *   4. Set VITE_ADDRESS_BOOK_SHEET_URL to that URL, then rebuild. The token is not part of the app.
 *
 * After changing this code: Deploy > Manage deployments > Edit > Version: New version. The URL stays the same.
 *
 * Actions:
 *   GET  ?action=store_list&tabs=a,b      { tabs: { a: [row, ...], b: [...] } }. A row is an object keyed by the
 *                                          tab's header; a missing tab is an empty list. Open to anyone with the URL.
 *   POST { token, action: 'store_write', ops: [...], tabs?: [tab, ...] }
 *        { tab, op: 'upsert', key: [column, ...], row: { column: value } }
 *            Replaces the row whose key columns equal the row's, or appends it. Columns the tab lacks are added.
 *        { tab, op: 'delete', match: { column: value } }
 *            Removes every row whose columns equal all of `match`.
 *        Answers { tabs: { tab: [row, ...] } } with every tab the ops touched, and every tab named in `tabs`, as it now is.
 *        Ops apply in order and each tab is written once at the end, so a bad op leaves the sheet as it was. Writes
 *        need the TOKEN and are serialized with a script lock, so two clients saving at once cannot lose each other's rows.
 * Every written row gets `updated_at`. Cells are stored as plain text, so the sheet never turns a value into a number,
 * a date or a formula.
 */

const NAME = /^[a-z][a-z0-9_]{0,63}$/;
const MAX_OPS_PER_WRITE = 500;
const MAX_TABS_PER_READ = 20;
const MAX_CELL_CHARS = 49000; // a Sheets cell holds at most 50,000 characters

function doGet(e) {
  const params = (e && e.parameter) || {};
  if (params.action !== 'store_list') return json_({ error: 'unknown action' });
  const names = String(params.tabs || '').split(',').map((t) => t.trim()).filter((t) => NAME.test(t)).slice(0, MAX_TABS_PER_READ);
  const tabs = {};
  names.forEach((name) => { tabs[name] = readTab_(name).rows; });
  return json_({ tabs: tabs });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ error: 'bad request' });
  }
  if (!authorized_(body.token)) return json_({ error: 'unauthorized' });
  if (body.action !== 'store_write' || !Array.isArray(body.ops)) return json_({ error: 'unknown action' });
  if (body.ops.length > MAX_OPS_PER_WRITE) return json_({ error: 'Too many changes at once.' });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ error: 'busy, try again' });
  try {
    const now = new Date().toISOString();
    const loaded = {};
    const dirty = {};
    const table = (name) => loaded[name] || (loaded[name] = readTab_(name));
    body.ops.forEach((op) => {
      applyOp_(op, table, now);
      dirty[op.tab] = true;
    });
    (Array.isArray(body.tabs) ? body.tabs : []).map(String).filter((t) => NAME.test(t)).slice(0, MAX_TABS_PER_READ).forEach(table);
    const tabs = {};
    Object.keys(loaded).forEach((name) => {
      if (dirty[name]) writeTab_(name, loaded[name]);
      tabs[name] = loaded[name].rows;
    });
    return json_({ tabs: tabs });
  } catch (err) {
    return json_({ error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function authorized_(token) {
  const expected = PropertiesService.getScriptProperties().getProperty('TOKEN');
  return Boolean(expected) && typeof token === 'string' && token === expected;
}

/** The text a value is stored as; objects and arrays are refused (the app sends JSON text for those). */
function cell_(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    const text = String(value);
    if (text.length > MAX_CELL_CHARS) throw new Error('A value is too large for one cell of the shared sheet.');
    return text;
  }
  throw new Error('A value must be text, a number or a boolean.');
}

/** True when every column of `fields` holds the same text in `row`. */
function matches_(row, fields) {
  return Object.keys(fields).every((c) => String(row[c] === undefined ? '' : row[c]) === cell_(fields[c]));
}

function applyOp_(op, table, now) {
  if (!op || typeof op !== 'object' || !NAME.test(String(op.tab || ''))) throw new Error('Each change needs a tab name.');
  const t = table(op.tab);
  if (op.op === 'upsert') {
    const row = op.row;
    const key = op.key;
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('An upsert needs a row.');
    if (!Array.isArray(key) || !key.length || !key.every((c) => NAME.test(String(c)) && row[c] !== undefined)) {
      throw new Error('An upsert needs key columns that the row sets.');
    }
    const next = {};
    Object.keys(row).forEach((c) => {
      if (!NAME.test(c)) throw new Error('Column names are lowercase letters, digits and underscores.');
      next[c] = cell_(row[c]);
    });
    next.updated_at = now;
    Object.keys(next).forEach((c) => { if (t.header.indexOf(c) < 0) t.header.push(c); });
    const keyFields = {};
    key.forEach((c) => { keyFields[c] = next[c]; });
    const at = t.rows.findIndex((r) => matches_(r, keyFields));
    if (at >= 0) t.rows[at] = next;
    else t.rows.push(next);
  } else if (op.op === 'delete') {
    const match = op.match;
    if (!match || typeof match !== 'object' || !Object.keys(match).length || !Object.keys(match).every((c) => NAME.test(c))) {
      throw new Error('A delete needs columns to match.');
    }
    t.rows = t.rows.filter((r) => !matches_(r, match));
  } else {
    throw new Error('Unknown change: ' + String(op.op));
  }
}

/** The header and data rows of a tab, each row an object keyed by the header. A missing tab is empty. */
function readTab_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh || sh.getLastRow() === 0) return { header: [], rows: [] };
  const width = sh.getLastColumn();
  const values = sh.getRange(1, 1, sh.getLastRow(), width).getValues();
  const header = values[0].map((h) => String(h).trim());
  const rows = [];
  values.slice(1).forEach((line) => {
    if (line.every((v) => v === '' || v === null)) return;
    const row = {};
    header.forEach((h, i) => {
      if (!h) return;
      const v = line[i];
      row[h] = v instanceof Date ? v.toISOString() : v === null ? '' : v;
    });
    rows.push(row);
  });
  return { header: header, rows: rows };
}

/** Replaces a tab's header and data rows, creating the tab when missing. */
function writeTab_(name, t) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const existing = ss.getSheetByName(name);
  // A delete in a tab that does not exist yet creates nothing.
  if (!existing && !t.rows.length) return;
  const sh = existing || ss.insertSheet(name);
  const header = t.header.filter((h) => h);
  const width = Math.max(header.length, 1);
  sh.getRange(1, 1, Math.max(sh.getMaxRows(), 1), Math.max(sh.getMaxColumns(), width)).clearContent();
  const lines = [header].concat(t.rows.map((r) => header.map((h) => (r[h] === undefined ? '' : String(r[h])))));
  const range = sh.getRange(1, 1, lines.length, width);
  range.setNumberFormat('@');
  range.setValues(lines);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
