# Made-up files for the GSTR-2B tests

**Synthetic. None of these came from the GST portal.** Names, GSTINs, numbers and amounts are made up. That the tests pass does not show that a real file can be read.

| File | What it is for |
|---|---|
| `SYNTHETIC-new-form.json` | The newer form: taxes on the bill, rejected documents, credit to give back (rule 37A) |
| `SYNTHETIC-old-form.json` | The older form: taxes per rate |
| `SYNTHETIC-other-layout.json` | Given by the owner. Laid out like GSTR-1 or GSTR-2A, so it says nothing about the credit. It must be refused |

The first two are wrapped in `{ "_fixture_notice": …, "file": … }`, so the program itself refuses them. The tests read `file`.

Never put a real GSTR-2B file here: this repository is public. See [the procedure for a real file](../../../../../docs/compliance/GSTR_2B_REAL_FILE_TEST.md).
