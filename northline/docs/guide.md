# Northline

Northline is a dark, browser-based dashboard for personal US stock, crypto, and memecoin tracking. It starts with clearly labeled example holdings in USD and a watchlist that includes SPY and QQQ. Quotes come from the free data integrations and saved dated marks.

The sidebar opens a separate page for each part of the dashboard. Use the tree on **Overview** to jump directly to the performance chart, a calculator, or another service. Page links and browser back and forward work in the website and the standalone HTML.

## Use it offline

In the dashboard, use **Download offline**. Open `Northline.html` in a current browser. It contains your portfolio, saved quotes and history, FX observations, watchlist, cached headlines, the latest saved US stock directory, and recently discovered tokens. Offline prices are labeled **Last saved** with the original source and timestamp. Performance uses the saved history and preserves coverage gaps. The stock directory has a dated bundled snapshot for first-time offline use. Searching for new on-chain tokens requires a connection.

Changes made in one browser profile or copy use that browser's local storage. Use **Export backup** and **Import backup** in Settings to move your data between the webpage and a local copy. Browser handling of storage for `file://` pages varies, so keep a backup when moving the HTML file or changing browsers. An offline download or backup can contain your personal portfolio data.

## Run from source

Use Node.js 20 or later. There are no dependencies to install.

```sh
npm run build
npm start
```

Open `http://127.0.0.1:4173`. Set `PORT` to use a different port. `npm run dev` builds and serves in one command. The build also produces `dist/client/northline-offline.html` for direct use without installing Node.js. Hosting uses the same frontend and an allowlisted proxy for providers whose feeds need a same-origin request.

## Portfolio data

- In **Holdings**, use **Remove sample** on an individual position or **Clear demo holdings** to remove the remaining example positions and example cash. Both actions preserve your own transactions and watchlist. **Import CSV** offers templates for transactions and holdings snapshots. Use **Opening holding** for an existing position that should not deduct cash again.
- Open **Tools** or select a branch on the market network to jump to a calculator. Black–Scholes estimates European call and put premiums per share. Compound interest projects a balance with optional monthly deposits, four compounding frequencies, and an annual breakdown. Both calculators work offline.
- Buys and sells adjust the cash ledger. Include deposits, withdrawals, dividends, and fees for meaningful performance. The dashboard uses average cost for open positions. Trade execution prices belong to Accounting and determine cost basis and sale proceeds.
- **Accounting** shows the full transaction ledger with filters, unit prices, fees, cash changes, and realized gains in each entry’s currency. Use **Export CSV** to download all recorded transactions.
- In **Holdings**, select **Close trade** to record a sale. Enter the sale date, quantity, unit price, and optional fees. The review shows the recorded average purchase price, fee-inclusive basis, net proceeds, and realized result. Confirming the sale updates your units and cash. **Review purchase entries** opens the asset’s original buys and opening balances in Accounting.
- For an individual bond, use total face value as quantity and clean price per unit of face value. For example, a 98.5% quote is `0.985`. Set a manual price for instruments without a supported feed.
- Current value uses the latest valid market or manual mark and available FX, with the source and as-of time beside each price. Missing data makes the total unavailable and identifies the incomplete valuation. To add FX offline, select **Settings → Set exchange rate**.

## Performance

- **Net deposits** counts recorded cash deposits less withdrawals across the ledger, converted with available dated FX. Opening transfers of securities are separate from cash deposits and are valued at their dated mark when available. **Investment gain** is the change in value less external flows over the selected period. The **Current portfolio value** can use newer marks than the historical chart.
- Historical values run through the last completed UTC day. US equities use raw market closes with the share counts recorded for those dates. The app carries the most recent session close across known US non-trading dates. Coinbase uses completed UTC daily candles. Explicitly dated manual marks can supply an observation. For FX, the app accepts dated rates and the preceding Friday observation over weekends. Gaps indicate incomplete prices, FX, or a detected split that needs reconciled share counts.
- The time-weighted return links the daily growth factors geometrically. When the ledger has dates only, deposits and withdrawals occur at the close. Each funded day with a previous positive value uses `(closing value − external flow) / prior close`. A first funding day with a known positive flow uses that funding as its opening value. Buys, sells, dividends, and fees remain internal events that affect value through the ledger. A gap breaks the return for the selected period. An existing portfolio's first selected close is the period baseline.
- **Refresh history** downloads available dated closes and FX for the chosen range. For a complete USD period with matching start and end closes, Performance can compare with SPY’s dividend- and split-adjusted close return from Alpaca. This is an ETF total-return proxy. [Alpaca historical bars](https://docs.alpaca.markets/us/reference/stockbarsingle-1)

## Find assets

- **US listings** searches the Nasdaq Trader Nasdaq-listed and other-exchange-listed files by ticker or company name. It includes share classes, ETFs, and other listed securities. Lookup reflects the source files and is separate from quote availability. OTC-traded symbols can be entered manually. [Nasdaq Trader directory definitions](https://www.nasdaqtrader.com/Trader.aspx?id=SymbolDirDefs)
- **Crypto** searches Coinbase USD spot markets. **Memecoins** searches indexed on-chain pools on DEX Screener and keeps tokens distinct by network and contract address. To target a network, search `chain:contract`, for example `ethereum:0x…`. Pool prices are snapshots. [Coinbase products](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-all-known-trading-pairs) · [DEX Screener API](https://docs.dexscreener.com/api/reference)
- Select **Watch** to track a result or **Add transaction** to prefill its asset details in the ledger form. The transaction form uses the price and quantity you enter.
- Crypto watchlist entries fetch a price as soon as you add them. Missing prices are also filled when you reopen the dashboard or reconnect. For an unavailable quote, use **Retry price** or **Set price**.
- Run `npm run update-directory` to refresh the bundled stock snapshot when maintaining the source. The website refreshes its local directory through the public Nasdaq Trader files.

## US market data and news

- Optional Alpaca Basic paper credentials enable US stocks and ETFs. Enter the key ID and secret in **Settings** and select **Save Alpaca keys** to request quotes for supported holdings and watchlist stocks. Settings and Markets show the result. **Refresh prices** in Markets repeats the request, including outside regular trading hours. The keys stay in the current browser tab, including reloads, and **Clear keys** removes them. When browser tab storage is unavailable, the keys stay in page memory until reload. Portfolio storage, backups, and offline downloads exclude the keys. An IEX trade within two minutes is labeled **Live IEX**. When a newer delayed consolidated observation is available, the app uses historical SIP with a 20-minute cutoff that stays past Alpaca’s 15-minute minimum. Quotes can also show **Last close** or **Last saved**, according to the observation and its age. [Alpaca market data](https://docs.alpaca.markets/us/docs/about-market-data-api) · [Alpaca historical SIP FAQ](https://docs.alpaca.markets/us/docs/market-data-faq)
- Coinbase spot marks use the exchange’s time of the last trade. On-chain snapshots and legacy sources without a trade timestamp show the time the price was observed. [Coinbase Exchange ticker](https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-ticker)
- Optional EODHD daily closing prices for eligible non-US holdings use the free keyed endpoint and a local daily allowance. The key stays in memory for the session. Manual prices are available in the standalone HTML.
- The watchlist shows the scheduled NYSE regular session in Eastern time and accounts for published holidays and early closes through 2028. [NYSE trading calendar](https://www.nyse.com/trade/hours-calendars)
- The Headlines tab uses Federal Reserve and SEC press feeds by default. The SEC filings tab finds recent reports such as 8-Ks, 10-Qs and 10-Ks for tracked companies without an account or key. The website or local server fetches new filings. Downloaded copies include saved filings. Custom HTTPS feeds work when the publisher permits cross-origin browser requests. [SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
- Add public handles or a public X List in Settings. Open individual X embeds when connected. The dashboard stores source links and cached publisher headlines locally. X supplies its own timeline widget.
- Canadian, European and other legacy holdings still use their saved data. Norges Bank and Frankfurter supply supported FX. Coinbase, Kraken, DEX Screener, E24, and GlobeNewswire can still supply applicable legacy data when selected.
