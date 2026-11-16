/**
 * Google Apps Script web app that keeps the address book and the ABI library in a Google Sheet shared by every
 * client of the app. The app reads and writes it through src/lib/address-book-sheet.ts.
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
 * Tabs (created on first use):
 *   address_book    address, label, slot, chains, updated_at. A row with neither label nor slot is removed.
 *   abi_library     id, name, abi (the ABI as JSON text in one cell), updated_at.
 *   abi_bindings    chain_id, address, abi_id, updated_at. Which library ABI a contract uses.
 * Reads are open to anyone with the URL. Writes need the TOKEN, and are serialized with a script lock, so two clients
 * saving at once cannot lose each other's rows.
 */

const ADDRESS_TAB = 'address_book';
const ADDRESS_HEADER = ['address', 'label', 'slot', 'chains', 'updated_at'];
const ABI_TAB = 'abi_library';
const ABI_HEADER = ['id', 'name', 'abi', 'updated_at'];
const BIND_TAB = 'abi_bindings';
const BIND_HEADER = ['chain_id', 'address', 'abi_id', 'updated_at'];

const MAX_LABEL = 40;
const MAX_SLOT = 10000;
const MAX_ROWS_PER_WRITE = 500;
const MAX_ABI_OPS_PER_WRITE = 200;
const MAX_CELL_CHARS = 49000; // a Sheets cell holds at most 50,000 characters
const ADDRESS = /^0x[0-9a-f]{40}$/;

function doGet(e) {
  const params = (e && e.parameter) || {};
  if (params.action === 'list') return json_({ rows: [...readAddressBook_().values()].map(toJson_) });
  if (params.action === 'abi_list') return json_(abiSnapshot_(readAbis_(), readBindings_()));
  return json_({ error: 'unknown action' });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ error: 'bad request' });
  }
  if (!authorized_(body.token)) return json_({ error: 'unauthorized' });
  const isAddressWrite = body.action === 'upsert' && Array.isArray(body.rows);
  const isAbiWrite = body.action === 'abi_write' && Array.isArray(body.ops);
  if (!isAddressWrite && !isAbiWrite) return json_({ error: 'unknown action' });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ error: 'busy, try again' });
  try {
    if (isAddressWrite) {
      const rows = readAddressBook_();
      const now = new Date().toISOString();
      body.rows.slice(0, MAX_ROWS_PER_WRITE).forEach((input) => applyRow_(rows, input, now));
      writeAddressBook_(rows);
      return json_({ rows: [...rows.values()].map(toJson_) });
    }
    return json_(abiWrite_(body.ops));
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

// ---------------------------------------------------------------------------------------------------------
// Address book

/** Saves one row, or removes the address when the row has neither a label nor a slot. */
function applyRow_(rows, input, now) {
  if (!input || typeof input !== 'object') return;
  const address = String(input.address || '').toLowerCase();
  if (!ADDRESS.test(address)) return;
  const label = String(input.label || '').trim().slice(0, MAX_LABEL);
  let slot = Number.isInteger(input.slot) && input.slot >= 0 && input.slot <= MAX_SLOT ? input.slot : undefined;
  if (!label && slot === undefined) {
    rows.delete(address);
    return;
  }
  // A highlight color belongs to one address: when another address already holds it, this one gets the lowest free color.
  if (slot !== undefined && [...rows.values()].some((r) => r.address !== address && r.slot === slot)) {
    slot = lowestFreeSlot_(rows, address);
  }
  const chains = Array.isArray(input.chains)
    ? [...new Set(input.chains.filter((c) => Number.isInteger(c) && c > 0))]
    : [];
  rows.set(address, { address: address, label: label, slot: slot, chains: chains, updated: now });
}

function lowestFreeSlot_(rows, except) {
  const used = new Set([...rows.values()].filter((r) => r.address !== except && r.slot !== undefined).map((r) => r.slot));
  let n = 0;
  while (used.has(n)) n++;
  return n;
}

function readAddressBook_() {
  const rows = new Map();
  readTable_(ADDRESS_TAB, ADDRESS_HEADER).forEach(([address, label, slot, chains, updated]) => {
    const a = String(address).trim().toLowerCase();
    if (!ADDRESS.test(a)) return;
    const n = Number(slot);
    rows.set(a, {
      address: a,
      label: String(label || '').trim().slice(0, MAX_LABEL),
      slot: slot === '' || !Number.isInteger(n) ? undefined : n,
      chains: String(chains || '').split(',').map(Number).filter((c) => Number.isInteger(c) && c > 0),
      updated: updated ? String(updated) : '',
    });
  });
  return rows;
}

function writeAddressBook_(rows) {
  writeTable_(ADDRESS_TAB, ADDRESS_HEADER, [...rows.values()].map((r) => [
    r.address,
    r.label || '',
    r.slot === undefined ? '' : r.slot,
    r.chains.join(','),
    r.updated,
  ]));
}

function toJson_(r) {
  const out = { address: r.address };
  if (r.label) out.label = r.label;
  if (r.slot !== undefined) out.slot = r.slot;
  if (r.chains.length) out.chains = r.chains;
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// ABI library and aliases

/**
 * Applies the changes in order and writes the library once at the end, so a bad change leaves the sheet as it
 * was. Returns the library as it now is.
 */
function abiWrite_(ops) {
  const abis = readAbis_();
  const binds = readBindings_();
  const now = new Date().toISOString();
  ops.slice(0, MAX_ABI_OPS_PER_WRITE).forEach((op) => {
    if (!op || typeof op !== 'object') return;
    if (op.op === 'abi') {
      const id = String(op.id || '').trim();
      const text = JSON.stringify(op.abi);
      if (!id || typeof text !== 'string') return;
      if (text.length > MAX_CELL_CHARS) throw new Error('This ABI is too large for one cell of the shared sheet.');
      abis.set(id, { id: id, name: String(op.name || '').trim().slice(0, 200) || id, abi: text, updated: now });
    } else if (op.op === 'abi_delete') {
      const id = String(op.id || '');
      abis.delete(id);
      for (const [key, b] of binds) if (b.abiId === id) binds.delete(key);
    } else if (op.op === 'bind') {
      const chainId = Number(op.chainId);
      const address = String(op.address || '').toLowerCase();
      const abiId = String(op.abiId || '');
      if (!ADDRESS.test(address) || !Number.isInteger(chainId) || chainId <= 0 || !abiId) return;
      binds.set(`${chainId}:${address}`, { chainId: chainId, address: address, abiId: abiId, updated: now });
    } else if (op.op === 'unbind') {
      binds.delete(`${Number(op.chainId)}:${String(op.address || '').toLowerCase()}`);
    }
  });
  writeTable_(ABI_TAB, ABI_HEADER, [...abis.values()].map((r) => [r.id, r.name, r.abi, r.updated]));
  writeTable_(BIND_TAB, BIND_HEADER, [...binds.values()].map((b) => [b.chainId, b.address, b.abiId, b.updated]));
  return abiSnapshot_(abis, binds);
}

function readAbis_() {
  const abis = new Map();
  readTable_(ABI_TAB, ABI_HEADER).forEach(([id, name, abi, updated]) => {
    const key = String(id || '').trim();
    if (key) abis.set(key, { id: key, name: String(name || key), abi: String(abi || ''), updated: updated ? String(updated) : '' });
  });
  return abis;
}

function readBindings_() {
  const binds = new Map();
  readTable_(BIND_TAB, BIND_HEADER).forEach(([chainId, address, abiId, updated]) => {
    const c = Number(chainId);
    const a = String(address || '').trim().toLowerCase();
    if (!Number.isInteger(c) || c <= 0 || !ADDRESS.test(a) || !abiId) return;
    binds.set(`${c}:${a}`, { chainId: c, address: a, abiId: String(abiId), updated: updated ? String(updated) : '' });
  });
  return binds;
}

function abiSnapshot_(abis, binds) {
  return {
    abis: [...abis.values()].map((r) => ({ id: r.id, name: r.name, abi: r.abi })),
    bindings: [...binds.values()].map((b) => ({ chainId: b.chainId, address: b.address, abiId: b.abiId })),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Sheet helpers

/** The tab with this name, created with its header row when missing. */
function tab_(name, header) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) sh.appendRow(header);
  return sh;
}

/** The data rows of a tab (without the header), as arrays of cell values. */
function readTable_(name, header) {
  const sh = tab_(name, header);
  const last = sh.getLastRow();
  return last < 2 ? [] : sh.getRange(2, 1, last - 1, header.length).getValues();
}

/** Replaces the data rows of a tab with these lines. */
function writeTable_(name, header, lines) {
  const sh = tab_(name, header);
  sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), header.length).clearContent();
  if (lines.length) sh.getRange(2, 1, lines.length, header.length).setValues(lines);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
