# Wisselschema – S.V. Den Hoorn

PWA voor het speel- en wisselschema van een jeugdteam.

## Functies
- **Wedstrijdvorm instelbaar** (tab *Team*): 6, 8 of 11 spelers in het veld, aantal periodes, minuten per periode
  en aantal wisselblokken per periode. Snelkeuzes:
  - 6 tegen 6: 4 × 10 min, wissel elke 5 min (zoals het Excel-formulier)
  - 8 tegen 8: 2 × 30 min, wissel elke 10 min
  - 11 tegen 11: 2 × 35 min, wissel elke 17,5 min
- **Spelerslijst** beheren en per wedstrijd spelers aanvinken.
- **Vaste keepers**: markeer een of meer spelers (of een invaller) met 🧤. Zijn er vaste keepers bij de wedstrijd,
  dan keepen alleen zij, eerlijk verdeeld over de periodes. Zonder vaste keeper rouleert het hele team.
- **Invallers** toevoegen; ze doen volledig mee in het schema, maar tellen niet mee in de statistiek.
- **Schema genereren** op basis van historie: keepers = wie per gespeelde wedstrijd het minst heeft gekeept.
  Elke keeper die niet de hele wedstrijd keept staat minimaal 1× wissel. De overige wissels worden zo verdeeld dat
  iedereen evenveel speeltijd in het veld krijgt (keepen telt niet als speeltijd); een restbeurt gaat naar wie
  historisch de meeste speeltijd per wedstrijd had. De keeper van een periode staat in die periode nooit wissel.
  Achter elkaar wissel wordt vermeden. Alleen wedstrijden gemarkeerd als *Gespeeld* tellen mee.
- **Handmatig aanpassen**: elke naam is te wijzigen, fouten worden gemarkeerd.
- **Delen** via unieke URL: het schema (incl. wedstrijdvorm) zit in de link (`#s=...`). Andere coaches openen hem en
  kunnen het in hun eigen historie opslaan.
- Werkt offline, installeerbaar op telefoon, back-up maken/terugzetten (gegevens staan alleen lokaal).

## Publicatie
De app staat op **https://school.1394.nl/wisselschema/** (niet gelinkt vanaf de Schooltools-overzichtspagina).

- `public/wisselschema/` – de app zelf (statische bestanden).
- `wrangler.jsonc` – Cloudflare Worker `wisselschema` met alleen statische bestanden, op de route
  `school.1394.nl/wisselschema*`. De rest van school.1394.nl wordt door het bestaande Pages-project bediend.
- Publiceren: `npx wrangler deploy` (met Cloudflare API-token in de omgeving).

## Licentie
MIT – zie [LICENSE](LICENSE). Het clublogo in `public/wisselschema/icons/` valt niet onder deze licentie.

Bij een nieuwe versie: verhoog `VERSION` in `public/wisselschema/sw.js`, zodat telefoons de update ophalen.
