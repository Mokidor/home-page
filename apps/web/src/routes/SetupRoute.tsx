/**
 * First-run setup route — dynamically loads SetupWizard only when needed
 * (design.md §10.1; task 15.1).
 */

import { lazy, Suspense } from "react";
import { Navigate, useLocation } from "react-router-dom";

import { useBootstrapQuery } from "../api/queries";
import { useT } from "../copy";

const SetupWizard = lazy(() =>
  import("../features/auth/SetupWizard").then((m) => ({
    default: m.SetupWizard,
  })),
);

/**
 * Uninitialized installs render the wizard; already-initialized users leave.
 */
export function SetupRoute() {
  const { data, isLoading, isError } = useBootstrapQuery();
  const { search } = useLocation();
  const t = useT();

  if (isLoading) {
    return (
      <main className="hp-setup" data-route="setup" data-state="loading">
        <p className="hp-setup-lead">{t("setup.loading")}</p>
      </main>
    );
  }

  if (isError || !data) {
    return <Navigate to={{ pathname: "/", search }} replace />;
  }

  if (data.initialized) {
    return <Navigate to={{ pathname: "/", search }} replace />;
  }

  return (
    <main className="hp-setup" data-route="setup" data-state="wizard">
      <Suspense fallback={<p className="hp-setup-lead">{t("setup.loadingWizard")}</p>}>
        <SetupWizard />
      </Suspense>
    </main>
  );
}
