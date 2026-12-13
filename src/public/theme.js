// Loaded in <head>, so the saved look is set before the page is drawn. ThemeSwitch.vue changes it.
(function () {
  let saved = null
  try { saved = localStorage.getItem('theme') } catch { /* storage can be blocked */ }
  document.documentElement.dataset.theme = saved === 'dark' ? 'dark' : 'light'
})()
