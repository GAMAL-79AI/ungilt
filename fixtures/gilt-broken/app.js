// Habitly: what a half-finished generated app often looks like.
document.getElementById('tab-today')?.addEventListener('click', (e) => {
  e.preventDefault();
  document.getElementById('tab-today').classList.add('active');
});
// The "Stats" tab, the "Save" and "Share" buttons and the "More" button were never wired up.
document.getElementById('add')?.addEventListener('click', () => {
  const li = document.createElement('li');
  li.textContent = 'New habit';
  document.querySelector('.habits').appendChild(li);
});
if (document.querySelector('.habits')) {
  fetch('/api/streaks').then((r) => { if (!r.ok) console.error('Habit sync failed: ' + r.status); });
  const data = window.__HABITS__;
  // TypeError: data is undefined
  document.querySelector('.habits').dataset.count = data.items.map((x) => x).length;
}
