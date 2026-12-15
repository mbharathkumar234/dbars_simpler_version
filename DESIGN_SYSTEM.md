# DBARS interface guide

The main commuter actions are Find Bus, Vote for Route and My Votes. The QR entry keeps sign-in and registration together. The public timetable remains available at /predict. Authenticated commuters see Home, Find Bus, Vote for Route and My Votes in that order.

## Layout

- Use a 4 px spacing unit and 12–16 px mobile gutters. Group connected information on one panel. Keep the boarding stop, transfer stops and destination above optional details.
- Use the shared BusNumberBadge for service identifiers. Never parse a route suffix by splitting on hyphens. Extended labels may break at spaces only. Keep the original string for data and links.
- Use the existing Inter and system font stack. Use 16 px mobile inputs, 20 px primary bus numbers and a smaller size for extended labels. Use the local script’s natural shaping and line height.
- Use --panel for surfaces, --brand-strong for transit information and --vote-color for demand messaging. The filled voting action uses white text on #5834bc. The current voting tab has an additional mint marker. Other actions use the subdued teal-to-blue gradient.
- Preserve at least 44 px for key tap targets. Reserve 50 px for a clear control or password toggle. Allow keyboard navigation, Escape, visible focus and reduced motion. Use browser dialogs for modal focus containment.
- Theme initialization reads the existing JSON preference before React starts. With no saved preference the current system scheme applies. The language context updates the document language. Keep new translation keys synchronized across English, Kannada, Hindi and Telugu.

See frontend/src/styles.css, components/BusNumberBadge.tsx, components/PasswordInput.tsx and components/Navbar.tsx. Avoid reintroducing global transitions or hiding horizontal layout defects.
