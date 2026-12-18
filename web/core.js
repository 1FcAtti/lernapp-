export function shuffled(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
export function selectTest(cards, previous = [], random = Math.random) {
  const unique = [...new Map(cards.map(card => [card.id, card])).values()];
  if (unique.length < 20) throw new Error('Für einen Test werden mindestens 20 Karten benötigt.');
  const old = new Set(previous);
  const fresh = shuffled(unique.filter(card => !old.has(card.id)), random);
  const repeated = shuffled(unique.filter(card => old.has(card.id)), random);
  return shuffled([...fresh, ...repeated].slice(0, 20), random).map(card => card.id);
}
export function score(answers) {
  const right = answers.filter(answer => answer === true).length;
  const wrong = answers.filter(answer => answer === false).length;
  return { right, wrong, percent: right + wrong ? Math.round(right / (right + wrong) * 100) : 0 };
}
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
}
export function validCards(value) {
  const required = ['german','portuguese','category'];
  const examples = ['example_de','example_pt'];
  return Array.isArray(value) && value.length > 0 && value.every(c => c && Number.isSafeInteger(c.id) && required.every(k => typeof c[k] === 'string' && c[k].trim().length > 0) && examples.every(k=>typeof c[k]==='string')) && new Set(value.map(c=>c.id)).size === value.length;
}
