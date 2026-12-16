import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { checkSelfHostedFonts } from "./lib/fonts";
import "./styles/base.css";
import "./styles/layout.css";
import "./styles/contract.css";
import "./styles/motion.css";
import "./styles/tabs.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

// Non-blocking: warn if self-hosted fonts 404; CSS already falls back.
void checkSelfHostedFonts();

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
