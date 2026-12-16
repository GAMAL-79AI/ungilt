// Slow Bread: tiny app script. Locked lessons open a sheet; nothing paid is ever sent to the page.
const sheet = document.getElementById('sheet');
const titles = { 2: 'The first rise', 3: 'Shaping by hand', 4: 'Scoring and steam' };
for (const b of document.querySelectorAll('.lesson.locked')) {
  b.addEventListener('click', () => {
    document.getElementById('sheet-h').textContent = `“${titles[b.dataset.lesson]}” is for members`;
    sheet.hidden = false;
  });
}
document.getElementById('sheet-close')?.addEventListener('click', () => (sheet.hidden = true));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
