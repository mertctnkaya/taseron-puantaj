try {
  if (localStorage.getItem('taseron_puantaj_theme') === 'dark') {
    document.documentElement.classList.add('dark');
    document.documentElement.style.colorScheme = 'dark';
  }
} catch {
  // ignore storage errors
}
