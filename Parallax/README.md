# Parallax · Monte Carlo-simulator for opsjoner

Utforsk hvordan kurs, volatilitet og tid til forfall påvirker prisen på en europeisk kjøps- eller salgsopsjon. Parallax simulerer opptil én million sluttkurser og viser hvor presist estimatet treffer Black–Scholes-prisen.

![Et utvalg kursbaner fra standardeksempelet, farget etter sluttkurs relativt til innløsningskursen](docs/preview.svg)

## Kom i gang

1. Åpne [Parallax-Monte-Carlo.html](Parallax-Monte-Carlo.html) på GitHub og velg **Download raw file**.
2. Åpne den nedlastede filen i nettleseren. Hele simulatoren kjører lokalt uten installasjon.
3. Velg **Call** eller **Put**, juster forutsetningene og trykk **Kjør simulering** for å trekke et nytt utvalg.

Du kan også klone prosjektet og åpne [src/index.html](src/index.html) direkte. Lagrede scenarier blir i nettleseren du bruker.

## Et eksperiment med volatilitet

Start med standardeksempelet og lagre resultatet. Endre volatiliteten fra 30 % til 60 % uten å endre de andre feltene. Simulatoren gjenbruker de tilfeldige trekningene mens du justerer forutsetningene. Sammenlign så prisen, andelen med positiv utbetaling og formen på sluttkursfordelingen.

| Standardeksempel | Verdi |
| --- | ---: |
| Spotpris og innløsningskurs | 100 kr og 105 kr |
| Tid til forfall | 180 dager |
| Årlig volatilitet | 30 % |
| Risikofri rente og utbytteavkastning | 4,5 % og 1 % |
| Simuleringer og frø | 100 000 og 630 |
| Monte Carlo-pris for call | 6,97 kr |
| Black–Scholes-pris | 6,98 kr |
| Omtrentlig 95 % konfidensintervall | 6,90–7,03 kr |
| Andel med positiv utbetaling | 39,8 % |

## Utforsk resultatene

- Dra i **3D-grafen** for å rotere den. Pek på en bane for å se kurs og utbetaling. Dobbeltklikk for å gjenopprette synsvinkelen.
- Følg **konvergensgrafen** for å se hvordan prisestimatet utvikler seg når stadig flere simuleringer tas med.
- Undersøk **delta, gamma, vega, theta og rho**. Vega og rho måles per prosentpoeng, theta per kalenderdag.
- Velg et punkt på **prisflaten** for å bruke en ny kombinasjon av spotpris og volatilitet i Monte Carlo-modellen.
- Eksporter nøkkeltall og kursbaner til CSV eller lagre 3D-grafen som PNG.

## Beregningsmetode

Underliggende kurs følger geometrisk brownsk bevegelse under det risikonøytrale sannsynlighetsmålet. For en standardnormal trekning $Z$ beregnes sluttkursen direkte.

$$
S_T = S_0 \exp\left[(r-q-\tfrac12\sigma^2)T + \sigma\sqrt{T}Z\right]
$$

Tiden måles i år med 365 kalenderdager. Modellen bruker konstant volatilitet, kontinuerlig rente og kontinuerlig utbytteavkastning. Prisen er gjennomsnittlig utbetaling diskontert med $e^{-rT}$.

Hver trekning kombineres med sin antitetiske motpart $-Z$. Standardfeilen beregnes fra de uavhengige pargjennomsnittene. Konfidensintervallet måler usikkerheten i Monte Carlo-estimatet gitt modellforutsetningene. Ved få representative utbetalinger skjules intervallet.

3D-grafen viser et utvalg på 128 baner. Brownske broer fyller inn mellomliggende verdier frem til de simulerte sluttkursene. Pris og histogram bruker hele utvalget. Prisflaten og sensitivitetsmålene beregnes analytisk med Black–Scholes.

**Avgrensning**  
Eksempelet bruker fiktive markedsdata. Modellen gjelder europeiske opsjoner uten tidlig innløsning. Risikonøytral sannsynlighet for positiv utbetaling må skilles fra sannsynligheten for å tjene penger etter at premien er betalt.

## Utvikling og tester

Kjør kommandoene fra prosjektmappen med Node.js. Ingen eksterne pakker trengs.

```sh
node tests/quant.test.cjs
node scripts/build.cjs
node scripts/build.cjs --check
```

Testene dekker blant annet kjente opsjonspriser, put–call-paritet, sensitivitetsmål, standardfeil, reproduserbarhet, ekstrem volatilitet og null volatilitet. Byggeskriptet samler nettleserkoden i én HTML-fil. Siste kommando kontrollerer at filen svarer til kildekoden.

| Fil | Ansvar |
| --- | --- |
| [quant.js](src/quant.js) | Simulering, prising og statistikk |
| [space.js](src/space.js) | Projeksjon og avspilling av kursbaner |
| [charts.js](src/charts.js) | Fordeling, konvergens og sensitivitetsmål |
| [surface.js](src/surface.js) | Interaktiv prisflate |
| [app.js](src/app.js) | Parametere, scenarier og eksport |

## Fagkilder

- [Boyle, Broadie og Glasserman – Monte Carlo Methods for Security Pricing](https://business.columbia.edu/sites/default/files-efs/pubfiles/4336/monte_carlo_methods_security_pricing.pdf)
- [Aswath Damodaran – Opsjonsprising med utbytte](https://pages.stern.nyu.edu/~adamodar/pdfiles/country/option.pdf)
