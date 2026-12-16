SELECT 'one open duplicate (Lumiere Print)', (SELECT count(*) FROM duplicate d JOIN movement m ON m.id = d.second_movement_id WHERE d.verdict IS NULL AND m.counterparty ILIKE 'Lumiere Print%') = 1;
