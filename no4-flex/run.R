# Kjør fra prosjektroten med Rscript --vanilla run.R
source("R/dispatch.R")

# Rutenettet er en stresstest, ikke en sannsynlighetsfordeling eller historikk.
# Vi kjenner ankomst og budpriser ved beslutningstidspunktet. Først i
# etteroppgjøret får vi vite faktisk sluttkapasitet og utførelsesgrad.
grid <- expand.grid(delay_min = c(0, 15, 30, 45), price_2230 = c(35, 45, 85, 125),
                    actual_mw = c(2, 4, 6), fill = c(0.75, 1),
                    strategy = c("cheapest", "early", "robust"),
                    stringsAsFactors = FALSE, KEEP.OUT.ATTRS = FALSE)
stress <- data.frame(row_id = seq_len(nrow(grid)), grid, feasible = FALSE,
                     gap_mwh = NA_real_, planned_cost_eur = NA_real_,
                     unmet_mwh = NA_real_, absolute_imbalance_mwh = NA_real_,
                     net_cost_eur = NA_real_)
paths <- vector("list", nrow(grid))

for (i in seq_len(nrow(grid))) {
  s <- grid[i, ]
  case <- depot(delay_min = s$delay_min, buy = rep(c(35, s$price_2230, 40, 60), each = 2))
  plan <- dispatch(case, s$strategy, reserve_mw = 4)
  stress$feasible[i] <- plan$feasible
  stress$gap_mwh[i] <- plan$gap_mwh
  if (!plan$feasible) next
  result <- settle(plan, s$actual_mw, s$fill, imbalance_price = 75)
  stress$planned_cost_eur[i] <- plan$planned_cost_eur
  stress$unmet_mwh[i] <- result$unmet_mwh
  stress$absolute_imbalance_mwh[i] <- result$absolute_imbalance_mwh
  stress$net_cost_eur[i] <- result$net_cost_eur
  paths[[i]] <- data.frame(row_id = i, result$quarters)
}
paths <- do.call(rbind, paths)

# Sammenlign oppgjørskostnader kun når ALLE tre planene leverte hele behovet.
# En lavere kostnad pga. manglende lading er ingen besparelse.
groups <- interaction(grid$delay_min, grid$price_2230, grid$actual_mw, grid$fill)
complete <- stress$feasible & stress$unmet_mwh < 1e-9
common <- ave(complete, groups, FUN = all)
metrics <- function(name) {
  use <- grid$strategy == name
  ok <- use & stress$feasible
  paired <- use & common
  data.frame(strategy = name, scenarios = sum(use), feasible = sum(ok),
             missed_target = sum(ok & !complete), paired = sum(paired),
             paired_mean_cost_eur = mean(stress$net_cost_eur[paired]),
             paired_mean_abs_imbalance_mwh = mean(stress$absolute_imbalance_mwh[paired]))
}
scores <- do.call(rbind, lapply(unique(grid$strategy), metrics))
example <- subset(stress, delay_min == 30 & price_2230 == 85 & actual_mw == 4 & fill == 1)
example_paths <- merge(example[c("row_id", "strategy")], paths, by = "row_id", sort = FALSE)
example_paths <- example_paths[order(example_paths$row_id, example_paths$time), ]
stopifnot(identical(example_paths$time, rep(slots, nrow(example))))

dir.create("output", showWarnings = FALSE)
save_table <- function(x, filename) {
  write.csv(x, file.path("output", filename), row.names = FALSE, na = "", fileEncoding = "UTF-8")
}
save_table(example_paths, "dispatch.csv")
save_table(stress, "stress.csv")
save_table(paths, "paths.csv")
save_table(scores, "summary.csv")

cat("Grunnscenario, 30 min forsinkelse og 4 MW siste halvtime:\n")
print(example[c("strategy", "planned_cost_eur", "unmet_mwh", "absolute_imbalance_mwh")],
      row.names = FALSE)
cat("\nStresstest. Sammenlignbare kostnader gjelder kun ved full levering for alle tre.\n")
print(scores, row.names = FALSE, digits = 5)
cat("\nSe output/ for fire CSV-filer. Alle simuleringer bruker fiktive data.\n")
