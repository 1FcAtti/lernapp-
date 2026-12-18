-- Only the trusted backend can insert these fields. No right to update or delete cards.
grant insert(german, portuguese, category, example_de, example_pt, conjugation, verb_infinitives, learning_content) on public.flashcards to service_role;
