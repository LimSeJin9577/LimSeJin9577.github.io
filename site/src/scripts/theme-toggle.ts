const button = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
if (button) {
  const root = document.documentElement;
  button.hidden = false;
  button.addEventListener('click', () => {
    const system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    const next = (root.dataset['theme'] ?? system) === 'dark' ? 'light' : 'dark';
    root.dataset['theme'] = next;
    try {
      localStorage.setItem('theme', next);
    } catch {
      // 저장하지 못해도 이번 화면에서는 바뀐다.
    }
  });
}
