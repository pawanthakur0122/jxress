// Production only: cache the application shell, never API responses or private server data.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch(() => {
        /* Offline status is never claimed until the service worker actually controls this page. */
      });
  });
}
