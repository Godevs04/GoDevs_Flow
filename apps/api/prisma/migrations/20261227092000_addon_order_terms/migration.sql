-- What an add-on order was for, as it was offered. New column only: earlier orders keep an empty value and use the catalogue.
ALTER TABLE "marketplace_orders" ADD COLUMN     "addonTerms" JSONB;
