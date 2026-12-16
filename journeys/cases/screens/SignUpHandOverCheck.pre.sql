SELECT 'the test address is new', NOT EXISTS (SELECT 1 FROM person WHERE email = 'test.signup@journeys.example')
UNION ALL
SELECT 'positive control: three seeded organisations', (SELECT count(*) FROM organisation) = 3;
