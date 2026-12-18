/**
 * The first URL segment of every tenant dashboard module.
 *
 * Three separate "reserved segment" lists decide whether the first segment of a
 * path is a module or a **branch slug** — the proxy's, the API client's and the
 * dashboard's own. A segment missing from one of them is not read as an unknown
 * module and refused; it is read as a branch name and *stripped*, so
 * `/procedure-master/rooms` became `/rooms`, which is a public clinic page. The
 * user is quietly logged out of the app onto the marketing site, and nothing
 * anywhere reports an error.
 *
 * That is why this list exists in one place and is spread into all three. Adding
 * a module means adding it here, once.
 *
 * It cannot be derived from the navigation manifest even though it mirrors it:
 * the manifest arrives from the API after sign-in, and the proxy has to answer
 * this question on the very first request, before any session exists. The test
 * beside it asserts the two agree, which is the check that was missing when
 * Procedure Master shipped.
 */
export const TENANT_MODULE_PATH_SEGMENTS = [
  "administration",
  "billing",
  "biomedical",
  "blood-bank",
  "communications",
  "dashboard",
  "emergency",
  "hospital-infrastructure",
  "insurance",
  "ipd",
  "lab",
  "medical-masters",
  "messaging",
  "opd",
  "patients",
  "pharmacy",
  "procedure-master",
  "procedures",
  "reports",
] as const;
