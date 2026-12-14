# GS11817, second monitoring period: recomputation from the public record

This is a demonstration, not a validation. CMHQ built the digital methodology that produced
the published result, so this run cannot count as an independent check of that system. It
shows what the procedure's production-replay step looks like on a real record.

## What was recomputed

The second monitoring period (1 December 2023 to 27 August 2024) under MECD v1.1, Method 2
(Case 2). The input is the device list on Hedera mainnet (record 1774179241.748917704):
3,254 devices, each with its energy for the period. The 3,254 values sum to 675,044.94 kWh,
or 675.04494 MWh, and 710 of them are zero.

Three calculations were compared:

1. A hand calculation from the MECD v1.1 equations (Eqs. 2, 4, 5, 8 and 10).
2. Gold Standard's MECD v1.1 Method 2 emission-reduction tool, as filled in for GS11817 and
   published on the assurance platform, recalculated in LibreOffice with the device total.
   The script `recompute_in_gs_tool.py` documents every change made to the workbook.
3. The calculation block of the digital methodology that produced the published values
   (Hedera policy message 1774178235.879591074), rerun on the same record. This is the
   system under test.

## Hand calculation

Parameters as carried in the monitoring-report credential on Hedera
(record 1774179365.862960000).

Baseline emission factor, MECD v1.1 Eq. 2:

- numerator = 3.048 × (112 × 0.8347 + 9.46) × 0.0156 + 0.1156 × (56.1 + 0) × 0.048 + 0.1752 × (63.1 + 0) × 0.0473 = 5.72917264
- denominator = 3.048 × 0.0156 + 0.1156 × 0.048 + 0.1752 × 0.0473 = 0.06138456
- EF_b,input = 5.72917264 ÷ 0.06138456 = 93.3324706 tCO2e/TJ

Specific consumption ratio, MECD v1.1 Eq. 5:

- SC_b = 0.80 × 2.83 + 0.11 × 0.69 + 0.09 × 0.69 = 2.402 MJ per test per person, or 0.002402 TJ
- SC_b ÷ SC_p = 0.002402 ÷ 0.000276 = 8.70289855

Emissions, MECD v1.1 Eqs. 4, 8 and 10:

- BE = 675.04494 × 8.70289855 × 0.0036 × 93.3324706 = 1,973.930557 tCO2e
- PE = 675.04494 × 0.412 × (1 + 0.1006) = 306.097238 tCO2e
- LE = 0 (Option 2 with no material leakage, as validated)
- ER = 1,973.930557 − 306.097238 − 0 = 1,667.833319 tCO2e, or 1,667 credits rounded down

## Results

| Quantity | Hand calculation | Gold Standard tool | Digital methodology (under test) | Published |
| --- | --- | --- | --- | --- |
| EF_b,input (tCO2e/TJ) | 93.3324706 | 93.3324706 | 93.33247 | 93.33247 |
| BE (tCO2e) | 1,973.930557 | 1,973.930557 | 1,973.93056 | 1,973.93056 |
| PE (tCO2e) | 306.097238 | 306.097238 | 306.09724 | 306.09724 |
| ER (tCO2e) | 1,667.833319 | 1,667.833319 | 1,667.83 before rounding | 1,667 |
| Credits | 1,667 | 1,667 | 1,667 | 1,667 |

The three calculations agree to the precision the digital record carries (five decimal
places), and all give 1,667.

## Two observations on parameter precision

The monitoring report's parameter tables give baseline fuel amounts to five decimal places
(3.04801, 0.11562 and 0.17523) and grid losses of 10.0613%. The digital record carries the
fuel amounts to four places and grid losses of 10.06%, the value in the report's comparison
table (Section D.3). Recalculated in the Gold Standard tool with the report's parameter-table
values, the result is BE 1,973.903979, PE 306.100853 and ER 1,667.803126 tCO2e. The credits
are the same, but a verifier comparing parameter tables with the digital record would see two
values for each of these parameters. Checklist row 20 and the freeze step of the procedure
ask for one parameter set, versioned, so that the question does not arise.

The split between vintages (189 and 1,478 tCO2e in the monitoring report, Table 2) cannot be
recomputed from the record, because the digital record holds one total per device for the
whole period. Checklist row 16 covers this.

## How to rerun

1. Device total: sum `eg_p_d_y` over the 3,254 entries of the device-list credential.
2. Gold Standard tool: download the tool from the GS11817 page of the assurance platform, then
   `python3 recompute_in_gs_tool.py "<tool.xlsx>" <outdir>` (needs LibreOffice).
3. Digital methodology: the calculation block is in the published policy. Run it on the
   monitoring-report credential with the device total in place of the stored energy.

## Hashes of the records used (sha256)

- Device list credential, 1774179241.748917704: 853df72fb14f3a68f6c95de6871d1134d5c5c3acc58e269fd99d87083425b8b2
- Monitoring-report credential, 1774179365.862960000: 225a7b8c3a66186f6bd4812bf36296055bd5213b663b8daa258e977f1f19b0ef
- Calculation block, as extracted from the policy: b904cae6be29fabb516611ce523365d3e20fd4243ee6539177b3c08217f85ebc

The hashes are of the files as retrieved through the Guardian indexer on 6 October 2026.
