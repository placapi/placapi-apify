# Changelog

## 0.1

- First version: Colombian vehicle lookups through PlacApi (RUNT, SIMIT, SOAT, technical
  inspection, FASECOLDA, liens, vehicle tax, total loss, theft reports, pico y placa, driver's
  licenses).
- One dataset row per item with `input`, `status`, `ok`, `data` and `error`.
- Two lookups at a time; retries 429 and 5xx; stops at the first 402 with the balance and the
  top-up link, and at an invalid API key.
