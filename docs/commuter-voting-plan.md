# DBARS commuter voting plan

| Phase | Must achieve before advancing | Should achieve |
| --- | --- | --- |
| 1. Find the boarding stop | Resolve a fresh browser location against individual stop coordinates in the local dataset. Enforce a 100-metre radius on the server, accounting for reported accuracy. | Display the stop name automatically, handle denied permission and allow a retry. |
| 2. Save the usual commute | Let signed-in commuters save their boarding and destination stops and their boarding and arrival windows for both directions. | Support overnight journeys, editing and removal. Treat the profile as optional. |
| 3. Count demand | Recheck the stop on submission. Enforce one accepted vote per account and boarding stop per Bengaluru calendar day, including simultaneous requests. Feed accepted votes into depot recommendations. | Show how many votes match the saved commute at boarding time, and preserve historical records outside accepted demand. |
| 4. Verify and document | Run boundary, duplicate, profile and recommendation tests, build the frontend, and regenerate the Graphify knowledge graph and Archify architecture from the integrated source. | Exercise the browser flow and record outstanding field checks. |

The implementation uses browser geolocation, existing stop data, FastAPI and MongoDB. The phone supplies an estimated location. A saved arrival time describes the intended journey. Actual arrival would require a separate observation.
