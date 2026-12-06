# Wisselschema – S.V. Den Hoorn

PWA voor het speel- en wisselschema van een jeugdteam.

## Functies
- **Wedstrijdvorm instelbaar** (tab *Opties*): 6, 8 of 11 spelers in het veld, aantal periodes, minuten per periode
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
- **Thuis / uit** per wedstrijd, met **speeltijd** (aftrap) en **aanvangstijd** (aanwezig). De aanvangstijd is
  standaard x minuten voor de speeltijd, apart in te stellen voor thuis en uit (tab *Opties*), en per wedstrijd aan te
  passen. Bij uitwedstrijden een **adres** met link naar Google Maps.
- **Taken** (aan/uit te zetten bij *Opties → Taken en Ridder*):
  - 🧺 **Wastas**: 1 kind per wedstrijd, zelf aanwijzen; de app toont wie het minst vaak was.
  - **Spelbegeleider** (fluitje-icoon; alleen thuis) en 🚗 **rijbeurten** (alleen uit, aantal auto's standaard instelbaar en
    per wedstrijd aan te passen). Per speler aan te vinken of de ouder spelbegeleider kan zijn / kan rijden.
    De app stelt voor wie het minst vaak was; altijd handmatig te wijzigen.
  - Taken tellen over alle opgeslagen wedstrijden (ook geplande), zodat vooruit plannen eerlijk blijft.
- 🛡️ **Ridder (laatste man)**: rouleert tussen de veldspelers. Standaard één Ridder per kwart/helft; bij *Opties*
  is een ander aantal minuten in te stellen. De Ridder staat zijn hele beurt in het veld (de generator houdt daar
  rekening mee), is nooit de keeper en nooit twee beurten achter elkaar dezelfde. Verdeling eerlijk binnen de wedstrijd
  en over het seizoen (Ridder-minuten in de statistiek).
- **Printen**: compact overzicht op één A4, per periode een tabel met wissels en Ridder.
- Het gedeelde schema toont geen tabel met speeltijden per speler.
- **Handmatig aanpassen**: elke naam is te wijzigen, fouten worden gemarkeerd.
- **Delen** via unieke URL: het schema (incl. wedstrijdvorm) zit in de link (`#s=...`). Andere coaches openen hem en
  kunnen het in hun eigen historie opslaan.
- Werkt offline, installeerbaar op telefoon, back-up maken/terugzetten (gegevens staan alleen lokaal).

## Publicatie
De app staat op **https://wisselschema.1394.nl/**.

- `public/` – de app zelf (statische bestanden).
- `wrangler.jsonc` – Cloudflare Worker `wisselschema` met alleen statische bestanden, op het custom domain
  `wisselschema.1394.nl`.
- Publiceren: Cloudflare Workers Builds is gekoppeld aan deze repo; elke push naar `main` wordt automatisch gedeployed.
  Handmatig kan ook: `npx wrangler deploy` (met Cloudflare API-token in de omgeving).

## Licentie
MIT – zie [LICENSE](LICENSE). Het clublogo in `public/icons/` valt niet onder deze licentie.

Bij een nieuwe versie: verhoog `VERSION` in `public/sw.js`, zodat telefoons de update ophalen.
