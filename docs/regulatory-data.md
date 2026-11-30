# Regulatory data

## Sources

| Dataset                                                | Regulation                    | File                         | Records                           |
| ------------------------------------------------------ | ----------------------------- | ---------------------------- | --------------------------------- |
| Discarded commercial chemical products (P and U lists) | 40 CFR 261.33(e)–(f)          | `rcra-listed.json`           | 370 codes, with synonyms merged   |
| Toxicity characteristic                                | 40 CFR 261.24 Table 1         | `rcra-tc.json`               | 40 (D004–D043)                    |
| Hazardous Materials Table                              | 49 CFR 172.101                | `dot-hmt.json`               | 3,687 rows, one per packing group |
| Hazardous substances / RQs                             | 49 CFR 172.101 App. A Table 1 | `dot-rq.json`                | 1,321                             |
| Marine pollutants                                      | 49 CFR 172.101 App. B         | `dot-marine-pollutants.json` | 554                               |
| Highway segregation table                              | 49 CFR 177.848(d)             | `dot-segregation.json`       | 18 × 18                           |

All of these come from the [eCFR API](https://www.ecfr.gov/developers/documentation/api/v1), and
each file records its citation and eCFR date. Chemical identity, GHS classification and physical
properties come from [PubChem](https://pubchem.ncbi.nlm.nih.gov/) at request time and are cached
for 30 days.

Rules implemented in code, with citations in the source:

- 40 CFR 261.21–261.23: characteristic screening (D001–D003).
- 49 CFR 173.120–173.121: flammable/combustible liquid and Class 3 packing group.
- 49 CFR 172.102(c)(1): special provisions 1–4 and 6 (PIH zones).
- 49 CFR 173.12(b): lab pack exception.
- 40 CFR 264.316(d) / 265.316(d): incompatible wastes.
- 49 CFR 177.848(c), (e): special segregation rules.

## Parsing notes

- **Proper shipping names.** Italic text in column (2) is not part of the proper shipping name
  (172.101(c)(1)). The importer keeps only Roman type for `properShippingName`, and the full text
  in `description`.
- **Packing group rows.** Rows with an empty description continue the previous entry for another
  packing group and inherit its blank columns.
- **Data quality.** Published values are kept as published. For example, P128's CAS number
  `315-8-4` fails its check digit; it is recorded with `casValid: false` and is not used for CAS
  matching.

## Updating

```bash
npm run data:import           # downloads current eCFR text, regenerates src/data/*.json
npm test --workspace @alp/domain
git diff packages/domain/src/data
```

The `Regulatory data refresh` workflow does this on the 1st of each month and opens a PR. Before
merging, check changed entries against the Federal Register notice that made the change.

## Not covered

- F- and K-listed wastes. These depend on the generating process, and the generator must
  determine them.
- State-specific hazardous waste rules, which may be broader than federal rules.
- Rail, vessel and air segregation and stowage. Column (10) is imported, but only highway
  segregation is evaluated.
- The Class 1 compatibility table (177.848(f)). Pairs involving Class 1 are flagged for manual
  review.
- Hazardous substance RQ mixture calculations and radionuclides (App. A Table 2).
