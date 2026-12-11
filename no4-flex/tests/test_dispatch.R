# Kjør fra prosjektroten med Rscript --vanilla tests/test_dispatch.R
source("R/dispatch.R")

fails <- function(expr) inherits(try(expr, silent = TRUE), "try-error")
same <- function(x, y) isTRUE(all.equal(x, y, tolerance = 1e-9))

# Enhetskontroll og håndregnet eksempel ved bestilling kl. 18.00.
case <- depot()
a <- dispatch(case, "cheapest")
b <- dispatch(case, "robust")
early <- dispatch(case, "early")
stopifnot(
  all(case$quarters$booked_mwh == 1),
  same(a$quarters$plan_mwh, c(0, 0, 1, 1, 1.5, 1.5, 1.5, 1.5)),
  same(b$quarters$plan_mwh, c(0, 0, 1.5, 1.5, 1.5, 1.5, 1, 1)),
  a$planned_cost_eur == -2 * 30 + 40 + 60,
  b$planned_cost_eur == -2 * 30 + 85 + 40,
  early$planned_cost_eur == 67.5
)

# Effektkuttet oppdages kl. 23.30. Tidlig lading innhenter 0,5 MWh kl. 23.45.
# Ulike avregningspriser viser hvorfor null nettoavvik kan koste penger.
e <- settle(early, imbalance_price = c(rep(75, 6), 20, 90))
stopifnot(
  settle(a)$unmet_mwh == 1,
  settle(b)$unmet_mwh == 0,
  settle(a)$net_cost_eur == 40 - 75,
  settle(b)$absolute_imbalance_mwh == 0,
  e$unmet_mwh == 0,
  same(e$quarters$imbalance_mwh[7:8], c(-0.5, 0.5)),
  e$absolute_imbalance_mwh == 1,
  e$net_cost_eur == 67.5 + (90 - 20) * 0.5,
  settle(b, actual_mw = 2)$unmet_mwh == 1
)

# Ved delvis utførelse er det bare bekreftet volum som teller i posisjonen.
partial <- settle(a, actual_mw = 6, fill = 0.75)
one_side <- settle(a, actual_mw = 6, fill = c(1, 1, rep(0, 6)), imbalance_price = -10)
stopifnot(
  partial$unmet_mwh == 0,
  partial$absolute_imbalance_mwh == 1,
  partial$net_cost_eur == 30,
  sum(one_side$quarters$imbalance_mwh) == 2,
  one_side$net_cost_eur == -60 - 20
)

# Feil, umulige planer og grenseverdier.
late <- dispatch(depot(delay_min = 45))
stopifnot(
  !late$feasible, is.null(late$quarters), late$gap_mwh == 0.5,
  !dispatch(depot(), "robust", reserve_mw = 3)$feasible,
  fails(settle(late)), fails(depot(delay_min = 1)), fails(depot(need_mwh = -1)),
  fails(depot(buy = rep(10, 8), sell = rep(11, 8))), fails(depot(buy = 1:7)),
  fails(settle(a, actual_mw = -2)), fails(settle(b, fill = 1.01)),
  fails(settle(a, imbalance_price = NA_real_)), fails(dispatch(case, "oops")),
  dispatch(depot(120, 0))$feasible
)

# Like priser prioriterer opprinnelig volum, så tidligste kvarter.
flat <- dispatch(depot(0, 2.5, buy = rep(5, 8), sell = rep(5, 8)))
stopifnot(same(flat$quarters$plan_mwh, c(1, 1, 0.5, rep(0, 5))))

# Uavhengig kontroll. Prøv alle 4^6 ladefordelinger i 0,5 MWh-trinn
# etter kl. 22.30. Disse testtilfellene har knekkpunkter på samme rutenett.
choices <- as.matrix(expand.grid(rep(list(seq(0, 1.5, 0.5)), 6)))
choices <- cbind(0, 0, choices)
for (prices in list(c(35, 85, 40, 60), c(-20, -30, 0, -5), c(20, 20, 25, 5))) {
  for (target in c(0, 1, 3.5, 6, 8)) {
    for (method in c("cheapest", "robust")) {
      p <- dispatch(depot(30, target, buy = rep(prices, each = 2)), method)
      q <- p$quarters
      ok <- rowSums(choices) == target
      if (method == "robust") ok <- ok & choices[, 7] <= 1 & choices[, 8] <= 1
      costs <- apply(choices[ok, , drop = FALSE], 1, function(x) {
        delta <- x - 1
        sum(pmax(delta, 0) * q$buy + pmin(delta, 0) * q$sell)
      })
      stopifnot(same(p$planned_cost_eur, min(costs)),
                same(sum(q$plan_mwh), target), all(q$plan_mwh <= q$limit_mw / 4))
    }
  }
}
cat("OK: grunneksempel, etteroppgjør, grenseverdier og 30 uavhengige optimeringskontroller.\n")
