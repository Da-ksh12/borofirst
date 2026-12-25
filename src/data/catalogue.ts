/**
 * The product catalogue as listed in the client's Phase 2 document:
 * 14 categories, 158 products. Imported as drafts — someone with approval rights
 * reviews each one before it can be sold.
 *
 * Codes for Home Loan, Loan Against Property, Business and Personal Loan are the
 * client's own; the others follow the same pattern.
 */
import { requireSupabase } from "@/supabase/client.ts";
import { toAppError } from "@/lib/errors.ts";

type Cat = { code: string; name: string; secured?: boolean; property?: boolean; products: string };

export const CATALOGUE: Cat[] = [
  { code: "HL", name: "Home Loan", secured: true, property: true, products: "Home Purchase Loan|Home Construction Loan|Home Extension Loan|Home Renovation Loan|Plot Purchase Loan|Plot + Construction Loan|Home Loan Balance Transfer|Balance Transfer with Top-Up|Home Loan Top-Up|Joint Home Loan|Affordable Housing Loan|NRI Home Loan|Self-Construction Loan|Composite Home Loan|Ready-to-Move Property Loan|Under-Construction Property Loan|PMAY / Home Subsidy Loan|Builder Project Finance (Retail)|Second Home Loan|Home Improvement Loan" },
  { code: "LAP", name: "Loan Against Property", secured: true, property: true, products: "Residential Property LAP|Commercial Property LAP|Industrial Property LAP|Self-Occupied Property LAP|Rented Property LAP|Lease Rental Discounting (LRD)|Mortgage Overdraft Facility|LAP Balance Transfer|LAP Top-Up|Working Capital Against Property|Residential Plot Mortgage|Commercial Plot Mortgage|Warehouse Mortgage|Factory Mortgage|Office Mortgage|Hotel Mortgage|School / Hospital Mortgage|Industrial Expansion Mortgage" },
  { code: "BL", name: "Business Loan", products: "Unsecured Business Loan|Secured Business Loan|MSME Loan|SME Loan|Working Capital Loan|Term Loan|Machinery Loan|Equipment Finance|Project Finance|Manufacturing Business Loan|Trading Business Loan|Service Business Loan|Startup Business Loan|Business Expansion Loan|Dealer Finance|Vendor Finance|Franchise Finance|Retail Business Loan|Medical Equipment Finance|Commercial Expansion Loan" },
  { code: "PL", name: "Personal Loan", products: "Salaried Personal Loan|Self-Employed Personal Loan|Instant Personal Loan|Medical Emergency Loan|Marriage Loan|Travel Loan|Education Personal Loan|Festival Loan|Pension Loan|Top-Up Personal Loan|Debt Consolidation Loan|Consumer Durable Loan" },
  { code: "VL", name: "Vehicle Loan", secured: true, products: "New Car Loan|Used Car Loan|Luxury Car Loan|New Bike Loan|Used Bike Loan|Light Commercial Vehicle|Heavy Commercial Vehicle|Fleet Finance|Tractor Loan|Harvester Loan|EV Car Loan|EV Two-Wheeler Loan" },
  { code: "EL", name: "Education Loan", products: "Domestic Education Loan|Overseas Education Loan|Professional Course Loan|Skill Development Loan|Vocational Course Loan" },
  { code: "GL", name: "Gold Loan", secured: true, products: "Gold Loan|Agricultural Gold Loan|Gold Overdraft|Gold Top-Up" },
  { code: "PRL", name: "Professional Loan", products: "Doctor Loan|CA Loan|Lawyer Loan|Architect Loan|Medical Equipment Finance|Clinic Loan" },
  { code: "AL", name: "Agriculture Loan", products: "Crop Loan|Kisan Credit Card (KCC)|Dairy Loan|Poultry Loan|Fisheries Loan|Goat Farming Loan|Sheep Farming Loan|Horticulture Loan|Irrigation Loan|Agri Equipment Finance" },
  { code: "WC", name: "Working Capital", products: "Cash Credit (CC)|Overdraft (OD)|Bill Discounting|Invoice Discounting|Letter of Credit (LC)|Bank Guarantee (BG)|Trade Finance|Export Finance|Import Finance|Supply Chain Finance" },
  { code: "PF", name: "Project Finance", secured: true, property: true, products: "Builder Finance|Construction Finance|Infrastructure Finance|Industrial Project Finance|Renewable Energy Project Finance|Commercial Project Finance|Real Estate Project Finance" },
  { code: "CC", name: "Credit Cards", products: "Entry-Level Credit Card|Cashback Credit Card|Shopping Credit Card|Travel Credit Card|Fuel Credit Card|Business Credit Card|Corporate Credit Card|Premium Credit Card|Secured Credit Card" },
  { code: "INS", name: "Insurance", products: "Term Insurance|Whole Life Insurance|Endowment Insurance|ULIP|Individual Health Insurance|Family Floater Health Insurance|Critical Illness Insurance|Senior Citizen Health Insurance|Motor Insurance|Home Insurance|Shop Insurance|Commercial Vehicle Insurance|Fire Insurance|Marine Insurance|Travel Insurance|Personal Accident Insurance" },
  { code: "GS", name: "Government Schemes", products: "PM Mudra Loan|PMEGP|Stand-Up India|CGTMSE|Startup India|Women Entrepreneur Scheme|SC/ST Finance Scheme|Minority Finance Scheme|State Government Subsidy Schemes" },
];

export const productCode = (cat: string, index: number) => `${cat}-${String(index + 1).padStart(2, "0")}`;

export const CATALOGUE_PRODUCTS = CATALOGUE.flatMap((c) =>
  c.products.split("|").map((name, i) => ({ code: productCode(c.code, i), name, category: c })),
);

/** Customer types the product's own name states. Empty means "any". */
const TYPES: Record<string, string[]> = {
  "HL-12": ["nri"],
  "PL-01": ["salaried", "cash_salaried"],
  "PL-02": ["sep", "senp"],
  "PL-09": ["pensioner"],
  "PRL-01": ["sep"], "PRL-02": ["sep"], "PRL-03": ["sep"], "PRL-04": ["sep"],
};

/** Add whatever is missing. Existing categories and products are left untouched. */
export async function importCatalogue(userId: string): Promise<{ categories: number; products: number }> {
  const sb = requireSupabase();
  const cats = await sb.from("product_categories").select("id,code,name");
  if (cats.error) throw toAppError(cats.error);
  const have = (cats.data ?? []) as { id: string; code: string; name: string }[];
  const find = (c: Cat) => have.find((x) => x.code === c.code || x.name.trim().toLowerCase() === c.name.toLowerCase());

  const newCats = CATALOGUE.filter((c) => !find(c)).map((c) => ({
    code: c.code, name: c.name, is_secured: !!c.secured, requires_property: !!c.property,
    sort_order: (CATALOGUE.indexOf(c) + 1) * 10,
  }));
  if (newCats.length) {
    const ins = await sb.from("product_categories").insert(newCats).select("id,code,name");
    if (ins.error) throw toAppError(ins.error);
    have.push(...((ins.data ?? []) as typeof have));
  }

  const existing = await sb.from("products").select("code").is("deleted_at", null);
  if (existing.error) throw toAppError(existing.error);
  const codes = new Set(((existing.data ?? []) as { code: string }[]).map((p) => p.code));

  const rows = CATALOGUE_PRODUCTS.filter((p) => !codes.has(p.code)).map((p) => ({
    category_id: find(p.category)!.id,
    code: p.code,
    name: p.name,
    applicable_categories: (TYPES[p.code] ?? []) as never,
    requires_property: !!p.category.property,
    requires_legal_review: !!p.category.property,
    requires_technical_review: !!p.category.property,
    requires_insurance: false,
    is_approved: false,
    is_active: true,
    created_by: userId,
  }));
  if (rows.length) {
    const ins = await sb.from("products").insert(rows);
    if (ins.error) throw toAppError(ins.error);
  }
  return { categories: newCats.length, products: rows.length };
}
