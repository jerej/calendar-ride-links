# Ride Links

A button in Google Calendar's sidebar that adds Uber and Lyft links to an event you choose. On a phone, the links open the app with the event's location as the destination.

## Set up (once per Google account)

Do this on a computer, signed in to the account whose calendar you want to use.

1. Go to <https://script.google.com> and click **New project**. Name it `Ride Links`.
2. In **Project Settings** (gear icon), turn on **Show "appsscript.json" manifest file in editor**.
3. Back in the **Editor**, replace everything in `appsscript.json` with this folder's `appsscript.json`.
4. Replace everything in `Code.gs` with this folder's `Code.gs`. Save both files.
5. Click **Deploy > Test deployments**. Select **Google Workspace Add-on** if asked for a type, then click **Install** and **Done**.
6. Reload <https://calendar.google.com>. Click the taxi icon in the right sidebar (use the arrow at the bottom right if the sidebar is hidden) and authorize it.

Google may warn that the app is unverified, because it is your own private script. Check that the project name and account are yours before you continue. It asks for permission to view and edit calendar events.

If a work account blocks the script or the install, its Google admin has restricted it.

## Use

1. Open an event that has a location and click the taxi icon.
2. Check the matched address.
3. Click **Add ride links**, then reload Calendar.

If the event was open for editing, reload before you save it. Otherwise the old description may overwrite the links.

On Android, if a link opens the browser, go to Settings > Apps > Uber (or Lyft) > Set as default and turn on supported links.

## Good to know

- Calendar add-ons don't run in the phone app. The links do.
- Clicking again replaces the links. On a repeating event, only the opened occurrence changes.
- No update emails are sent, but guests on a shared event may see the links.
- The location text is sent to Google Maps for lookup. Uber or Lyft gets the destination only when someone taps a link.
- Each account runs its own copy, so paste code changes into both.
- The Lyft `https://` link format isn't in public Lyft docs. If it stops working, change `lyftUrl` in `Code.gs`.

## Test

The tests simulate Google's services and need only Node.js:

    node --test test.js

## Remove

In the script project, use **Deploy > Test deployments > Uninstall**, then delete the project. Links already added stay in their events.
