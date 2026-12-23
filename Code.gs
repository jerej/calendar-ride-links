/**
 * Ride Links: a Google Calendar sidebar button that adds Uber and Lyft links
 * for an event's location to the top of its description. See README.md.
 */

// ---- Sidebar entry points (named in appsscript.json) ----

function onHomepage() {
  return messageCard('Open an event that has a location to add ride links.');
}

function onEventOpen(e) {
  const cal = (e && e.calendar) || {};
  if (!cal.calendarId || !cal.id) {
    return messageCard('Save this event first, then open it again.');
  }
  return eventCard(cal.calendarId, cal.id);
}

function onAddClick(e) {
  const p = e.parameters;
  try {
    // Read the event again so recent edits to it are kept.
    const event = Calendar.Events.get(p.calendarId, p.eventId);
    if ((event.location || '') !== p.location) {
      return respond(eventCard(p.calendarId, p.eventId),
        'The location changed. Check the new match, then try again.');
    }
    const place = { name: p.name, address: p.address, lat: Number(p.lat), lng: Number(p.lng) };
    const description = addRideBlock(event.description, place);
    // 'none' means guests are not emailed about the change.
    Calendar.Events.patch({ description: description }, p.calendarId, p.eventId, { sendUpdates: 'none' });
    // Some events (such as ones made from Gmail) can ignore edits, so check.
    if (!hasRideLinks(Calendar.Events.get(p.calendarId, p.eventId).description)) {
      throw new Error('Google Calendar did not save the change. This event may not be editable.');
    }
  } catch (err) {
    return respond(messageCard('Could not add the links: ' + err.message), 'Links not added');
  }
  return respond(
    messageCard('Links added. Reload Calendar to see them. If this event is open for editing, ' +
      'reload before you save, or the old description may overwrite the links.'),
    'Ride links added');
}

// ---- Cards ----

function eventCard(calendarId, eventId) {
  let event, place;
  try {
    event = Calendar.Events.get(calendarId, eventId);
    place = findPlace(event.location);
  } catch (err) {
    return messageCard(err.message);
  }

  const mapUrl = 'https://www.google.com/maps/search/?api=1&query=' + place.lat + ',' + place.lng;
  const section = CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText(
      '<b>' + escapeHtml(place.name) + '</b><br>' + escapeHtml(place.address)));
  if (place.uncertain) {
    section.addWidget(CardService.newTextParagraph().setText(
      '<b>Check this one:</b> Google only found an approximate match.'));
  }
  section
    .addWidget(CardService.newTextButton().setText('Check on map')
      .setOpenLink(CardService.newOpenLink().setUrl(mapUrl)))
    .addWidget(CardService.newTextButton()
      .setText(hasRideLinks(event.description) ? 'Replace ride links' : 'Add ride links')
      .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
      .setOnClickAction(CardService.newAction().setFunctionName('onAddClick').setParameters({
        calendarId: calendarId,
        eventId: eventId,
        location: event.location,
        name: place.name,
        address: place.address,
        lat: String(place.lat),
        lng: String(place.lng)
      })));
  return card(section);
}

function messageCard(text) {
  return card(CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText(escapeHtml(text))));
}

function card(section) {
  return CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('Ride Links'))
    .addSection(section)
    .build();
}

function respond(newCard, toast) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(newCard))
    .setNotification(CardService.newNotification().setText(toast))
    .build();
}

// ---- Finding the place ----

function findPlace(location) {
  if (!location || !location.trim()) throw new Error('This event has no location.');
  const query = location.replace(/https?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').replace(/^[\s,;|]+|[\s,;|]+$/g, '');
  if (!query) throw new Error('This location is a web link, not a place.');

  const response = Maps.newGeocoder().geocode(query);
  if (response.status === 'ZERO_RESULTS') throw new Error('Google Maps could not find: ' + query);
  if (response.status !== 'OK') throw new Error('Google Maps lookup failed (' + response.status + ').');

  const match = response.results[0];
  const point = match.geometry.location;
  // "Hub Hall, Boston, MA" is named "Hub Hall"; "70 Causeway St, ..." has no name.
  const first = query.split(',')[0].trim();
  return {
    name: /^\d/.test(first) ? match.formatted_address.split(',')[0] : first,
    address: match.formatted_address,
    lat: Number(point.lat.toFixed(5)),
    lng: Number(point.lng.toFixed(5)),
    uncertain: Boolean(match.partial_match) || match.geometry.location_type === 'APPROXIMATE'
  };
}

// ---- Building the links ----

function uberUrl(place) {
  const drop = {
    latitude: place.lat,
    longitude: place.lng,
    addressLine1: place.name,
    addressLine2: place.address
  };
  return 'https://m.uber.com/looking?pickup=my_location&drop%5B0%5D=' + encode(JSON.stringify(drop));
}

function lyftUrl(place) {
  return 'https://www.lyft.com/ride?id=lyft&destination%5Blatitude%5D=' + place.lat +
    '&destination%5Blongitude%5D=' + place.lng;
}

function encode(text) {
  return encodeURIComponent(text).replace(/'/g, '%27');
}

function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---- Editing the description ----

const UBER_LINK = '<a\\b[^>]*m\\.uber\\.com/looking[^>]*>Uber</a>';
const LYFT_LINK = '<a\\b[^>]*lyft\\.com/ride\\?[^>]*>Lyft</a>';

function hasRideLinks(description) {
  return /m\.uber\.com\/looking|lyft\.com\/ride\?/i.test(description || '');
}

function addRideBlock(description, place) {
  const oldBlock = new RegExp(
    '(?:Ride (?:there|to [^<:]{1,40}):(?:\\s|&nbsp;)*)?' + UBER_LINK +
    '(?:\\s|&nbsp;)*\\|(?:\\s|&nbsp;)*' + LYFT_LINK + '(?:\\s*<br\\s*/?>){0,2}', 'gi');
  let rest = (description || '').replace(oldBlock, '');
  if (hasRideLinks(rest)) {
    throw new Error('The existing ride links were edited by hand. Delete them, then try again.');
  }
  // Plain-text descriptions need their line breaks converted to sit beside HTML.
  if (!/<[a-z][^>]*>/i.test(rest)) rest = rest.replace(/\r?\n/g, '<br>');

  const block = 'Ride there: <a href="' + escapeHtml(uberUrl(place)) + '">Uber</a> | ' +
    '<a href="' + escapeHtml(lyftUrl(place)) + '">Lyft</a>';
  return rest.trim() ? block + '<br><br>' + rest : block;
}
