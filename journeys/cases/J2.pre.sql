-- Journey 2, before the run: the same payment, open, not asked today.
WITH gn AS (
  SELECT m.id FROM movement m
  WHERE m.counterparty ILIKE 'Garage Nordique%' AND m.date = DATE '2026-10-17'
)
SELECT 'seed: exactly one Garage Nordique payment of 17 Oct (positive control)', (SELECT count(*) FROM gn) = 1
UNION ALL
SELECT 'seed: its open item is waiting or late',
       EXISTS (SELECT 1 FROM open_item o JOIN gn ON o.movement_id = gn.id WHERE o.state IN ('waiting','late'))
UNION ALL
SELECT 'seed: no request sent on 17 Nov 2026 for it',
       NOT EXISTS (SELECT 1 FROM request r JOIN open_item o ON o.id = r.open_item_id JOIN gn ON o.movement_id = gn.id
                   WHERE r.sent_at::date = DATE '2026-11-17');
