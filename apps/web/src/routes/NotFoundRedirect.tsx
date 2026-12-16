import { Navigate, useLocation } from "react-router-dom";

import { useBootstrapQuery } from "../api/queries";
import { useT } from "../copy";

/**
 * Catch-all: send uninitialized installs to setup; otherwise to the
 * lowest-position page (or `/p/home` while bootstrap is still loading).
 */
export function NotFoundRedirect() {
  const { data, isLoading, isError, refetch } = useBootstrapQuery();
  const { search } = useLocation();
  const t = useT();

  if (isLoading) {
    return <main className="hp-loading" data-route="loading" />;
  }

  if (isError || !data) {
    return <main className="hp-setup" role="alert">
      {t("home.failed")} <button className="hp-btn" onClick={() => void refetch()}>{t("weather.retry")}</button>
    </main>;
  }

  if (!data.initialized) {
    return <Navigate to={{ pathname: "/setup", search }} replace />;
  }

  const pages = [...data.pages].sort((a, b) => a.position - b.position);
  const first = pages[0];
  // Guests can have no visible pages on an initialized site. Keep login reachable.
  return <Navigate to={{ pathname: `/p/${first?.slug ?? "home"}`, search }} replace />;
}
