-- Journey 1, after the run: "Data written" = the photo, the match, the document attached, the item closed.
WITH gn AS (
  SELECT m.id FROM movement m
  WHERE m.counterparty ILIKE 'Garage Nordique%' AND m.date = DATE '2026-10-17'
), camille AS (
  SELECT id FROM person WHERE name ILIKE 'Camille%'
)
SELECT 'positive control: exactly one Garage Nordique payment', (SELECT count(*) FROM gn) = 1
UNION ALL
SELECT 'the match: exactly one pair on the payment, confirmed by Camille',
       (SELECT count(*) FROM pair p JOIN gn ON p.movement_id = gn.id
         WHERE p.confirmed_by IN (SELECT id FROM camille)) = 1
UNION ALL
SELECT 'the document attached: the pair points at a photo document',
       EXISTS (SELECT 1 FROM pair p JOIN gn ON p.movement_id = gn.id
               JOIN document d ON d.id = p.document_id WHERE d.source = 'photo')
UNION ALL
SELECT 'the item closed: no waiting or late open item left on the payment',
       NOT EXISTS (SELECT 1 FROM open_item o JOIN gn ON o.movement_id = gn.id WHERE o.state IN ('waiting','late'))
UNION ALL
SELECT 'no supplier request was written in journey 1',
       NOT EXISTS (SELECT 1 FROM request r JOIN open_item o ON o.id = r.open_item_id JOIN gn ON o.movement_id = gn.id
                   WHERE r.sent_at::date = DATE '2026-11-17');
