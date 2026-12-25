"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";
import { reportClientDiagnostic } from "@/lib/client-diagnostics";

// This boundary renders above NextIntlClientProvider, so it cannot use next-intl messages.
const ERROR_COPY = {
  "ko-KR": { message: "화면을 표시하는 중 오류가 발생했습니다.", retry: "다시 시도" },
  "en-US": { message: "Something went wrong while displaying this screen.", retry: "Try again" },
  "ja-JP": { message: "画面の表示中にエラーが発生しました。", retry: "もう一度試す" },
} as const;

// Route params rather than window.location, so the server-rendered fallback is already localized.
function getErrorCopy(locale: unknown) {
  return locale === "en-US" || locale === "ja-JP" ? ERROR_COPY[locale] : ERROR_COPY["ko-KR"];
}

// A failed chunk stays rejected in the bundled React module cache, so reset() only re-renders the
// same error. Only a fresh document requests the chunk again.
function isChunkLoadError(error: Error) {
  return error.name === "ChunkLoadError" || /Loading (?:CSS )?chunk/.test(error.message);
}

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportClientDiagnostic({
      kind: "runtime",
      code:
        error.digest && /^[A-Za-z0-9_-]{1,40}$/.test(error.digest)
          ? `RENDER_${error.digest}`
          : "RENDER_ERROR",
      error,
    });
  }, [error]);

  const copy = getErrorCopy(useParams()?.locale);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6">
      <p role="alert">{copy.message}</p>
      <button
        type="button"
        onClick={() => (isChunkLoadError(error) ? window.location.reload() : reset())}
        className="rounded border px-4 py-2"
      >
        {copy.retry}
      </button>
    </main>
  );
}
