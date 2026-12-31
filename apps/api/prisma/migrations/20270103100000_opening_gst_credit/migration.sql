-- Moving in, part 3: when old GST credit was compared with the portal. Only optional columns on a new table.
ALTER TABLE "opening_setups" ADD COLUMN     "gstCreditCheckedOn" DATE,
ADD COLUMN     "gstCreditConfirmedAt" TIMESTAMPTZ(3),
ADD COLUMN     "gstCreditConfirmedBy" UUID;
