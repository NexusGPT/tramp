-- Rules and people, after the run: Marc's chase change is saved on Centre Aurore; the others are untouched.
SELECT 'Centre Aurore reminds every 6 days', (SELECT chase_remind_every_days FROM entity WHERE name = 'Centre Aurore') = 6
UNION ALL
SELECT 'Centre Aurore still hands over on day 14', (SELECT chase_hand_over_after_days FROM entity WHERE name = 'Centre Aurore') = 14
UNION ALL
SELECT 'positive control: Lumen and Cobalt still remind every 5 days',
       (SELECT count(*) FROM entity WHERE name IN ('Centre Lumen','Centre Cobalt') AND chase_remind_every_days = 5) = 2;
