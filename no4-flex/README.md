# Kveldsvakt i Tromsø

**Er det verdt å bruke 25 euro ekstra for å ha ladet én megawattime mer før kl. 23.30?**

Et fiktivt bussdepot i NO4 har kjøpt 4 MW fra kl. 22 til midnatt. Kl. 18 får vi vite at bussene kommer en halvtime senere enn planlagt. Behovet er fortsatt 8 MWh. En plan som flytter ladingen til de rimeligste kvarterene, er avhengig av at depotet kan trekke 6 MW helt frem til midnatt.

**Prøv selv.** Last ned [index.html](index.html) og åpne den i en nettleser. Velg en plan og trykk «Vis utfallet». Endre så tilgjengelig effekt fra 4 til 6 MW. [Arbeidsprøven på én side](docs/NO4.pdf) viser regnestykket.

![Interaktiv vakt med tre alternative ladeplaner](docs/kveldsvakt.png)

## Beslutningen før utfallet er kjent

Uten å endre volumet for kvelden må vi selge 2 MWh i de to første kvarterene og kjøpe inn igjen 2 MWh senere. Vi antar at alle handler i dette eksemplet gjennomføres som planlagt.

| Ladeplan | Merkostnad før avregning | Ladet kl. 23.30 | Levert hvis vi får 4 MW fra kl. 23.30 |
| --- | ---: | ---: | ---: |
| Lavest kostnad | 40,00 € | 5 MWh | 7 MWh |
| Sikkerhetsmargin | 65,00 € | 6 MWh | 8 MWh |
| Tidligst mulig | 67,50 € | 6 MWh | 8 MWh |

De to første planene selger for 60 euro. Den første kjøper for 100 og den andre for 125 euro. Garanteres 6 MW hele veien, kan vi spare differansen. Må vi klare oss med 4 MW siste halvtime, trenger vi minst 6 MWh innen kl. 23.30. Hvis bussene kommer først kl. 22.45, er maksimalt uttak 6 MW × 1,25 t = 7,5 MWh. Da må avtalen med depotet avklares før handel.

**Hvorfor gir to planer med samme energileveranse ulik ubalanse?** Ved tidligst mulig lading er de to siste kvarterene planlagt med 1,5 og 0,5 MWh. En grense på 4 MW gir faktisk uttak på 1 og 1 MWh. Avvikene er −0,5 og +0,5 MWh. De går i null som sum, men gir 1 MWh absolutt ubalanse. Hvis prisene i kvarterene er ulike, kan det gi en kostnad selv når timevolumet stemmer.

## Kjør lokalt

Bruk base R fra prosjektroten. Hovedmodellen trenger verken nett, nøkler eller ekstra pakker. Testet i R 4.6.1.

```sh
Rscript --vanilla tests/test_dispatch.R
Rscript --vanilla build_demo.R
```

I RStudio med prosjektmappen som arbeidsmappe kan du kjøre `source("build_demo.R", encoding = "UTF-8")`. Filen kjører [run.R](run.R), som skriver fire CSV-filer og summerer testen. Deretter bygges den frittstående nettsiden fra [malen](demo/template.html). JavaScript velger mellom de ferdig beregnede resultatene fra R.

### Endre et premiss i R

```r
source("R/dispatch.R", encoding = "UTF-8")
kveld <- depot(delay_min = 30)
plan <- dispatch(kveld, strategy = "robust", reserve_mw = 4)
if (plan$feasible) {
  oppgjor <- settle(plan, actual_mw = 4, fill = 0.75,
                    imbalance_price = c(40, 41, 65, 70, 45, 39, 120, 90))
  print(oppgjor$quarters)
  print(oppgjor$unmet_mwh)
} else {
  print(plan$gap_mwh)
}
```

## Modell og avgrensninger

I [dispatch.R](R/dispatch.R) er energien i hvert kvarter lik gjennomsnittseffekten ganger 0,25 timer. For planlagt uttak **x** og opprinnelig kjøp **b**, begge i MWh, er ny nettoordre **x − b**. Planlagt merkostnad i hvert kvarter er

```text
maks(x − b, 0) × kjøpspris − maks(b − x, 0) × salgspris
```

Effektgrensen og ankomsttiden bestemmer hvor mye som kan lades. I de to optimerte planene behandles hver MWh opp til opprinnelig kjøp som tapt salgsinntekt. Deretter gjelder kjøpsprisen. Fordi salgsprisen ikke er høyere enn kjøpsprisen, kan disse delene sorteres etter stigende pris. Utover totalt energibehov har vi ingen bindinger mellom kvarterene. Dette er grunnen til at den enkle sorteringen gir et minimum i akkurat denne modellen. Ved lik pris brukes opprinnelig volum først, deretter tidligste kvarter.

* **Lavest kostnad** bruker 6 MW etter ankomst.
* **Sikkerhetsmargin** reduserer tillatt effekt til 4 MW fra kl. 23.30 ved planleggingen. Dette beskytter bare mot det angitte effektfallet.
* **Tidligst mulig** bruker ledig kapasitet i tidsrekkefølge uten å vurdere pris.

Algoritmen kjenner ikke faktisk sluttkapasitet eller utførelsesgrad når den legger planen. Ved redusert effekt kl. 23.30 forsøker depotet å hente inn manglende lading i neste kvarter, uten ny handel. Ubalanse måles som uttak minus opprinnelig kjøp minus gjennomført nettoordre. Oppgjøret summerer utført handel og signert avvik ganger ubalanseprisen. Manglende energi ved avgang måles separat. Et godt oppgjør kan skjule en mislykket levering.

### Stresstest

| Variabel | Verdier |
| --- | --- |
| Ankomst | 22.00, 22.15, 22.30, 22.45 |
| Kjøp fra 22.30 i en halvtime | 35, 45, 85, 125 EUR/MWh |
| Andre kjøpspriser, i tidsrekkefølge | 35, 40, 60 EUR/MWh |
| Salgspris | Kjøpspris minus 5 EUR/MWh |
| Faktisk grense fra 23.30 | 2, 4, 6 MW |
| Utført andel av hver ordre | 75 eller 100 % |
| Ubalansepris | 75 EUR/MWh i begge retninger |

96 kombinasjoner gir 288 planvurderinger og 216 gjennomførbare planer. 24 av situasjonene er fysisk umulige for alle strategiene. I de 72 øvrige når strategiene målet i henholdsvis 48, 56 og 64 tilfeller. Tallene er følsomhetstester med lik vekt, ikke estimerte sannsynligheter. Bare de 48 tilfellene der alle leverte 8 MWh inngår i sammenligningen av gjennomsnittskostnad. Dette utvalget utelater de vanskeligste tilfellene. For å kåre en økonomisk vinner trengs både sannsynligheter og kostnaden ved manglende lading.

| Fil | Innhold |
| --- | --- |
| [dispatch.csv](output/dispatch.csv) | Eksempelet øverst, åtte kvarter per strategi |
| [stress.csv](output/stress.csv) | Plan, gjennomførbarhet, udekket behov og kostnad |
| [paths.csv](output/paths.csv) | Alle 1 728 kvarter med ordreforslag, gjennomførte handler og avvik |
| [summary.csv](output/summary.csv) | Summer og gjennomsnitt per strategi |

Testene kontrollerer enheter, negative priser, delvis handel, umulige planer og fortegn. To kostnadsminima sjekkes mot uttømmende søk i 30 små problemstillinger. [Valgfri import fra eSett](docs/esett.md) kan erstatte den konstante ubalanseprisen i en separat etterberegning. Lokal import er testet på konstruerte data. Direkte innhenting er ikke verifisert.

## Bakgrunn

Eksempelet er inspirert av [STERN i Breivika](https://www.tromskraft.no/nyheter/smart-tromso-energy-and-resilient-net-et-smartere-og-lokalt-energisamfunn). Se også [Nord Pool om kvartershandel](https://www.nordpoolgroup.com/en/trading/transition-to-15-minute-market-time-unit-mtu/) og [eSett om avregning](https://www.esett.com/handbook/).

Alle modellpriser, effekter, ankomsttider og posisjoner er fiktive. De beskriver ingen faktisk drift. Modellen omfatter én samlet last ved inntaket uten ladetap, batterikurver, ordrebok, markedsfrister, gebyrer eller andre posisjoner i porteføljen. Ingen ordre sendes. KI er brukt til å utforme arbeidsprøven og til å skrive, kontrollere og teste kode. Ingen private investeringsmodeller, lukkede forskningsdata eller kundedata inngår.

