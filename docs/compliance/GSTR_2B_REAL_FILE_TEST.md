# Testing with one real GSTR-2B file

1 January 2027 · **Not done yet.** Until it is, nobody may say that GoDevsFlow reads the files of the GST portal.

A GSTR-2B file names a business, its suppliers and what it bought. It belongs to that business.

## Rules

1. The business is registered for GST, and its **owner agrees in writing** before anything is sent (text below).
2. The owner or their accountant downloads the file from the GST portal. No file from anybody else, and never their portal password.
3. The file never goes into the project folder, GitHub, chat, e-mail, a cloud drive or a screenshot. **That includes AI assistants:** they get only the output of the form check in step 4.
4. It lies in an encrypted, password-protected container on one computer. One named person has the password.
5. Everything is deleted on the day of the test, **at the latest 7 days** after the file came.
6. The live website and the live database are not used.

## Steps (on a Mac)

1. **Make the container.** Choose a password when asked, and do not save it in the keychain.
   ```sh
   hdiutil create -size 2g -fs APFS -encryption AES-256 -volname GSTR2B-TEST ~/gstr2b-test.dmg
   tmutil addexclusion ~/gstr2b-test.dmg
   hdiutil attach ~/gstr2b-test.dmg
   ```
2. **Hand over in person**, by a USB stick or a download on this computer, straight into `/Volumes/GSTR2B-TEST`. Look that no copy is left in Downloads.
3. Prefer a month with a corrected bill, a credit note and more than one rate. A second file with over 1,000 documents shows how the portal splits.
4. **Check the form.** This prints names of parts and counts, never a name, GSTIN, bill number, date or amount. It refuses files inside the project.
   ```sh
   apps/api/node_modules/.bin/tsx apps/api/src/scripts/gstr2b-structure.ts /Volumes/GSTR2B-TEST/FILE.json
   ```
   Read the output yourself before you share it.
5. **If it says "READ: no"**, stop. The reader is corrected with a made-up file of the same form, and step 4 is repeated.
6. **Check the figures** in GoDevsFlow on this computer, with a new empty database that is used for nothing else, its data folder in the container, and a business with the GSTIN of the file. The owner compares with the portal:

   | Compare | Same? |
   |---|---|
   | Number of bills, credit notes, debit notes | |
   | Total of CGST, SGST, IGST, cess for available bills | |
   | Three bills chosen by the owner, one of them corrected | |
   | What the program lists as not used, against the tables of the portal | |
   | Reading the file again adds nothing; no credit is claimed by reading | |

7. **Write down** only: date, form, which parts occurred, number of documents rounded to hundreds, yes or no for each line above. No names.
8. **Delete.** Stop the database, then:
   ```sh
   hdiutil detach /Volumes/GSTR2B-TEST && rm ~/gstr2b-test.dmg
   ```
   Without the container and its password the data cannot be read again. Empty the Downloads folder, the Trash and the USB stick, and tell the owner in writing that it is done.

**If something leaks:** stop, tell the owner of the business the same day, and delete what can be deleted.

## Agreement of the business

> I am the owner of ______________ (GSTIN ______________). I give TeamGoDevs my GSTR-2B file for the month of __________ only to test whether their program reads it correctly. It is used on one computer, shown to nobody else, not put on the internet, and deleted within 7 days. TeamGoDevs confirms the deletion in writing. I can take this back at any time; then it is deleted at once. TeamGoDevs files nothing for me and gives no tax advice.
>
> Name, date, signature

This text was not checked by a lawyer.
