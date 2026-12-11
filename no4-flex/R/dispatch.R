# Ett depot, ett avgangskrav, åtte kvarter. Energi måles ved inntaket.
# Alle priser i EUR/MWh. Positiv handel er kjøp, negativ handel er salg.
quarter_h <- 0.25
slots <- c("22:00", "22:15", "22:30", "22:45", "23:00", "23:15", "23:30", "23:45")

check_number <- function(x, sizes = 1L, lower = -Inf, upper = Inf) {
  if (!is.numeric(x) || !is.null(dim(x)) || !length(x) %in% sizes ||
      any(!is.finite(x)) || any(x < lower | x > upper)) {
    stop("Ugyldig verdi for ", deparse(substitute(x)), call. = FALSE)
  }
}

depot <- function(delay_min = 30, need_mwh = 8, max_mw = 6, booked_mw = 4,
                  buy = c(35, 35, 85, 85, 40, 40, 60, 60), sell = buy - 5) {
  check_number(delay_min, lower = 0, upper = 120)
  if (delay_min %% 15 != 0) stop("Ankomst må være på et kvartersskille.")
  check_number(need_mwh, lower = 0)
  check_number(max_mw, lower = 0)
  check_number(booked_mw, c(1L, 8L), lower = 0)
  check_number(buy, 8L)
  check_number(sell, 8L)
  if (any(sell > buy)) stop("Salgspris kan ikke overstige kjøpspris i samme kvarter.")

  q <- data.frame(time = slots, available_mw = max_mw * (0:7 >= delay_min / 15),
                  booked_mwh = booked_mw * quarter_h, buy = buy, sell = sell)
  list(need_mwh = need_mwh, quarters = q)
}

dispatch <- function(case, strategy = "cheapest", reserve_mw = 4) {
  stopifnot(length(strategy) == 1, strategy %in% c("cheapest", "early", "robust"))
  check_number(reserve_mw, lower = 0)
  q <- case$quarters
  q$limit_mw <- q$available_mw
  if (strategy == "robust") q$limit_mw[7:8] <- pmin(q$limit_mw[7:8], reserve_mw)
  capacity <- q$limit_mw * quarter_h
  gap <- max(0, case$need_mwh - sum(capacity))
  # Et umulig oppdrag må avklares. Ingen ordrer foreslås i dette tilfellet.
  if (gap > 1e-9) {
    return(list(strategy = strategy, feasible = FALSE, gap_mwh = gap,
                planned_cost_eur = NA_real_, quarters = NULL))
  }

  # Start med en tenkt posisjon der alt innkjøpt volum selges. Å bruke en
  # allerede kjøpt MWh koster da tapt salgsinntekt. Neste MWh koster kjøpspris.
  # Fordi sell <= buy, og bare energikravet kobler kvarterene, gir sortering
  # av disse to lineære segmentene per kvarter et globalt minimum.
  first <- pmin(capacity, q$booked_mwh)
  block <- data.frame(i = rep(1:8, 2), extra = rep(0:1, each = 8),
                      size = c(first, capacity - first), price = c(q$sell, q$buy))
  priority <- if (strategy == "early") {
    order(block$i, block$extra)
  } else {
    order(block$price, block$extra, block$i)
  }
  q$plan_mwh <- 0
  remaining <- case$need_mwh
  for (j in priority) {
    i <- block$i[j]
    use <- min(remaining, block$size[j])
    q$plan_mwh[i] <- q$plan_mwh[i] + use
    remaining <- remaining - use
  }
  q$order_mwh <- q$plan_mwh - q$booked_mwh
  q$order_eur <- q$order_mwh * ifelse(q$order_mwh > 0, q$buy, q$sell)
  list(strategy = strategy, feasible = TRUE, gap_mwh = 0,
       planned_cost_eur = sum(q$order_eur), quarters = q)
}

# Kl. 18.00 låses ordrene. Kl. 23.30 blir sluttkapasiteten kjent.
# Driftsansvarlig kan hente inn manglende lading i siste kvarter, men
# handelen er avsluttet. Derfor nettoføres ikke avvik på tvers av kvarter.
# Samme ubalansepris for begge retninger, ingen gebyrer. Positivt avvik
# betyr at vi tok ut mer enn sikret volum. Døgnkjøpet er felles og utelatt.
settle <- function(plan, actual_mw = 4, fill = 1, imbalance_price = 75) {
  if (!isTRUE(plan$feasible)) stop("Planen er ikke gjennomførbar.")
  check_number(actual_mw, lower = 0)
  check_number(fill, c(1L, 8L), 0, 1)
  check_number(imbalance_price, c(1L, 8L))
  q <- plan$quarters
  q$actual_mwh <- q$plan_mwh
  last_limit <- pmin(q$available_mw[7:8], actual_mw) * quarter_h
  q$actual_mwh[7] <- min(q$plan_mwh[7], last_limit[1])
  backlog <- q$plan_mwh[7] - q$actual_mwh[7]
  q$actual_mwh[8] <- min(q$plan_mwh[8] + backlog, last_limit[2])
  q$filled_mwh <- q$order_mwh * fill
  q$unfilled_mwh <- q$order_mwh - q$filled_mwh
  q$trade_eur <- q$order_eur * fill
  q$imbalance_mwh <- q$actual_mwh - (q$booked_mwh + q$filled_mwh)
  q$imbalance_eur <- q$imbalance_mwh * imbalance_price
  list(unmet_mwh = sum(q$plan_mwh - q$actual_mwh),
       absolute_imbalance_mwh = sum(abs(q$imbalance_mwh)),
       net_cost_eur = sum(q$trade_eur + q$imbalance_eur), quarters = q)
}
