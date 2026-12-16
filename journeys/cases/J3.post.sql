-- Journey 3, after the run: "Data written" = her approval, Marc's approval, one payment order handed to the bank app.
WITH dv AS (
  SELECT b.id FROM bill b JOIN supplier s ON s.id = b.supplier_id
  WHERE s.name ILIKE 'Delvaux Transport%'
), camille AS (
  SELECT id FROM person WHERE name ILIKE 'Camille%'
), marc AS (
  SELECT id FROM person WHERE name ILIKE 'Marc%'
)
SELECT 'positive control: exactly one Delvaux bill', (SELECT count(*) FROM dv) = 1
UNION ALL
SELECT 'her approval: Camille approved step 1',
       EXISTS (SELECT 1 FROM approval a JOIN dv ON a.bill_id = dv.id
               WHERE a.person_id IN (SELECT id FROM camille) AND a.step = 1 AND a.verdict = 'approved')
UNION ALL
SELECT 'the bill went to Marc: Marc approved step 2',
       EXISTS (SELECT 1 FROM approval a JOIN dv ON a.bill_id = dv.id
               WHERE a.person_id IN (SELECT id FROM marc) AND a.step = 2 AND a.verdict = 'approved')
UNION ALL
SELECT 'exactly two approvals on the bill',
       (SELECT count(*) FROM approval a JOIN dv ON a.bill_id = dv.id) = 2
UNION ALL
SELECT 'the payment request: exactly one payment order for the bill',
       (SELECT count(*) FROM payment_order po JOIN dv ON po.bill_id = dv.id) = 1
UNION ALL
SELECT 'the payment order is handed to the bank app',
       EXISTS (SELECT 1 FROM payment_order po JOIN dv ON po.bill_id = dv.id WHERE po.state = 'handed_to_bank_app');
