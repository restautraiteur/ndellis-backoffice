-- Zones de livraison de départ de Ndelli's (27 novembre 2026). Frais payés au livreur à la réception.
-- Rejouable : une zone qui existe déjà (même nom) n'est pas modifiée. Le gérant ajuste ensuite dans
-- le back-office, page « Livraison ».
insert into public.delivery_zones (name, fee, sort_order) values
  ('Ngor', 1000, 10),
  ('Almadies', 1000, 20),
  ('Sacré-Cœur', 1500, 30),
  ('Point E', 1500, 40),
  ('Mermoz', 1500, 50),
  ('Plateau (centre-ville)', 2000, 60),
  ('Mariste', 2000, 70),
  ('Parcelles Assainies', 2000, 80),
  ('Pikine', 2000, 90)
on conflict do nothing;
