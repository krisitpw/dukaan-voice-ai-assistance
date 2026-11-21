-- Tenant-first lookups and date ranges; no data transformation.
CREATE INDEX products_shop_name ON dukaan_products (shop,name,id);
CREATE INDEX products_shop_barcode ON dukaan_products (shop,barcode,id);
CREATE INDEX customers_shop_name ON dukaan_customers (shop,name,id);
CREATE INDEX customers_shop_phone ON dukaan_customers (shop,phone,id);
CREATE INDEX expenses_shop_date ON dukaan_expenses (shop,expenseDate,id);
CREATE INDEX bills_shop_status_date ON dukaan_bills (shop,paymentStatus,createdAt);
CREATE INDEX payments_shop_bill ON dukaan_payments (shop,bill);
