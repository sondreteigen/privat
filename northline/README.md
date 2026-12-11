# Northline

What changes if I buy two more shares? Northline compares a proposed trade with the current portfolio. It shows the effect on cash, position weights and the loss at a price you choose, while keeping the transaction ledger unchanged.

[Download the offline demo](https://github.com/sondreteigen/privat/raw/refs/heads/main/northline/demo/Northline.html) · [User guide](docs/guide.md) · [Calculation tests](test/)

![Northline compares a proposed purchase of two Microsoft shares with the existing position, including the effect on cash, weight and downside.](docs/trade-preview.jpg)

## Reproduce the trade in the screenshot

Open [Northline.html](demo/Northline.html) locally in a browser. The demo uses six example positions and fixed scenario prices. It works without a data subscription or an API key.

1. Go to **Holdings → Trade preview** and choose **MSFT**.
2. Select **Buy**, enter **2** shares at **420 USD** each and set the fee to **1 USD**. Leave the deposit blank.
3. Enter **350 USD** as the downside price. The saved price for MSFT is 420 USD.

| Measure | Current | Proposed |
| --- | ---: | ---: |
| Shares | 28 | 30 |
| Cash | $6,850 | $6,009 |
| MSFT weight including cash | 20.21% | 21.65% |
| Portfolio value | $58,200 | $58,199 |
| Loss if MSFT falls to $350 | $1,960 | $2,100 |

The two extra shares increase the loss in this scenario by **$140**. Each loses $70 if the price falls from $420 to $350. The $1 fee reduces portfolio value at execution. All other prices and exchange rates stay fixed.

The percentages use total portfolio value including cash. The overview's **Largest positions** panel uses invested value, so its weights differ.

## How the numbers are calculated

| Component | What it does |
| --- | --- |
| [Portfolio ledger](src/portfolio.js) | Reconstructs positions, cash and average cost from transactions. Separates external cash flows from investment gains and links daily returns. |
| [Trade preview](src/trade-preview-model.js) | Calculates fees, cash needs and changes in exposure. If another holding lacks a price, the preview still shows amounts it can calculate and withholds portfolio weights. |
| [Rebalancing](src/rebalance-model.js) | Allocates a new deposit toward target weights without selling positions. Rounding residuals stay in cash. |
| [Market data](src/feed-router.mjs) | Routes requests to configured providers. The [browser client](src/providers.js) tracks the source and time of observations. |

## Run from source

Use Node.js 20 or later. There are no packages to install. From the repository root, run

```sh
cd northline
node --test
node scripts/build.mjs
node scripts/serve.mjs
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). The source app starts with example holdings and waits for prices. Use **Holdings → Set price** to supply your own assumptions. Network feeds require connectivity and some providers require your own credentials.

The standard build also produces `dist/client/northline-offline.html`. Run `node scripts/build-demo.mjs` from this folder to recreate the separate [worked example](demo/Northline.html) with its fixed prices. The script reads only the bundled example data and the build output.

## Data and privacy

The browser saves portfolio changes locally. Exported backups and files created with **Download offline** can include your holdings and transactions. Keep personal exports out of the repository. The [guide](docs/guide.md) covers data sources, manual prices, FX, import and export, and gaps in historical returns.
