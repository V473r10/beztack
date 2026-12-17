import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { submitMagicLink } from "../../auth-submissions";

/**
 * Requests a magic link from the UI's own origin, keeping the page's `?next=`.
 * `request` resolves to true once the API accepted it; otherwise `error` holds
 * the message (the per-email 429 included).
 */
export function useRequestMagicLink() {
  const { t } = useTranslation();
  const { search } = useLocation();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const request = async (email: string): Promise<boolean> => {
    setIsLoading(true);
    setError(null);
    const failure = await submitMagicLink(email, { search, origin: window.location.origin }, { t });
    setError(failure);
    setIsLoading(false);
    return failure === null;
  };

  return { request, isLoading, error };
}
