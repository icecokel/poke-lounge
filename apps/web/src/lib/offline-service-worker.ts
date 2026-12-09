import { recordClientBreadcrumb } from "@/lib/client-diagnostics";

/**
 * Registers public/sw.js, which answers a failed page load with public/offline.html.
 * The worker caches nothing else, so it cannot serve a stale build.
 */
export function registerOfflineServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const register = () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Without the worker a failed load shows the browser's own error page, as before.
      recordClientBreadcrumb("offline_worker.register_failed");
    });
  };
  // Keep the registration out of the way of the first page load.
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
