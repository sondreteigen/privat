# Valgfritt etteroppgjør med priser fra eSett

Hva ville de samme åtte kvarterene med ubalanse kostet med prisene fra en valgt kveld i NO4? Verktøyet holder alle simulerte ordrer og uttak fast. Bare ubalanseprisene endres. Resultatet sier derfor ingenting om hvilken fortjeneste en trader kunne oppnådd den kvelden.

## Bruk

Kjør fra prosjektroten med Node.js 20 eller nyere. Ingen tilleggspakker kreves. Bruk eksisterende `output/paths.csv` eller opprett den med `Rscript --vanilla run.R`.

1. Skriv ut adressen for ønsket dato med `node tools/esett.mjs 2026-01-15 --url`. Åpne adressen i en nettleser og lagre det uendrede JSON-svaret lokalt som `priser.json`.
2. Kjør `node tools/esett.mjs 2026-01-15 --file priser.json`. Bare dette trinnet er nødvendig dersom du allerede har filen.
3. Alternativt gjør `node tools/esett.mjs 2026-01-15 --fetch` ett offentlig API-kall og etterberegner direkte. Dette er den eneste kommandoen som bruker nettverk.

En vellykket kjøring skriver over `output/esett.csv` og viser prisene i konsollen. Ved feil i valideringen blir en eventuell tidligere resultatfil liggende. Sjekk datoen. Behold råfilen separat hvis du vil gjenskape et bestemt oppgjør. Prisene kan bli revidert.

## Les resultatet

Koble `row_id` til **samme kjørings** `output/stress.csv` for å finne strategi og scenario. Bare gjennomførbare planer har et kvartersforløp. `date_oslo` angir leveringsdato. `source` viser om data kom fra fil eller direkte oppslag. En lokal fil kan inneholde testdata.

- `trade_eur` er summen av de simulerte handlene som gikk gjennom.
- `imbalance_eur` er summen av hvert kvarters signerte avvik i MWh ganger ubalanseprisen i EUR/MWh. Mer uttak enn kjøpt gir positivt avvik i denne modellen. Negative priser er gyldige.
- `net_cost_eur` er summen av disse to beløpene. Døgnkjøp, gebyrer og verdien av manglende lading er utelatt.
- `unmet_mwh` viser manglende lading. Sammenlign kostnader innen samme scenario bare når alle strategiene du sammenligner har levert fullt.

## Datakontroll og kilder

[eSetts OpenAPI-spesifikasjon](https://api.opendata.esett.com/openapi?format=json) beskriver `GET /EXP14/Prices` og `SinglebalancePriceDTO`. Spørringen bruker [NO4s EIC-kode](https://www.entsoe.eu/fileadmin/user_upload/edi/library/downloads/Market_Areas_v2.0.pdf#page=33) og UTC-grenser beregnet for kl. 22.00 til midnatt i Europe/Oslo. Den 15. januar 2026 er intervallet 21.00–23.00 UTC, med siste start kl. 22.45 UTC.

Importen leser `timestampUTC`, `mba`, `imblPurchasePrice` og `imblSalesPrice`. Den krever åtte unike kvarterer i NO4 med like, numeriske kjøps- og salgspriser per kvarter. Se [eSett om UTC og kvartersdata](https://www.esett.com/news/changes-in-open-data-due-to-introduction-of-15-minute-isp/), [håndboken kap. 7.1.1 om enpris i Norge](https://www.esett.com/handbook/) og [vilkårene](https://opendata.esett.com/terms). eSett oppgir [CC0 for åpne data](https://www.esett.com/app/uploads/2025/05/eSett-Customer-Committee-Spring-2025-presentations.pdf#page=34).

Kjør `node --test tests/test_esett.mjs` uten nett. Testene bruker konstruerte prisrader. De kontrollerer blant annet overgangene mellom sommer- og vintertid og sammenligner med R-modellen ved fast pris. Direkte uthenting av historiske NO4-priser er ikke verifisert.
