(() => {
    const key = 'web-links.theme';
    const system = matchMedia('(prefers-color-scheme: dark)');
    let preference;

    try {
        preference = localStorage.getItem(key);
    } catch {
        preference = null;
    }

    const getTheme = () => preference === 'dark' || preference === 'light'
        ? preference
        : system.matches ? 'dark' : 'light';

    function render() {
        const theme = getTheme();
        document.documentElement.dataset.theme = theme;
        const button = document.querySelector('#theme-button');
        if (button) {
            const label = theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
            button.setAttribute('aria-label', label);
            button.title = label;
        }
    }

    render();
    system.addEventListener('change', render);
    document.addEventListener('DOMContentLoaded', () => {
        document.querySelector('#theme-button').addEventListener('click', () => {
            preference = getTheme() === 'dark' ? 'light' : 'dark';
            try {
                localStorage.setItem(key, preference);
            } catch {
                // La selección sigue activa durante esta visita.
            }
            render();
        });
        render();
    }, { once: true });
})();
