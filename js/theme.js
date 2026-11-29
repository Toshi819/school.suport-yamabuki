(function () {
  const storageKey = "studyhub_theme";
  const themes = new Set(["light", "dark"]);

  function getSavedTheme() {
    try {
      const savedTheme = localStorage.getItem(storageKey);
      return themes.has(savedTheme) ? savedTheme : "light";
    } catch (error) {
      return "light";
    }
  }

  function setTheme(theme) {
    if (!themes.has(theme)) return getSavedTheme();
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(storageKey, theme);
    } catch (error) {
      console.warn("Theme preference could not be saved.", error);
    }
    return theme;
  }

  document.documentElement.dataset.theme = getSavedTheme();
  window.studyhubTheme = { get: getSavedTheme, set: setTheme };
})();
