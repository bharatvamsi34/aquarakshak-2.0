# Water rules

AquaRakshak gives a verdict on a water reading only where a published source gives a value for it. This file lists
the water quality parameters on MPEDA's Better Management Practices page, their values, and whether the app uses them.

**Source for every value below:** MPEDA, Better Management Practices (for *L. vannamei* and *P. monodon*),
<https://mpeda.gov.in/?page_id=728>, table "Water quality parameters", headed "For optimum growth of shrimp maintain
water quality parameters in the below given range". The daily pH change is in the page's water management text, not
the table. Values checked against the page on 12 December 2026.

## How a rule is added

- The app adds a rule **only with a published source and an expert's review**. Until then a parameter says
  "reference not yet configured", and no threshold is invented.
- The app **never gives treatments or doses**: no lime, molasses, minerals, medicines or amounts, for any parameter.
  Outside a range, it tells the farmer to confirm with their technician.
- Code decides every verdict and speaks every number. The AI never writes a number, a medicine, a dose or a disease
  name.

## Live in the app

| Parameter | MPEDA value | Source | Status | What the app does |
|---|---|---|---|---|
| Dissolved oxygen | 4 to 6 ppm (= mg/L); aerators below 4 ppm at night and early morning | [MPEDA BMP](https://mpeda.gov.in/?page_id=728) | **Live** | Below 4 mg/L is **urgent**: check aeration, measure again, call a technician. |
| pH | 7.5 to 8.3 | [MPEDA BMP](https://mpeda.gov.in/?page_id=728) | **Live** | Outside the range is **watch**, never urgent: "pH is outside the range MPEDA recommends, 7.5 to 8.3. Confirm with your technician." Within: "pH is within MPEDA's range, 7.5 to 8.3." |

## Planned, not in the app

These are on the same MPEDA page. The app does not use them yet: a reading of these says "reference not yet
configured".

| Parameter | MPEDA value | Source | Status |
|---|---|---|---|
| Daily pH change | below 0.5 ("limit diurnal pH fluctuation to less than 0.5") | [MPEDA BMP](https://mpeda.gov.in/?page_id=728) | Planned, not in the app |
| Temperature | 28 to 32 °C | [MPEDA BMP](https://mpeda.gov.in/?page_id=728) | Planned, not in the app |
| Salinity | 10 to 25 ppt | [MPEDA BMP](https://mpeda.gov.in/?page_id=728) | Planned, not in the app |
| Total alkalinity | 100 to 200 ppm | [MPEDA BMP](https://mpeda.gov.in/?page_id=728) | Planned, not in the app |
| Total ammonia | 0.5 ppm | [MPEDA BMP](https://mpeda.gov.in/?page_id=728) | Planned, not in the app |
| Transparency | 30 to 40 cm (Secchi disc) | [MPEDA BMP](https://mpeda.gov.in/?page_id=728) | Planned, not in the app |
| Water colour | green or brown | [MPEDA BMP](https://mpeda.gov.in/?page_id=728) | Planned, not in the app |
