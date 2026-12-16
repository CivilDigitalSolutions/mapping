# Third-party licences and services: travel time areas

A review of what the travel time areas ("How far in…?") depend on, what each one's terms ask of us, and what the app does about it. Reviewed December 2026.

**What was checked against the source and what wasn't.** The Valhalla licence was read from the source (its `COPYING` file). The FOSSGIS server terms, the OpenStreetMap Foundation's attribution and ODbL guidelines and openstreetmap.org/copyright could not be fetched from the environment this was written in. Those sections are based on the well-known terms. **Someone should read those pages before relying on this review.** The links are below.

## 1. Valhalla, the routing software: MIT licence, no conflict

- Source: <https://github.com/valhalla/valhalla/blob/master/COPYING>, "The MIT License (MIT)", © Valhalla contributors and Mapillary AB / Mapzen.
- MIT lets anyone use the software, including commercially. Its one condition is to keep the copyright notice in "all copies or substantial portions of the Software".
- **The app contains no Valhalla code.** It sends requests to a Valhalla server, so the MIT condition doesn't apply to us. That stays true if your organisation runs its own Valhalla server (`REACH_SERVICE` in `js/config.js`). The server's own copy of Valhalla carries the notice.
- The app credits Valhalla anyway: "routed by Valhalla", on the map and in exports.

## 2. OpenStreetMap data, which the areas are worked out from: ODbL 1.0, needs credit (now done)

Areas that follow roads are computed from OpenStreetMap data, which is under the Open Database Licence (ODbL) 1.0.

- **Maps, PDFs, videos and the interactive map file are "Produced Works".** They need a visible credit to OpenStreetMap ("© OpenStreetMap contributors", with a link to or mention of <https://www.openstreetmap.org/copyright>). They don't have to be shared under ODbL.
  - **Gap found and fixed:** before this review, the only OpenStreetMap credit came from the map background. With the *Satellite* background (Esri) the areas were shown without one. Now areas that follow roads always add their own line, "Travel areas © OpenStreetMap contributors, routed by Valhalla". It appears in the map's credit line, so it's also on PDFs and videos (which copy that line), and in interactive map files, whatever background is chosen.
- **The GeoJSON file is data, not a picture.** Polygons extracted from OpenStreetMap data could count as a "Derivative Database". If so, anyone who shares that file publicly would need to make it available under the ODbL as well. Keeping it for your own work, or using it inside a report (a Produced Work), is fine.
  - What the app does: each area in the GeoJSON carries a `source` property naming OpenStreetMap contributors, the ODbL and the copyright page. Anyone you give the file to can see its terms.
  - What to tell users or clients: if they publish the GeoJSON itself, publish it under the ODbL with that credit. If they only use it in a map or report, credit OpenStreetMap on the map.
- **Rough estimates use no outside data**, so they carry no credit (and get none).
- Read: <https://www.openstreetmap.org/copyright>, <https://osmfoundation.org/wiki/Licence/Attribution_Guidelines>, and the OSMF's Produced Work and Substantial guidelines (linked from <https://osmfoundation.org/wiki/Licence/Community_Guidelines>).

## 3. The FOSSGIS public Valhalla server: fair use, no guarantee. Check the terms before heavy or commercial use

FOSSGIS e.V. runs `valhalla1.openstreetmap.de` for free, mainly for openstreetmap.org's own routing. Public servers like this generally allow light use by people. They ask apps not to send heavy, bulk or automated traffic. They give no guarantee of service, and they can block traffic that misuses them.

What the app does to stay within fair use:

- It asks only when a person asks: pressing the button, picking a start, or dragging the start. It never asks in the background, in bulk, or when a saved map, project file or reload brings areas back.
- **At most one request a second.** Dragging the start about quickly waits rather than sending a burst (added in this review).
- One request per question, with up to 4 times in it, limited to 2 hours (the server's usual maximum).
- It doesn't hide where requests come from. Browsers send an `Origin` header with these requests, which names the site the app is served from, so the operator can see the traffic is from this app and contact or limit it.
- If the server refuses or is busy, the app says so and offers a rough estimate. It doesn't retry automatically.

**Open question for Civil Digital:** the FOSSGIS terms at <https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/> (in German) may limit use in a commercial product or service, or how many requests are allowed. If Data Mapper is used commercially or by many people, the dependable route is to run your own Valhalla. The software is free (MIT) and the OpenStreetMap data is free (ODbL); the cost is a server. You could also use a paid routing provider. Either way it's one setting (`REACH_SERVICE`) plus the Content-Security-Policy line.

## 4. Privacy

- Only the starting place and the travel settings are sent, and only to the routing service named in the Content-Security-Policy. Help → Privacy says so.
- A starting place can be personal data, for example someone's home. FOSSGIS is based in Germany, so the request stays within GDPR's reach. If your privacy notice for clients lists who data goes to, add the routing service. *Rough estimate* sends nothing, for cases where even the place mustn't leave the device.

## 5. GeographicLib (bundled): MIT licence, notice kept

- `vendor/geographiclib/geodesic.mjs` is GeographicLib's geodesic routines 2.2.0 by Charles Karney, from the npm package `geographiclib-geodesic`. It measures distances, areas and circles on the WGS84 ellipsoid.
- Unlike Valhalla, this code **is** distributed with the app. MIT asks for the copyright and permission notice to go with it: `vendor/geographiclib/LICENSE.txt` keeps it, and the file's first line names the library and its licence.
