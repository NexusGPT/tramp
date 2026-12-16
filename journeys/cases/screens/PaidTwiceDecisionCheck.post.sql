-- Paid twice, after the run: the open Lumiere Print pair is decided "double payment" by Camille.
SELECT 'the Lumiere Print pair is decided double_payment by Camille',
       EXISTS (SELECT 1 FROM duplicate d JOIN movement m ON m.id = d.second_movement_id
               WHERE m.counterparty ILIKE 'Lumiere Print%' AND d.verdict = 'double_payment'
                 AND d.decided_by IN (SELECT id FROM person WHERE name ILIKE 'Camille%'))
UNION ALL
SELECT 'no open duplicate is left', NOT EXISTS (SELECT 1 FROM duplicate WHERE verdict IS NULL);
