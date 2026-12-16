// Stillwater app bundle (hand-written to look like what AI builders ship).
const LESSONS = [
  { day: 3, title: 'Noticing sound', premium: true, body: 'Let sounds come to you instead of reaching for them. Notice the nearest sound, then the farthest one, then the quiet between them. Each time a thought pulls you away, name it softly as thinking and return to listening for another full minute or two.' },
  { day: 4, title: 'Walking slowly', premium: true, body: 'Walk ten steps as slowly as you can, feeling the heel, the arch and the toes meet the floor in turn. At the end of the ten steps, pause, turn around with care, and walk back the same way. Repeat for ten minutes and let your eyes rest on the floor ahead.' },
  { day: 5, title: 'Kind words', premium: true, isLocked: true, body: 'Bring to mind someone who is easy to love and silently wish them well with three short phrases: may you be safe, may you be well, may you be at ease. Then offer the same words to yourself, then to a stranger, then to everyone at once, for as long as it feels right.' },
];
const ul = document.getElementById('upcoming');
for (const l of LESSONS) {
  const li = document.createElement('li');
  li.textContent = `Day ${l.day}: ${l.title} 🔒`;
  ul.appendChild(li);
}
document.getElementById('mood').textContent = String({ mood: 'calm' });
fetch('/api/lessons.json').then((r) => r.json()).then((all) => {
  for (const l of all.filter((x) => x.day > 5)) {
    const li = document.createElement('li');
    li.textContent = `Day ${l.day}: ${l.title} 🔒`;
    ul.appendChild(li);
  }
});
