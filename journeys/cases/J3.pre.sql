-- Journey 3, before the run: the Delvaux bill at step 1 of 2, no approval, no payment order.
WITH dv AS (
  SELECT b.id FROM bill b JOIN supplier s ON s.id = b.supplier_id
  WHERE s.name ILIKE 'Delvaux Transport%'
)
SELECT 'seed: exactly one Delvaux bill (positive control)', (SELECT count(*) FROM dv) = 1
UNION ALL
SELECT 'seed: no approval on it yet', NOT EXISTS (SELECT 1 FROM approval a JOIN dv ON a.bill_id = dv.id)
UNION ALL
SELECT 'seed: no payment order for it yet', NOT EXISTS (SELECT 1 FROM payment_order po JOIN dv ON po.bill_id = dv.id);
