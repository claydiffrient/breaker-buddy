-- "Mark as occupied" was off by default, so working breakers were stored as not
-- in use. A label says the breaker supplies something, unless it names a spare.
UPDATE "Breaker" SET "isOccupied" = true
WHERE "isOccupied" = false
  AND trim(coalesce("label", '')) <> ''
  AND "label" NOT LIKE '%spare%'
  AND "label" NOT LIKE '%unused%'
  AND "label" NOT LIKE '%not used%'
  AND "label" NOT LIKE '%not in use%'
  AND "label" NOT LIKE '%empty%'
  AND "label" NOT LIKE '%blank%';
