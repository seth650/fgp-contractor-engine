import { lazy } from "react";
import { hasFeature, FEATURE_TIER } from "../../config/access.js";
import { go } from "../../router.js";
import { Locked } from "../../ui/kit.jsx";
import Dashboard from "./Dashboard.jsx";
import { QuotesList } from "./Quotes.jsx";
import QuoteEditor from "./QuoteEditor.jsx";
import { CustomersPage, LeadsPage } from "./People.jsx";
import { JobsList, JobDetail } from "./Jobs.jsx";
import CalendarPage from "./Calendar.jsx";
import TimePage from "./Time.jsx";
import PurchasingPage from "./Purchasing.jsx";
import ReportsPage from "./Reports.jsx";
import SettingsPage from "./Settings.jsx";
import SystemsPage from "./Systems.jsx";

const MaterialsPage = lazy(() => import("./Materials.jsx"));

const ROLE_PAGES = {
  owner: null,
  sales: ["dashboard", "quotes", "leads", "customers", "reports"],
  dispatcher: ["dashboard", "customers", "jobs", "calendar", "time"],
};

const GATE = { calendar: "calendar", time: "timeClock" };

export default function ContractorPortal({ db, user, company, route }) {
  const [, page = "dashboard", id] = route.parts;
  const allowed = ROLE_PAGES[user.role];
  if (allowed && !allowed.includes(page)) {
    return <div className="v1-page"><div className="notice bad">Your role ({user.role}) can't open this page.</div></div>;
  }
  const gate = GATE[page];
  if (gate && !hasFeature(company.membership, gate)) {
    return (
      <div className="v1-page">
        <Locked tier={FEATURE_TIER[gate]} feature={page === "calendar" ? "Crew calendar + scheduling assistant" : "Time clock + payroll"} onUpgrade={user.role === "owner" ? () => go("/c/settings/membership") : null} />
      </div>
    );
  }
  const props = { db, user, company, route, id, query: route.query };
  switch (page) {
    case "dashboard": return <Dashboard {...props} />;
    case "quotes": return id ? <QuoteEditor key={id} {...props} /> : <QuotesList {...props} />;
    case "leads": return <LeadsPage {...props} />;
    case "customers": return <CustomersPage {...props} />;
    case "jobs": return id ? <JobDetail key={id} {...props} /> : <JobsList {...props} />;
    case "calendar": return <CalendarPage {...props} />;
    case "time": return <TimePage {...props} />;
    case "purchasing": return <PurchasingPage {...props} />;
    case "materials": return <MaterialsPage {...props} />;
    case "reports": return <ReportsPage {...props} />;
    case "systems": return <SystemsPage {...props} />;
    case "settings": return <SettingsPage {...props} />;
    default: return <Dashboard {...props} />;
  }
}
