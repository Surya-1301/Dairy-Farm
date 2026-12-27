import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { StatusBar } from "@capacitor/status-bar";
import { requestNativePermissions } from "./utils/nativeFiles";
import { AppUpdateChecker } from "./components/AppUpdateChecker";
import Layout from "./components/Layout";
import { getActiveUser, isAuthReady, isAuthenticated, subscribeAuthState } from "./firebase/auth";
import CustomerDetails from "./pages/CustomerDetails";
import AuthBridge from "./pages/AuthBridge";
import Customers from "./pages/Customers";
import Dashboard from "./pages/Dashboard";
import History from "./pages/History";
import Login from "./pages/Login";
import Profile from "./pages/Profile";
import OwnerDashboard from "./pages/OwnerDashboard";
import PrivacyPolicy from "./pages/PrivacyPolicy";
import ReportAbuse from "./pages/ReportAbuse";
import ResetPassword from "./pages/ResetPassword";
import TermsOfService from "./pages/TermsOfService";

function App() {
  const [authReady, setAuthReady] = useState(isAuthReady());
  const [authenticated, setAuthenticated] = useState(isAuthenticated());
  const navigate = useNavigate();

  useEffect(() => {
    return subscribeAuthState(() => {
      setAuthReady(isAuthReady());
      setAuthenticated(isAuthenticated());
    });
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    requestNativePermissions();
    void StatusBar.hide().catch(() => {});
    let resumeListener: { remove: () => void } | undefined;
    let listener: { remove: () => void } | undefined;
    CapacitorApp.addListener("resume", () => {
      void StatusBar.hide().catch(() => {});
    }).then((handle) => {
      resumeListener = handle;
    });
    CapacitorApp.addListener("backButton", ({ canGoBack }) => {
      // If editing an archived sheet, trigger the back event to save and return to history
      if (window.location.pathname === "/customer-details" && window.location.search.includes("edit=")) {
        window.dispatchEvent(new Event("dairy-farm:back-to-current-sheet"));
        setTimeout(() => {
          if (window.location.search.includes("edit=")) {
            if (window.history.length > 1) {
              navigate(-1);
            } else {
              navigate("/history");
            }
          }
        }, 150);
        return;
      }

      // Exit app only on root screens or login
      if (
        window.location.pathname === "/login" ||
        window.location.pathname === "/" ||
        window.location.pathname === "/dashboard" ||
        window.location.pathname === "/owner-dashboard"
      ) {
        void CapacitorApp.exitApp();
        return;
      }

      if (window.history.length > 1) {
        navigate(-1);
      } else {
        navigate(getActiveUser()?.role === "owner" ? "/owner-dashboard" : "/dashboard");
      }
    }).then((handle) => {
      listener = handle;
    });
    return () => {
      resumeListener?.remove();
      listener?.remove();
    };
  }, [navigate]);

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 dark:bg-[#161616]">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-brand-500 dark:border-[#333333]" />
      </div>
    );
  }

  const isOwner = getActiveUser()?.role === "owner";

  const renderUserRoute = (page: JSX.Element) => {
    if (!authenticated) return <Navigate to="/login" replace />;
    if (isOwner) return <Navigate to="/owner-dashboard" replace />;
    return <Layout>{page}</Layout>;
  };

  const renderOwnerRoute = (page: JSX.Element) => {
    if (!authenticated) return <Navigate to="/login" replace />;
    if (!isOwner) return <Navigate to="/dashboard" replace />;
    return page;
  };

  return (
    <>
      <AppUpdateChecker />
      <Routes>
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/auth/bridge" element={<AuthBridge />} />
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<TermsOfService />} />
      <Route path="/report" element={<ReportAbuse />} />
      <Route
        path="/login"
        element={authenticated ? <Navigate to={isOwner ? "/owner-dashboard" : "/dashboard"} replace /> : <Login />}
      />
      <Route path="/dashboard" element={renderUserRoute(<Dashboard />)} />
      <Route path="/owner-dashboard" element={renderOwnerRoute(<OwnerDashboard />)} />
      <Route path="/customer-details" element={renderUserRoute(<CustomerDetails />)} />
      <Route path="/history" element={renderUserRoute(<History />)} />
      <Route
        path="/profile"
        element={
          authenticated ? (
            <Layout>
              <Profile />
            </Layout>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route path="/customers" element={renderUserRoute(<Customers />)} />
      <Route
        path="*"
        element={<Navigate to={authenticated ? (isOwner ? "/owner-dashboard" : "/dashboard") : "/login"} replace />}
      />
      </Routes>
    </>
  );
}

export default App;