-- Journey 1, before the run: the seed holds the Garage Nordique payment, open, unmatched.
-- Each row: check name | ok. run.sh fails on any ok = f, on an SQL error, and on zero rows.
WITH gn AS (
  SELECT m.id FROM movement m
  WHERE m.counterparty ILIKE 'Garage Nordique%' AND m.date = DATE '2026-10-17'
)
SELECT 'seed: exactly one Garage Nordique payment of 17 Oct (positive control)', (SELECT count(*) FROM gn) = 1
UNION ALL
SELECT 'seed: its open item is waiting or late',
       EXISTS (SELECT 1 FROM open_item o JOIN gn ON o.movement_id = gn.id WHERE o.state IN ('waiting','late'))
UNION ALL
SELECT 'seed: no pair on it yet',
       NOT EXISTS (SELECT 1 FROM pair p JOIN gn ON p.movement_id = gn.id);
