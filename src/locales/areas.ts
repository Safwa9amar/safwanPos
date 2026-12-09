/**
 * One translation file per AREA agent, so nobody edits the same JSON: `src/locales/<lang>/area-<area>.json`
 * (reports, settings, stores, services, repairs). Keys are flat and dotted like everywhere else; put yours under your
 * own prefix (`reports.…`, `settings.invoice.…`) so two areas never collide. Each area adds its keys to ALL THREE
 * languages (en, fr, ar) in its own three files. The files exist already (empty); nothing else needs registering.
 * A NEW area: add its three files and one line per language below.
 */
import arInvoices from "@/locales/ar/invoices.json";
import arRepairs from "@/locales/ar/area-repairs.json";
import arReports from "@/locales/ar/area-reports.json";
import arServices from "@/locales/ar/area-services.json";
import arSettings from "@/locales/ar/area-settings.json";
import arStores from "@/locales/ar/area-stores.json";
import enInvoices from "@/locales/en/invoices.json";
import enRepairs from "@/locales/en/area-repairs.json";
import enReports from "@/locales/en/area-reports.json";
import enServices from "@/locales/en/area-services.json";
import enSettings from "@/locales/en/area-settings.json";
import enStores from "@/locales/en/area-stores.json";
import frInvoices from "@/locales/fr/invoices.json";
import frRepairs from "@/locales/fr/area-repairs.json";
import frReports from "@/locales/fr/area-reports.json";
import frServices from "@/locales/fr/area-services.json";
import frSettings from "@/locales/fr/area-settings.json";
import frStores from "@/locales/fr/area-stores.json";

export const AREA_RESOURCES = {
  en: { ...enReports, ...enSettings, ...enStores, ...enServices, ...enRepairs, ...enInvoices },
  fr: { ...frReports, ...frSettings, ...frStores, ...frServices, ...frRepairs, ...frInvoices },
  ar: { ...arReports, ...arSettings, ...arStores, ...arServices, ...arRepairs, ...arInvoices },
} as const;
