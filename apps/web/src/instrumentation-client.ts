import { installClientDiagnostics } from "@/components/client-diagnostics-listener";
import { registerOfflineServiceWorker } from "@/lib/offline-service-worker";
import { installPlayMetrics } from "@/lib/play-metrics";

// Next loads this before hydration, so an app chunk failure can still be reported.
try {
  installClientDiagnostics();
} catch {
  // Diagnostics must not prevent the application from booting.
}

try {
  registerOfflineServiceWorker();
} catch {
  // The offline page is optional; the application boots without it.
}

try {
  installPlayMetrics();
} catch {
  // Usage counts are optional; the application boots without them.
}
