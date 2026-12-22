-- Party rules (see prisma/schema/crm.prisma).

ALTER TABLE customers DROP CONSTRAINT IF EXISTS customers_terms_chk;
ALTER TABLE customers ADD CONSTRAINT customers_terms_chk CHECK ("creditLimitMinor" >= 0 AND "creditDays" BETWEEN 0 AND 365 AND "loyaltyPoints" >= 0);

ALTER TABLE suppliers DROP CONSTRAINT IF EXISTS suppliers_terms_chk;
ALTER TABLE suppliers ADD CONSTRAINT suppliers_terms_chk CHECK ("paymentTermsDays" BETWEEN 0 AND 365);
