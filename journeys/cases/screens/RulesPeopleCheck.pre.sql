SELECT 'every centre of Groupe Aurore reminds every 5 days',
       (SELECT count(*) FROM entity WHERE name IN ('Centre Aurore','Centre Lumen','Centre Cobalt') AND chase_remind_every_days = 5) = 3;
