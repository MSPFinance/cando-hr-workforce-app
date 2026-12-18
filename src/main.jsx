
import React from "react";
import { createRoot } from "react-dom/client";

const OperationalIntegration = React.lazy(() => import("./components/enterprise/OperationalIntegration.jsx"));
const isOperationalIntegration = ["operational-integration","production-operational"].includes(import.meta.env.VITE_APP_ENV);
const IdentityPilot = React.lazy(() => import("./components/enterprise/IdentityPilot.jsx"));
const isIdentityPilot = window.location.pathname.replace(/\/+$/, "") === "/identity-pilot";
const ReadOnlyUAT = React.lazy(() => import("./components/enterprise/ReadOnlyUAT.jsx"));
const App = React.lazy(() => import("./App.jsx"));
const DeveloperUsage = React.lazy(() => import("./components/DeveloperUsage.jsx"));

import { startFrontendPerformance, measureAppMount } from "./lib/frontendPerformance.js";

import "./index.css";

const isReadOnlyUAT = window.location.pathname.replace(/\/+$/, "") === "/uat";
const isManagementDemo = import.meta.env.VITE_MANAGEMENT_DEMO === "true" && !isReadOnlyUAT;
if (!isIdentityPilot && !isOperationalIntegration && !isReadOnlyUAT && !isManagementDemo) startFrontendPerformance();

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Root element #root was not found.");
}

const currentPath =
  window.location.pathname.replace(/\/+$/, "") || "/";

const isDeveloperUsagePage =
  currentPath === "/developer/usage";

function FirstRenderMarker({ children }) {
  React.useEffect(() => { if (!isIdentityPilot && !isReadOnlyUAT && !isManagementDemo) measureAppMount(); }, []);
  return children;
}

createRoot(rootElement).render(
  <React.StrictMode>
    <React.Suspense fallback={<div role="status" style={{ padding: 24, fontFamily: "Arial, sans-serif" }}>Loading Magnemite…</div>}>
      <FirstRenderMarker>
      {isIdentityPilot ? <IdentityPilot /> : isOperationalIntegration ? <OperationalIntegration /> : isReadOnlyUAT ? <ReadOnlyUAT /> : isDeveloperUsagePage && !isManagementDemo ? <DeveloperUsage /> : <App />}
      </FirstRenderMarker>
    </React.Suspense>
  </React.StrictMode>
);