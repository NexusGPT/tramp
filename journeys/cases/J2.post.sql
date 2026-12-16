-- Journey 2, after the run: "Data written" = the sent request, the chase state (asked, date).
WITH gn AS (
  SELECT m.id FROM movement m
  WHERE m.counterparty ILIKE 'Garage Nordique%' AND m.date = DATE '2026-10-17'
), camille AS (
  SELECT id FROM person WHERE name ILIKE 'Camille%'
), today_req AS (
  SELECT r.* FROM request r JOIN open_item o ON o.id = r.open_item_id JOIN gn ON o.movement_id = gn.id
  WHERE r.sent_at::date = DATE '2026-11-17'
)
SELECT 'positive control: exactly one Garage Nordique payment', (SELECT count(*) FROM gn) = 1
UNION ALL
SELECT 'the sent request: exactly one, sent today (17 Nov 2026)', (SELECT count(*) FROM today_req) = 1
UNION ALL
SELECT 'the request goes to invoices@garagenordique.test',
       EXISTS (SELECT 1 FROM today_req WHERE supplier_email = 'invoices@garagenordique.test')
UNION ALL
SELECT 'the request was sent by Camille',
       EXISTS (SELECT 1 FROM today_req WHERE sent_by IN (SELECT id FROM camille))
UNION ALL
SELECT 'the chase state: the open item is asked on 17 Nov 2026',
       EXISTS (SELECT 1 FROM open_item o JOIN gn ON o.movement_id = gn.id WHERE o.asked_date = DATE '2026-11-17')
UNION ALL
SELECT 'no match was written in journey 2 (the payment stays open)',
       NOT EXISTS (SELECT 1 FROM pair p JOIN gn ON p.movement_id = gn.id);
