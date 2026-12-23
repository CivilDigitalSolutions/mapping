# Data Mapper

A progressive web app (PWA) for putting coordinate data on a map. Upload CSV files or paste rows straight from a spreadsheet. Each dataset gets its own marker shape and colour. Points with dates and times are joined in time order so you can see the route that was taken.

**It costs nothing to run.** The map uses [Leaflet](https://leafletjs.com) (open source) with OpenStreetMap, OpenTopoMap and Esri imagery tiles. There's no API key, no account and no billing. Google Maps is not used.

## Features

- **Import:** CSV, TSV and TXT files, text pasted from Excel or Google Sheets, plus GeoJSON, GPX and KML. You can import several files at once, and each one becomes its own dataset. Files can be dragged onto the page, and you can paste anywhere on the map with Ctrl/Cmd+V.
- **Automatic column detection** with a review step that shows a live preview of what will be mapped and which rows will be skipped, with the reason for each.
- **Coordinate formats:** decimal degrees, N/S/E/W letters, degrees-minutes-seconds (`51°30'26"N`), degrees and decimal minutes (`51 30.43N`), separate latitude/longitude columns or one combined column (`"51.5, -0.12"`), and WKT `POINT(lon lat)`.
- **Date/time formats:** ISO 8601, `DD/MM/YYYY` or `MM/DD/YYYY` (detected automatically, and you can change it), month names, 12- or 24-hour times, separate date and time columns, Unix timestamps and Excel date numbers.
- **Per-dataset styling:** 9 marker shapes (circle, square, triangle, diamond, star, hexagon, cross, waypoint pin, flag), a colour-blind-friendly palette or any custom colour, and marker size.
- **Split one file into many datasets:** choose a column such as Vehicle or Device when importing. Columns like these are suggested automatically, and each group becomes its own dataset with its own colour (and shape, after 10). *Show all / Hide all* in the panel helps with many datasets.
- **Split points into a new dataset:** in a dataset's Table, tick the points you want (for example rows 11 to 20) and choose *Split to new dataset*. Or turn on the **Lasso** in the top bar and draw round points on the map; if the shape catches points from more than one dataset, you choose which one to split. The points move into a new dataset just below the original, with its own colour and marker shape, which you can then change in Style like any other dataset. It can be undone, and at least one point must stay behind.
- **Colour by value:** markers and route lines can be shaded by speed (worked out from times and distances, in mph, km/h or m/s), by time, or by any numeric column. The colour-blind-friendly scale (viridis) runs from the 2nd to the 98th percentile, so one bad reading can't flatten the colours. It appears on the dataset's card and in PDF and video legends, and popups show each point's speed. **Datasets coloured the same way share one scale** (e.g. every van split from a fleet file), so a colour means the same speed on each; this can be switched off in Style. During replay the moving line uses the dataset's own colour, while the markers keep their value colours.
- **Filters:** one filter for the whole map, in the Datasets panel. It can limit the date and time range, the time of day every day (e.g. 08:00–12:00, or overnight 22:00–06:00), and a rule on a column, a point's name or its calculated speed (*is*, *is not*, *contains*, *is at least*, *is at most*). The filter applies everywhere: the map, numbering, Previous/Next, replay, the table, stops and problems, PDF and video, and GeoJSON/CSV exports. Cards show "*x* of *y* points shown", PDFs say what they were filtered to, and the filter is remembered between visits.
- **Time window:** press *Time window* in the top bar to show one stretch of time at a time (an hour to start with). A slightly see-through bar appears on the right of the map with the data's times down it, earliest at the top, and a band marking the window. Scroll the mouse wheel over the bar to move through time (down is later; one notch moves a quarter of the window), drag the band, or click the bar to jump there. The **+** and **−** buttons change the size: 5, 15 or 30 minutes, 1, 3, 6 or 12 hours, a day, a week, or the whole span (only sizes shorter than the data are offered). With the band focused, the arrow keys, Page Up/Down, Home/End and + / − do the same. The bar covers only the visible datasets' times that pass the filter, and the window can't leave them. Points with no time stay on the map. Like the filter, everything follows it (map, cards, table, stops, exports, and PDFs and map files say what they show), and it's remembered between visits. It's set aside while a replay is open, so the replay plays everything the filter shows.
- **Stops, gaps and GPS jumps:** found automatically for each dataset that has times. A stop is staying within 50 m for 5+ minutes. A gap is nothing recorded for 10+ minutes while moving, and at least 3 times the dataset's usual interval, so data recorded every half hour on purpose isn't flagged. A jump is a move faster than 150 mph (240 km/h), which is usually a bad GPS reading. All of these settings can be changed. On the map they're small symbols, never labelled boxes: a pause sign with the stop's length in small text, a short "//" break across the line for a gap, and a small red triangle for a jump. You can click them or Tab to them. They're summarised on the dataset's card with a full list, and included in the PDF. A jump can be removed in one click, with Undo.
- **Time-ordered tracks:** points are joined by date/time (or file order) with solid, dashed or dotted lines, direction arrows and optional sequence numbers on the markers.
- **Point details:** date and time, coordinates (with a copy button), and the distance and time since the previous point, plus every other column from the row. *Previous* and *Next* buttons step along the track.
- **Route replay:** a time slider plays the routes back. You can scrub to any moment, step from point to point, pick the speed (whole route in 15 s to 2 min, real time, or 1 min/10 min/1 hour/1 day per second), keep the whole trail or only the last 15 minutes, hour or day, and have the map follow the moving markers. Space plays and pauses, and Esc closes the replay.
- **Video export:** saves the replay as an MP4 video (WebM in Firefox), in HD or Full HD and 15 seconds to 2 minutes long. The video shows a title, a running date/time clock, a legend and a progress bar. The camera can be **fixed** (fit all the data, or the current map view) or set to **follow the route**: it glides along with one dataset's moving marker, or with all moving datasets, at close-up, medium or wide zoom. Every setting is locked when recording starts. The video draws its own map, so moving the map on screen during a recording has no effect. In browsers with WebCodecs (Chrome, Edge, Safari, recent Firefox) each frame is encoded to H.264 MP4 as soon as it's drawn, so a video is made several times faster than it plays (a 33-second video takes about 8 seconds in testing); other browsers record in real time.
- **Interactive map file:** *Export → Interactive map file* saves one HTML file (about 200 KB plus the data) that anyone can open in a web browser, with nothing to install: zoom and pan, click points for their details, switch datasets on and off, change the background, open each dataset's table, and play the replay with a time slider. It includes your logo and organisation name, colour scales, annotations and travel time areas (each with a key and a switch), the filter (and says so), and shows times in the zone you chose. Leaflet and the data are inside the file; only the map background needs the internet.
- **Who was here?:** in the Datasets panel, pick a place on the map (or use the map centre, or type coordinates) and a distance (25 m to 1 km). Every visible dataset's visits are listed with arrival and departure times, how long it stayed and how close it came. Routes are followed between recorded points, so a vehicle that drove past between two fixes is still found ("passed by between recorded points"), and datasets that didn't come close show their nearest approach. The place can be dragged, follows the filter, and the results can be saved as CSV.
- **How far in…? (travel time areas):** shade everywhere someone could walk, cycle or drive to from a place in up to four times at once (e.g. 10, 20 and 30 minutes), at a speed you choose — including faster than the speed limits. See [Travel time areas](#travel-time-areas) below.
- **PDF report:** a landscape A4 or US Letter report for clients, with a title, "prepared for" line and notes, a full-page map with a legend, a summary table (points, first/last time, duration, route distance, average speed), and optional tables of every point.
- **Your branding on exports:** in the Export dialog, choose a logo (PNG, JPEG, SVG or WebP; it's converted to PNG, empty space around it is trimmed automatically, and it's stored at up to 1600 × 800 so it stays sharp) and type an organisation name. **Size sliders** (50–300%) set how big the logo is on PDFs and on videos separately, with live previews of each, and videos can show the logo on a white panel or straight on the map. They're remembered in this browser. The logo appears top-right of the PDF's first page and the name in every page footer. In videos, both appear in the top-right corner. A **scale bar** (metric and imperial) and **north arrow** are added to the PDF map and videos; this can be turned off.
- **Replay details:** when a dataset is coloured by value, the moving route line is coloured too, in replay and in videos. While a vehicle is parked in one of its stops, a "Stopped 6m" label counts up beside it.
- **Table view and fixing points:** each dataset's table can be searched (name, date, coordinates or any column) and sorted by any column, 200 rows per page. Tick points (or *Select all matching* a search) and delete them, or *Edit* a point's name, date and time, coordinates (any supported format) and column values, with clear messages for invalid entries. With a filter on, *Delete the hidden points* removes everything the filter hides (e.g. all points before 08:00). Every change can be undone. **Export** each dataset as GeoJSON or CSV.
- **Private:** data stays in the browser (IndexedDB) and survives reloads. Nothing is uploaded to a server. (The one exception you choose yourself: a travel time area that follows roads sends its starting place, and nothing else, to a routing service.)
- **Project files:** *Save project file* writes every dataset, style and time zone to one `.json` file, for backups or for moving to another computer. *Open project file* adds its datasets to the map or replaces them. The panel shows when you last backed up, how much storage the app is using out of what the browser allows (split into your data and the offline copy, in Chrome and Edge), and warns if the browser can't save. The app asks the browser to keep its data permanently, and removing a dataset can be undone.
- **Time zones:** times that state their zone (`Z`, `+01:00`, Unix timestamps) are used exactly. For other times you choose the zone when importing, and it can be corrected later per dataset (daylight saving is handled). *Show times in* displays everything in your device's zone, UTC or any other zone, and every displayed time carries its zone label, including in PDFs and videos.
- **Large datasets:** markers are drawn on a canvas, so tens of thousands of points stay smooth. With 25,000 points, adding them takes about 0.25 s and the replay runs at about 40 frames per second. When 150 or fewer markers are in view, each one also gets an invisible focusable button, so keyboard and screen-reader users can Tab between them.
- **Works offline** once installed. Map tiles you've already viewed are cached. When a new version of the app is published, an open page reloads itself to match (or offers a *Reload* button if a window is open, the lasso is on or a replay is playing), so it never runs old scripts next to a new page.
- **Accessible:** keyboard operable (Tab between markers, Enter opens one), screen-reader labels and announcements, visible focus, shapes as well as colours to tell datasets apart, dark mode, reduced-motion support and a mobile layout.

## Cell sites

Draws mobile mast coverage as sectors: each row's **azimuth** (the direction the antenna faces, in degrees clockwise from north), **beamwidth** (how wide it spreads; 360 is a full circle) and **radius** (how far it reaches).

It never appears on a map by itself: each dataset has to be opted in, by ticking the cell sites box when adding data (or later in its Style dialog).

- **Switch:** it is on for everyone (`FEATURE_DEFAULTS.cellSites` in `js/config.js`). Open the app with `?cellsites=0` on the end of the address to hide it in your browser (it remembers), or `?cellsites=1` to show it again. Set the default to `false` to take it off for everyone.
- **On import:** the *Check your data* screen asks whether the data contains cell site information. The box is never ticked for you; if the column names look right it says so and has already picked the columns. Ticking it lets you choose the azimuth, beamwidth and radius columns, plus a default beamwidth and radius (and the radius unit) for rows that leave them blank.
- **Afterwards:** a dataset's **Style** dialog has the same controls, so existing data can be switched on or off later.
- **Sample:** *Try the cell site sample* in the Add data window (always there), the Datasets panel when it is empty, or *Download cell site sample CSV* under Help. It is separate from the ordinary sample data.
- **Exports:** sectors are included in all three.
  - *PDF report:* drawn on the map page (which is framed to fit whole sectors), with a sector shape in the legend and a **Cell sites** table on the summary page (sectors drawn, rows with no azimuth, beamwidth and radius ranges).
  - *Video:* drawn under the moving routes in every frame, including when the cell site data is itself the dataset being replayed. A video still needs some data with dates and times, so cell site data on its own can't make one.
  - *Interactive map file:* the sector outlines are saved inside the file. The viewer lists the sector count, shows/hides them with their dataset, and clicking one opens that antenna's details.
  - Only datasets switched on as cell sites are included, and nothing is added when the preview is off.

## Annotations

Labels, arrows, shaded areas, measured lines and circles you place yourself, for pointing at something in a report or showing how big it is. They aren't imported from a file: they make up their own layer, built by clicking the map, and they belong to the project rather than to any one dataset.

- **Switch:** it is on for everyone (`FEATURE_DEFAULTS.annotations` in `js/config.js`). Open the app with `?annotations=0` on the end of the address to hide it in your browser (it remembers), or `?annotations=1` to show it again. Set the default to `false` to take it off for everyone.
- **Placing one:** the **Annotations** box in the Datasets panel has *Add a label*, *Add an arrow*, *Add an area*, *Measure a line* and *Add a circle*. A label takes one click, an arrow takes two (where it starts, then where it points), an area takes a click per corner followed by *Finish the area*, a line takes a click per point followed by *Finish the line*, and a circle takes two (its centre, then a point on its edge). *Undo last point* takes back a point and Escape cancels the lot. While you are placing one, clicking the map doesn't open points or pick a place for "Who was here?", and vice versa — only one of them takes the clicks at a time.
- **Measurements:** while you draw, the size so far follows the mouse and shows in the panel. Afterwards the window shows every figure: a line's length and each leg; an area's area, perimeter and centre; a circle's centre, radius, diameter, area and circumference; an arrow's length; a label's position. *Copy measurements* puts them on the clipboard as text. Lines, areas and circles can also write their measurements on the map (ticked for new ones; areas from before measuring existed keep their old look until you tick it), and these show on the PDF and in videos too.
  - Distances and areas are measured on the Earth's real shape (the WGS84 ellipsoid that GPS coordinates use, with GeographicLib, accurate to well under a millimetre), not on the flat map (which stretches shapes more the further they are from the equator — in the UK by about 2.5 times in area). Figures are given in metric and imperial together: lengths in metres (below 1 km) or kilometres, with miles alongside (or feet, for 50 ft or less); areas in m² (below 1 km²) or km², with square miles alongside. No hectares or acres. Positions are latitude and longitude to six decimal places (about 10 cm).
  - The centre of an area is its centre of mass, which is also where its words now sit. If an area's outline crosses over itself, its area is shown as unclear rather than as a misleading number.
  - Figures are worked out from the shape each time, never stored, so they can't go out of date. Circles are kept as a centre and a radius (up to 1,000 km).
- **Words and colour:** after placing, a window asks for the words and a colour. A label is nothing but its words, so it must have some; an arrow or an area can have none. Six colours are offered, all readable on street, topographic and satellite backgrounds, plus any custom colour.
- **Changing one:** click it on the map, or press *Edit* in the list, to change its words and colour or delete it. Deleting can be undone, and so can *Remove all*.
- **Showing and hiding:** one tick box hides the whole layer without throwing anything away.
- **Exports:** annotations are in all three: the **PDF report**, **videos** and the **interactive map file**, on top of the data they point at, and the map is framed wide enough to fit them in. In the map file they look the same as in the app (the app hands over its own ready-made shapes), with hover text, and an *Annotations* switch and *Zoom to* button under *Also on this map*. They have no row in the PDF or video legend.
- **Kept with your work:** they are saved in this browser and written into project files, so they travel with the data. Everything read back from a file is checked first, like the rest of a project.
- **Limits:** up to 500 annotations, 120 characters of words each, and 200 corners per area or points per line.

## Travel time areas

*How far in…?* in the Datasets panel shades the area someone could reach from a starting place in a given time (an "isochrone" or drive time map).

- **Starting place:** pick it on the map, use the map centre or type coordinates. The start can be dragged afterwards, and the areas are worked out again.
- **Travelling by:** walking, cycling or driving.
- **Speed:**
  - *Walking* and *cycling* go at the speed you type (in mph or km/h). Each keeps its own speed, so switching between them doesn't lose what you typed.
  - *Driving* has three choices: **usual road speeds** (the typical speed for each kind of road, from its speed limit and type, with no traffic); **faster or slower than usual** by a percentage (20 is 20% faster on every road, so 60 in a 50 limit; −30 is slower, as in heavy traffic); or **a steady average speed** on every road, from side streets to motorways.
  - Faster than usual is worked out exactly: driving every road 20% faster gets you as far in 10 minutes as usual speeds get you in 12. So the routing service is asked for 12 minutes, and the area is labelled 10. The panel says which times were asked for.
- **Times:** up to four, e.g. `10, 20, 30`. Each gets its own shade of blue, darkest for the shortest, and the shading deepens towards the start. The panel lists each time with the area it covers.
- **Working it out:**
  - **Following roads and paths** (the panel just says it uses an online routing service; the details are under *Privacy* in Help) asks the free public [Valhalla](https://valhalla.github.io/valhalla/) routing service run by FOSSGIS (`valhalla1.openstreetmap.de`), which uses OpenStreetMap roads. **Only the starting place and the travel settings are sent, never any of your data**, and only when you ask. It allows up to 2 hours (of usual driving, so at 50% faster the longest is 80 minutes) and has no guarantee: if it is busy, down or you're offline, the panel says so and offers a rough estimate instead. It knows nothing about live traffic, traffic lights or waiting at junctions.
  - **Rough estimate** sends nothing and works offline: a circle whose radius is the speed × the time × 0.75, allowing for roads that wind about (a route is usually 1.2 to 1.4 times as long as the straight line). For driving at usual road speeds it assumes an average of 30 mph (48 km/h). Estimates are drawn with dashed outlines so they can't be mistaken for the real thing.
- **Afterwards:** *Zoom to areas*, *Show travel areas on the map* (to hide them without losing them), *Save as GeoJSON* (one MultiPolygon per time, with its minutes, how it was worked out and its area, plus the starting place), and *Clear*.
- **Exports:** in all three: the **PDF report** and **videos** (under the data, with a key above the datasets' legend saying how they were worked out, and the map framed to fit them), and the **interactive map file** (the same shading, with a key, each area's size, hover text, and a switch and *Zoom to* button under *Also on this map*). Nothing is sent when the map file is opened: the areas are stored in it. They're also saved in project files (see below).
- **Kept:** the settings and the last areas are saved in this browser, so they're still there after a reload without asking the service again.
- **Switch:** on for everyone (`FEATURE_DEFAULTS.reach` in `js/config.js`); `?reach=0` hides it in your browser and `?reach=1` shows it again.
- **Licences and credits:** Valhalla is MIT-licensed software; the areas are made from OpenStreetMap data (ODbL), so areas that follow roads always carry "© OpenStreetMap contributors" on the map, in every export and in the GeoJSON, whatever the background. The app asks the public server at most once a second and only when someone asks. See [docs/third-party-licences.md](docs/third-party-licences.md), including what to check before heavy or commercial use of the public server.
- **Kept in project files:** *Save project file* includes the areas (with their settings), and opening the file brings them back without asking the routing service again. *Replace everything* takes the file's areas (or none); *Add to the map* takes them only if there are none on the map already.
- **Your own routing service:** set `REACH_SERVICE` in `js/config.js` to your organisation's Valhalla server, and put the same address in `connect-src` in the Content-Security-Policy at the top of `index.html` (the browser refuses any other). Set `REACH_SERVICE` to `''` to offer only rough estimates.

## Running it

It's a static site with no build step. Any web server works.

```bash
npm start            # or: python3 -m http.server 8080 --bind 127.0.0.1
# open http://localhost:8080
```

> Opening `index.html` directly from disk (`file://`) won't work. Browsers only allow ES modules and service workers over http(s), or on `localhost`.

### Publishing on GitHub Pages

`.github/workflows/pages.yml` runs the tests and publishes the site on every push to `main`. You can also run it by hand from the **Actions** tab. To turn it on, do this once:

1. In the repository, go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Go to **Actions → Deploy to GitHub Pages → Run workflow**, or push a commit.

The app will be at `https://<org>.github.io/<repo>/`.

> GitHub Pages for a **private** repository needs a paid GitHub plan (Team or Enterprise). On those plans the published site is still public unless you have Enterprise Cloud with private Pages. Your data is never part of the site, though, because it stays in each user's browser.

### Visitor counts (GoatCounter)

The app can count visits with [GoatCounter](https://www.goatcounter.com). It's free for non-commercial use, uses no cookies (so no cookie banner is needed) and doesn't identify people. To turn it on, set `GOATCOUNTER_CODE` in `js/config.js` to your GoatCounter code, e.g. `'datamapper'` for `datamapper.goatcounter.com`. Leave it as `''` to turn counting off. Nothing is counted when running on localhost.

Besides page views, it counts these feature uses, by name only: `import-file`, `import-paste`, `sample-data`, `replay`, `export-pdf`, `export-video`, `export-video-follow`, `export-map`, `reach` and `reach-estimate`. They appear under **Events** in the GoatCounter dashboard. No coordinates, file contents or dataset names are ever sent. Counts are sent as plain image requests: no GoatCounter script is loaded into the app, so no outside code ever runs alongside people's data.

### Hosting for your organisation

Copy the folder to any static host: GitHub Pages, Netlify, Azure Static Web Apps, an S3 bucket, or an internal IIS or nginx server. It must be served over **HTTPS** for the app to be installable. Once it's open in Chrome or Edge, use *Install app* in the address bar. On iOS, use *Share → Add to Home Screen*.

The libraries in `vendor/` are copies of npm packages, listed with exact versions in `package.json` so that Dependabot can flag security problems in them. The app itself only uses the copies. To update one, change its version with `npm install --save-dev --save-exact <package>@<version>`, copy the new file from `node_modules/` into `vendor/`, and run the tests: they fail if a copy and its listed version don't match.

When you change any app file, bump `VERSION` in `sw.js` so installed copies pick up the update.

### Security

See [docs/security-audit.md](docs/security-audit.md) for the latest audit. In short: all data stays in the browser; the app runs only its own scripts (a Content-Security-Policy refuses anything else); everything read from files, including project files, is checked and shown as text, never run; CSV exports neutralise spreadsheet formulas; and saved map files carry their own policy that stops them sending data anywhere.

### Map tiles

The background layers are set in `js/config.js`. They're free, but each provider has a fair-use policy. OpenStreetMap's tile servers are meant for light use. If your organisation will use the app heavily, point `BASEMAPS` at your own tile server or a provider you have an agreement with. Also add the new tile host to `img-src` in the Content-Security-Policy at the top of `index.html` (and in `js/interactive.js` for map files), or the browser will refuse to load its tiles. Saved map files show Esri's street map (`FILE_STREET_MAP`) in place of OpenStreetMap's, because OpenStreetMap blocks tile requests from files opened from disk.

## Tests

```bash
npm install          # once: installs Playwright and axe-core for the browser tests
npx playwright install chromium   # once: the browser the tests drive
npm test             # unit tests: coordinate and date parsing, how the files fit together
npm run test:e2e     # browser tests: the whole app in headless Chromium (about 30 s)
npm run test:all     # both
```

The browser tests (`tests/e2e/`) cover importing every file type, splitting files, time zones, filters, stops and GPS jumps, branding (logo upload), the map, popups and keyboard access, styles, colour by value and shared scales, the points table (search, sort, edit, delete, split), the lasso, picking up new versions, "Who was here?", annotations (placing, measuring, editing, saving and on the PDF), where points are drawn (the map, its tiles, PDF and video, and map files, checked against the Web Mercator formula from London to Fiji's date line), travel time areas (with a stand-in routing service: what is sent, faster-than-usual driving, errors and the offline estimate), the interactive map file (opened on its own, desktop and phone), hostile input (script injection in CSVs and project files, spreadsheet formulas, the security policy), Undo, replay, PDF and video exports (fast and real-time), project files and storage warnings, accessibility checks (axe-core) in light and dark mode, and speed with 25,000 points. They start their own web server and use stand-in map tiles and a stand-in routing service, so they never touch the internet.

GitHub runs all of these on every push and pull request. The site is only deployed when they all pass.

## Project layout

```
index.html            App shell and dialogs
css/app.css           Styles (light/dark, mobile)
js/app.js             Start-up: connects the parts and loads saved data
js/state.js           Shared data (datasets, layers, preferences) and saving
js/util.js            Small shared helpers (lookup, escaping, toasts, downloads, dialogs)
js/mapview.js         The map: drawing datasets, popups, hover, keyboard targets
js/panel.js           Datasets panel, Undo, "Keep your work safe", "Show times in"
js/import-flow.js     Add data dialog: columns, time zones, splitting, samples
js/style-controls.js  Marker/line style controls and the time zone picker
js/settings.js        A dataset's Style dialog
js/nearby.js          "Who was here?" calculations (visits within a distance, entry/exit times)
js/nearby-ui.js       "Who was here?" panel: pick a place, list visits, CSV
js/interactive.js     Interactive map file export (one self-contained HTML file)
js/table.js           Points table (search, sort, edit, delete, split) and GeoJSON / CSV export
js/split.js           Splitting points into a new dataset: naming, styling, point-in-shape test
js/split-ui.js        The split step with Undo, and the map's lasso tool
js/project-ui.js      Saving and opening project files
js/export-ui.js       Export dialog (PDF / video / interactive map file)
js/importers.js       CSV/paste parsing, column detection, GeoJSON/GPX/KML
js/coords.js          Coordinate parsing (decimal, DMS, combined, WKT)
js/dates.js           Date/time parsing and formatting
js/icons.js           SVG marker shapes and palette
js/replay.js          Route replay / time slider
js/pointlayer.js      Canvas marker layer (fast drawing, hit-testing, keyboard targets)
js/project.js         Project file save / open, and checking everything read from one
js/colour.js          Colour by value (speed, time, columns) and colour scale
js/filters.js         Filter logic: date range, time of day, column / speed rules
js/filter-ui.js       The Filter and "Stops and problems" boxes in the panel
js/analysis.js        Finding stops, gaps in the recording and GPS jumps
js/annotations.js     Labels, arrows, lines, areas and circles you place yourself: the data, the checks on it and its measurements
js/measure.js         Lengths, areas, circles and centre points on the WGS84 ellipsoid, and writing them out
js/annotationlayer.js Drawing those as map shapes (the exports draw the same layers)
js/annotations-ui.js  The Annotations box: placing by clicking the map, editing, the list
js/reach.js           Travel time areas: speeds, the routing service's request and answer, rough estimates
js/reach-ui.js        The "How far in…?" box: starting place, settings, drawing the areas, GeoJSON
js/branding-ui.js     "Your branding": logo upload, trimming, size sliders and previews, organisation name
js/scalebar.js        Scale bar maths for exported maps
js/capture.js         Draws the map onto a canvas for exports
js/exporters.js       Video (fast WebCodecs MP4, or real-time fallback) and PDF report
js/samples.js         Built-in sample datasets
js/cellsites.js       Cell sites: guessing columns, sector shapes (no page code)
js/cellsites-ui.js    Cell sites: the column pickers on the import screen and Style dialog
js/store.js           IndexedDB persistence
js/config.js          Map tile providers
sw.js                 Service worker (offline + tile cache)
manifest.webmanifest  PWA manifest
viewer/               The viewer inside interactive map files (script + styles)
vendor/               Leaflet 1.9.4, PapaParse 5.7.2, jsPDF 4.2.1 + AutoTable 5.0.9, mp4-muxer 5.2.2, GeographicLib geodesic 2.2.0 (MIT; exported as a module, otherwise unchanged) (bundled for offline use)
tests/                Unit tests (*.test.mjs) and browser tests (e2e/)
```
