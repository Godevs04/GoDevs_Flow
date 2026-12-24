# Barcode lookup: GS1 India DataKart and the alternatives

Compared on 23 December 2026 from public pages. Nothing was signed up for, paid for or activated. Prices and terms change, so check them again before deciding. This is not legal advice.

## Recommendation

1. **Keep typing items in by hand for now.** No provider is switched on. A code nobody knows opens an empty item form, as it does today.
2. **Ask GS1 India first.** DataKart is the only source found that holds Indian MRP, HSN and GST rates, entered by the brand owners. Its contract, price and API documents are not public, so the next step is a written enquiry, not a purchase.
3. **Keep Go-UPC as the fallback, and only with a signed change to its terms.** As published, they do not fit a product used by many separate shops.
4. **Test before paying anyone.** Scan 200 to 300 real products from pilot shops in all three trades and count how many each provider knows.

The main obstacle is permission, not programming. **No provider's published terms clearly allow what GoDevsFlow needs: showing results to many separate businesses, each keeping them for good in its own item list.**

## Comparison

| Provider | How to get the API | Indian products | MRP, HSN, GST | Published price | May shops keep the data? | Work to connect (estimate) |
|---|---|---|---|---|---|---|
| **GS1 India DataKart** | By registering as a solution provider | Best evidence: the national database, "over 50 million SKUs" by its own count | Brand owners enter all three. Whether the API returns them is not published | Not published for billing software | Current agreement not public. Older documents restrict sharing | Medium to high, mostly contract |
| **Verified by GS1** | Through the GS1 office of the country | Worldwide, no figure for India | None | Not published. Web page: 30 searches a day | Terms could not be opened | Medium |
| **Go-UPC** | Sign up online | Not published | None | 74.95, 245 or 795 a month for 5,000, 45,000 or 450,000 lookups (currency not stated) | **No**: resale barred, data deleted when the contract ends | Low |
| **Barcode Lookup** | Sign up online | Not published. Store filter covers US, Canada, UK and EU | None (foreign shop prices only) | US$99, 249, 499 or 949 a month for 5,000 to 500,000 | **No**: cannot be passed on, data deleted when the contract ends | Low |
| **UPCitemdb** | Sign up online | Not published | None (US list prices) | Free for 100 a day, then US$99 or 699 a month | "Solely for Customer's operations" | Low |
| **EAN-Search.org** | Sign up online | Not published | None | €19 to 149 a month for 5,000 to 300,000 | Terms do not say | Low |
| **Open Food Facts** | Open to all | 27,025 products, food only | None | Free. 15 product reads a minute for each address | Yes, with credit given and the same licence passed on | Low to medium |

No Indian company was found that sells barcode to MRP or HSN data through an API at a published price.

**How far to trust this.** Coverage of Indian products is the weakest part. A check of a handful of well-known grocery codes was too small and too biased to rank anyone. It included four scripted searches on Go-UPC's public page. Go-UPC's terms restrict automated use, so any further test should use a trial key.

## What to know about each

### GS1 India DataKart
- The [solution provider page](https://gs1india.org/become-a-solution-provider) offers billing software companies direct access to product data. "POS Solution Provider" is a choice on the [registration form](https://forms.gs1india.org/solution-provider-registration).
- [Documents asked for](https://gs1india.org/datakart/datakart-for-solution-providers) include PAN, GST registration and two years of audited balance sheets. **TeamGoDevs should check that it can provide these.**
- The [October 2025 fee list](https://admin.gs1india.org/uploads/Revised_AIDC_New_Fees_from_Oct_2025_FOR_WEBISTE_795f7c69b6.pdf) has no column for billing software.
- The [general DataKart terms](https://gs1datakart.org/upload/documents/DataKart_Terms_of_Use.pdf) (file dated 2021) treat product data as confidential and require it to be erased at the end. They are written mainly for brand owners.
- An older solution provider agreement appears in search results with a ban on reselling or sharing the data. The page is gone, so whether it still applies is **not verified**. Ask.

### Go-UPC
[Prices](https://go-upc.com/plans/api), [documentation](https://go-upc.com/docs), [terms](https://go-upc.com/terms-and-conditions/). Name, brand, category, description and picture. Section 5 bars making the data available to others. Section 4 asks for all of it to be deleted at the end.

### Barcode Lookup
[Prices](https://www.barcodelookup.com/api), [documentation](https://www.barcodelookup.com/api-documentation), [terms](https://www.barcodelookup.com/terms-and-conditions). The most fields, including size and weight. No rights are given to other companies' pictures and descriptions.

### UPCitemdb and EAN-Search.org
UPCitemdb: [plans](https://devs.upcitemdb.com/), [terms](https://www.upcitemdb.com/terms). EAN-Search.org: [prices](https://www.ean-search.org/ean-database-api.html), [terms](https://www.ean-search.org/tos.html). EAN-Search.org returns only a name, category and country.

### Open Food Facts
[India page](https://in.openfoodfacts.org/), [rules for the API](https://openfoodfacts.github.io/openfoodfacts-server/api/), [terms](https://world.openfoodfacts.org/terms-of-use). Entered by volunteers. Its licence may require a database that mixes in its data to be shared under the same licence. Its data would have to be kept apart, and a lawyer asked first. All shops would share one limit of 15 reads a minute.

## How it would connect

The place for it exists: `BarcodeProvider` in `apps/api/src/modules/catalog/barcode-provider.ts`. No provider is registered, and the app says plainly that a code is unknown. When one is approved:

- the server makes the call, so the key never reaches a phone or browser
- the shop's own items are always searched first
- results fill in the form only, and the person checks MRP, HSN and GST before saving
- the source of each filled-in value is recorded, so that it can be removed if a contract requires it
- each organisation has a monthly limit, so one shop cannot use up the paid lookups.

The last two are **not built**. They depend on the contract.

Expect little for boutiques: many garments carry codes the shop made itself, which no provider knows.

## Questions for GS1 India

1. Which registration fits billing software used by many separate shops?
2. Please send the current agreement with all its annexes, and the API documentation.
3. May each shop keep the details it confirms in its own item list for good?
4. May we show the data to many unrelated shops? Does any ban on sharing or reselling apply?
5. Must each shop subscribe to DataKart or hold its own GS1 membership?
6. What must we, or the shops, delete if the contract ends?
7. Does the API return MRP, HSN, GST rate, pack size and pictures? How often is each filled in?
8. How many active codes are there in grocery, clothing and electronics? Are foreign codes included?
9. What are the registration, yearly, per-lookup and per-shop fees, with GST?
10. What are the speed limits, promised uptime, sign-in method and test options?
11. May shops use the pictures on bills and online stores?
12. Who is responsible if an MRP or tax rate is wrong?

## Questions for Go-UPC or Barcode Lookup

1. Will you sign an amendment allowing our software to show results to many separate businesses?
2. May those businesses keep confirmed data after we stop paying?
3. May one lookup be stored and reused for other shops?
4. How many products with Indian codes (starting 890) do you hold, by category?
5. May we test our own 300 codes free of charge?
6. Are failed lookups charged?

## Needed from the owner

The owner agreed on 24 December to an enquiry. The [letter](../execution/GS1_DATAKART_ENQUIRY.md) is ready; the owner signs and sends it. Nobody has been contacted.
