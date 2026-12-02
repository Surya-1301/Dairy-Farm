export const APP_NAME = "Raipur Dairy Farm";
export const FIDUCIARY_NAME = "Raipur Dugdh Utpadan Association";
export const EFFECTIVE_DATE = "18 October 2026";

// Grievance contact — build env (VITE_OWNER_EMAIL) wins; falls back to the
// project's public contact address so the mailto links always work.
export const GRIEVANCE_EMAIL = ((import.meta.env.VITE_OWNER_EMAIL as string) || "").trim() || "dairyfarrmm@gmail.com";

// Grievance Officer details (Rule 9, DPDP Rules 2025 requires publishing these).
const OFFICER_NAME =
  ((import.meta.env.VITE_GRIEVANCE_OFFICER_NAME as string) || "").trim() ||
  "Grievance Desk, Raipur Dugdh Utpadan Association";

export const GRIEVANCE_OFFICER = {
  name: OFFICER_NAME,
  designation: "Data Protection & Grievance Officer",
  email: GRIEVANCE_EMAIL,
};

// Timelines stated in the DPDP Rules, 2025 (as notified).
export const GRIEVANCE_ACKNOWLEDGEMENT_DAYS = 3;
export const GRIEVANCE_RESOLUTION_DAYS = 15;
