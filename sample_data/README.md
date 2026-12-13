# Sample data

This is a small cut of the legacy exports, made by script and never edited by hand. It lets anyone try the system, and lets the tests run, without the real data.

| | |
| --- | --- |
| **Products** | 200001 RICE COOKER 1.8L, 200004 AIR FRYER 4L, 200006 STANDING FAN 16IN, with their components, suppliers, price lists and old BOMs |
| **Layout** | Same as the real data: `exports/` holds the SAP report and SE16 files, `company_files/` holds `Old Product Bom/` and `price_lists/` |
| **Quirks** | Every quirk of the real files is kept: page headers, decimal commas, zero-padded codes, yellow cells, merged cells and remarks |
| **Unseen products** | 200010, 200011 and 200012 are left out on purpose. The evaluation (`submission/evaluation.md`) asks questions about them, so the AI is tested on data it never saw during development |
| **Made by** | `make_sample.py` in Scenario 1 (https://github.com/munifhaikal/price-change-explainer/blob/main/sample_data/make_sample.py) |
| **Re-cost check** | Re-costing reproduces SAP CS03 exactly for all three products. The automated test `tests/unit/recost.test.ts` checks this |

To use it:

- **Desktop program:** tick "Use the sample data" in the setup pop-up.
- **Server:** set `SAMPLE_MODE=true` and leave `EXPORTS_DIR` and `COMPANY_DIR` empty.

Sample mode also creates the demonstration accounts listed in the README.
