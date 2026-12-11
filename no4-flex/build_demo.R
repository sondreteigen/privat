# Lag en frittstående HTML-fil uten ekstra R-pakker, nett eller server.
# Kjør fra prosjektroten. R regner ut alle utfall før nettleseren åpnes.
source("run.R", encoding = "UTF-8")
read_utf <- function(file) readLines(file, encoding = "UTF-8", warn = FALSE)
sheet <- function(file) {
  # Filene er egne numeriske utdata, klokkeslett og faste kategorier.
  rows <- read_utf(file.path("output", file))
  stopifnot(!any(grepl("[<>]", rows)))
  paste(rows, collapse = "\n")
}
html <- read_utf("demo/template.html")
for (name in c("stress", "paths", "summary")) {
  token <- paste0("{{", name, "}}")
  stopifnot(sum(html == token) == 1)
  html[html == token] <- sheet(paste0(name, ".csv"))
}
writeLines(enc2utf8(html), "index.html", useBytes = TRUE)
cat("index.html er klar. Filen fungerer lokalt i nettleseren.\n")
