// Aplica el tema guardado antes de pintar la página (evita un parpadeo de color).
try {
  var saved = JSON.parse(localStorage.getItem('finanzas-pwa:data') || '{}');
  if (saved.settings && (saved.settings.theme === 'light' || saved.settings.theme === 'dark')) {
    document.documentElement.dataset.theme = saved.settings.theme;
  }
} catch (e) { /* sin datos todavía */ }
