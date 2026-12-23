// Runs Code.gs against simulated Google services: node --test test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const LOCATION = 'citizenM Boston North Station, 70 Causeway St, Boston, MA 02114';
const HOTEL = { name: 'citizenM Boston North Station', address: '70 Causeway St, Boston, MA 02114', lat: 42.36559, lng: -71.06182 };
// The links confirmed working on an Android phone.
const UBER = 'https://m.uber.com/looking?pickup=my_location&drop%5B0%5D=%7B%22latitude%22%3A42.36559%2C%22longitude%22%3A-71.06182%2C%22addressLine1%22%3A%22citizenM%20Boston%20North%20Station%22%2C%22addressLine2%22%3A%2270%20Causeway%20St%2C%20Boston%2C%20MA%2002114%22%7D';
const LYFT = 'https://www.lyft.com/ride?id=lyft&destination%5Blatitude%5D=42.36559&destination%5Blongitude%5D=-71.06182';

// Stands in for CardService: records every builder call so tests can search it.
function recorder(log) {
  const proxy = new Proxy(function () {}, {
    get: (_, key) => (key === 'toJSON' || typeof key === 'symbol') ? undefined : (...args) => {
      args.forEach(a => { if (typeof a === 'string' || (a && a.constructor && a.constructor.name === 'Object')) log.push([key, a]); });
      return proxy;
    }
  });
  return proxy;
}

function load({ event, geo, ignoreEdits, patchError } = {}) {
  const log = [], patches = [], queries = [];
  const result = { formatted_address: HOTEL.address, geometry: { location: { lat: 42.3655863, lng: -71.0618222 }, location_type: 'ROOFTOP' } };
  const service = recorder(log);
  const ctx = vm.createContext({
    CardService: new Proxy({}, { get: (_, k) => k === 'TextButtonStyle' ? { FILLED: 1 } : service[k] }),
    Maps: { newGeocoder: () => ({ geocode: q => { queries.push(q); return geo || { status: 'OK', results: [result] }; } }) },
    Calendar: { Events: {
      get: () => ({ ...event }),
      patch: (body, calendarId, eventId, options) => {
        if (patchError) throw new Error(patchError);
        patches.push({ body, calendarId, eventId, options });
        if (!ignoreEdits) Object.assign(event, body);
      }
    } }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8'), ctx);
  return { ctx, log, patches, queries, text: () => JSON.stringify(log) };
}

const params = { calendarId: 'c', eventId: 'e_20270104', location: LOCATION, name: HOTEL.name, address: HOTEL.address, lat: '42.36559', lng: '-71.06182' };

test('builds the same links that worked on the phone', () => {
  const { ctx } = load();
  assert.equal(ctx.uberUrl(HOTEL), UBER);
  assert.equal(ctx.lyftUrl(HOTEL), LYFT);
});

test('special characters in names stay inside the link', () => {
  const { ctx } = load();
  const url = ctx.uberUrl({ ...HOTEL, name: `Joe's "Bar" & <Grill>` });
  assert.doesNotMatch(url, /['"<> ]/);
  assert.equal(JSON.parse(new URL(url).searchParams.get('drop[0]')).addressLine1, `Joe's "Bar" & <Grill>`);
});

test('keeps existing text, and clicking again replaces the links', () => {
  const { ctx } = load();
  const once = ctx.addRideBlock('<b>Code:</b> 16', HOTEL);
  assert.ok(once.endsWith('<br><br><b>Code:</b> 16'));
  assert.equal(ctx.addRideBlock(once, HOTEL), once);
  const moved = ctx.addRideBlock(once, { ...HOTEL, lat: 1.5 });
  assert.equal(moved.match(/>Uber</g).length, 1);
  assert.ok(moved.includes('1.5') && !moved.includes('42.36559'));
});

test('replaces the hand-made "Ride to hotel" block and extra link attributes', () => {
  const { ctx } = load();
  const old = `Ride to hotel: <a target="_blank" href="${UBER.replace(/&/g, '&amp;')}" rel="x">Uber</a>&nbsp;| <a href="${LYFT}">Lyft</a><br /><br />Notes`;
  const out = ctx.addRideBlock(old, HOTEL);
  assert.equal(out.match(/>Lyft</g).length, 1);
  assert.ok(out.startsWith('Ride there:') && out.endsWith('<br><br>Notes'));
});

test('empty and plain-text descriptions', () => {
  const { ctx } = load();
  assert.ok(ctx.addRideBlock(undefined, HOTEL).endsWith('Lyft</a>'));
  assert.ok(ctx.addRideBlock('a\nb', HOTEL).endsWith('<br><br>a<br>b'));
});

test('stops if the old links were edited into another shape', () => {
  const { ctx } = load();
  assert.throws(() => ctx.addRideBlock(`<a href="${UBER}">my uber</a>`, HOTEL), /edited by hand/);
});

test('finds the place and names it', () => {
  const { ctx, queries } = load();
  assert.deepEqual({ ...ctx.findPlace(LOCATION) }, { ...HOTEL, uncertain: false });
  assert.equal(ctx.findPlace('70 Causeway St, Boston').name, '70 Causeway St');
  ctx.findPlace('https://zoom.us/j/1, Hub Hall, Boston');
  assert.equal(queries.at(-1), 'Hub Hall, Boston');
});

test('explains locations it cannot use', () => {
  assert.throws(() => load().ctx.findPlace(''), /no location/);
  assert.throws(() => load().ctx.findPlace('https://us02web.zoom.us/j/1?pwd=x'), /web link/);
  assert.throws(() => load({ geo: { status: 'ZERO_RESULTS', results: [] } }).ctx.findPlace('zzz'), /could not find/);
});

test('opening an event shows the match and changes nothing', () => {
  const t = load({ event: { location: LOCATION } });
  t.ctx.onEventOpen({ calendar: { calendarId: 'c', id: 'e' } });
  assert.match(t.text(), /Add ride links/);
  assert.match(t.text(), /70 Causeway St/);
  assert.equal(t.patches.length, 0);
});

test('unsaved events get a message', () => {
  const t = load();
  t.ctx.onEventOpen({ calendar: { calendarId: 'c' } });
  assert.match(t.text(), /Save this event first/);
});

test('approximate matches are flagged', () => {
  const geo = { status: 'OK', results: [{ partial_match: true, formatted_address: 'Boston, MA', geometry: { location: { lat: 1, lng: 2 }, location_type: 'APPROXIMATE' } }] };
  const t = load({ event: { location: 'Somewhere' }, geo });
  t.ctx.onEventOpen({ calendar: { calendarId: 'c', id: 'e' } });
  assert.match(t.text(), /approximate match/);
});

test('clicking edits only the description of the opened occurrence, without emails', () => {
  const t = load({ event: { location: LOCATION, description: 'Notes' } });
  t.ctx.onAddClick({ parameters: params });
  assert.equal(t.patches.length, 1);
  assert.deepEqual(Object.keys(t.patches[0].body), ['description']);
  assert.equal(t.patches[0].eventId, 'e_20270104');
  assert.equal(t.patches[0].options.sendUpdates, 'none');
  assert.match(t.text(), /Ride links added/);
});

test('does not write if the location changed after the card opened', () => {
  const t = load({ event: { location: 'Elsewhere, Boston' } });
  t.ctx.onAddClick({ parameters: params });
  assert.equal(t.patches.length, 0);
  assert.match(t.text(), /location changed/);
});

test('reports refused and silently ignored edits', () => {
  const refused = load({ event: { location: LOCATION }, patchError: 'Forbidden' });
  refused.ctx.onAddClick({ parameters: params });
  assert.match(refused.text(), /Could not add the links: Forbidden/);
  const ignored = load({ event: { location: LOCATION }, ignoreEdits: true });
  ignored.ctx.onAddClick({ parameters: params });
  assert.match(ignored.text(), /did not save the change/);
  assert.doesNotMatch(ignored.text(), /Ride links added/);
});
