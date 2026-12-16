-- Sign-up hand-over, after the run: the new address owns a new one-company organisation.
WITH p AS (SELECT * FROM person WHERE email = 'test.signup@journeys.example')
SELECT 'the person exists once, named as typed', (SELECT count(*) FROM p WHERE name = 'TEST Rosa Journeys') = 1
UNION ALL
SELECT 'the organisation exists, named as typed, without subsidiaries',
       EXISTS (SELECT 1 FROM organisation o JOIN p ON p.organisation_id = o.id
               WHERE o.name = 'TEST Atelier Journeys' AND o.has_subsidiaries = false)
UNION ALL
SELECT 'positive control: the three seeded organisations are still there', (SELECT count(*) FROM organisation) = 4;
