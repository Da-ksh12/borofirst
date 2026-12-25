11 DEC 2026 — ONE FILE STILL TO RUN
===================================
16-BANK-INVOICING-AND-SLABS.sql   (Supabase -> SQL Editor -> paste -> Run. Safe to run twice.)
18-TEAM-MEMBER-ROLES.sql          (optional, small: lets My Team show/filter by real role for every manager. Same way: SQL Editor -> paste -> Run.)
  The website for it works with or without this file; these parts switch on once it is run:
  Bank Master -> Invoicing tab (billing offices by state: GST state code, GSTIN, address; invoice format
  per bank) | new invoices fill themselves from it | product policy FOIR / LTV slabs, extra income,
  payout slabs (the invoice commission rate follows the payout slab) | lender matching reads the slabs.
  Nothing is deleted.

15-ADMIN-TOOLS.sql   RUN ON LIVE 11 Dec 2026 and checked (GST on partner fee, login ID / password change,
  partner documents, lead stage "Assigned"). Nothing pending for it.

10 DEC 2026 — FILE 14 HAS BEEN RUN ON LIVE
===================================
14-EVERY-PERMISSION-WORKS.sql   (run on live 10 Dec 2026 and checked; safe to run again.)
  Nothing is pending. It makes every tick in Roles & Permissions do
  what it says (export, download, print, delete, queries, KYC approve/reject, payroll,
  invoices, ledger, notifications ...), makes Department scope real, locks salary to
  payroll.view, and keeps everybody's current abilities (roles that could already do a
  thing get the new tick automatically). 7 ticks with no job were removed.
  Guide to all menus and ticks: docs/PORTAL-GUIDE.html (open it in a browser).

8 DEC 2026 — READ THIS FIRST
============================
The website is deployed, and files 4, 8, 9 and 10 have ALREADY BEEN RUN on the live database.
ALL RUN ON LIVE on 9 Dec 2026 (files 11, 12 and 13 below). Nothing is pending. Each is safe to run again:
  11-HIRING-ROUTING.sql  hiring requests go to RSM / NSM / Head Office as needed.
  12-ALL-DISTRICTS.sql   saves districts for every state, so all staff see them in
                         the dropdown (without it only the Super Admin gets the
                         full list). District names: please spot-check your states.
  13-INVOICE-TEMPLATE.sql  invoice reference fields (payout cycle, settlement ref, batch
                         ref, DSA partner code, reverse charge), per-line discount and
                         customer/loan reference, AND the new numbering BFS/2627/0001
                         (series from Invoices > Billing details / financial year April-March,
                         changes by itself / count, restarts each year). Old numbers such as
                         BF/INV/00002 stay as they are.
                         The website works without it; the extras stay off and invoices
                         keep the old BF/INV/ numbering until it is run.

Roles: your admin's roles, plus customer, partner and partner_applicant.
Onboarding steps: see docs/ONBOARDING-GUIDE.md
Do NOT run 6-STEP2-DELETE-EVERYTHING again - it deletes data.

Everything below is the older release note.

BOROFIRST — RELEASE PACKAGE
============================

STATUS (24 Nov 2026)
--------------------
  Website (STEP 2): ALREADY DEPLOYED by Claude to https://borofirst.aflix.co.in/
  Database (STEP 1): NOT yet applied — only you can run it (Claude has no database login).
  Until STEP 1 is done, the new partner / HR screens stay hidden or show
  "Partner registration opens soon"; everything that worked before keeps working.

  ROLLBACK (if ever needed), on the server via SSH:
    cd ~/domains/aflix.co.in/public_html
    mv borofirst borofirst-bad
    mv ~/backups/borofirst-prev-20261124-115147 borofirst     # the original 18-Sep site
  (Also kept: tar backups  ~/backups/borofirst-before-*.tar.gz)

Is folder me 2 cheezein hain. DONO zaroori hain, aur is ORDER me:

  1-RUN-THIS-IN-SUPABASE.sql      (database upgrade)
  2-UPLOAD-THIS-dist.zip          (website files)


STEP 1 — Database upgrade (sirf ek baar)
----------------------------------------
1. Supabase dashboard kholein -> project -> "SQL Editor" -> "New query"
2. File "1-RUN-THIS-IN-SUPABASE.sql" kholein, POORA text copy karke paste karein
3. "Run" dabayein
4. "Success" aana chahiye.
   - Agar likha aaye "already applied"  -> pehle hi lag chuka hai, kuch karna nahi.
   - Agar likha aaye "not at the expected version. Missing: ..." -> kuch change
     nahi hua; mujhe wo message bhej dein.
   Ye file kisi purane data ko delete ya badalti nahi — sirf naye tables/functions
   jodti hai. Ek se zyada baar mat chalayein.

STEP 2 — Website upload
-----------------------
1. "2-UPLOAD-THIS-dist.zip" ko hosting ke public folder (public_html) me upload karke
   Extract karein (zip ke ANDAR ka content seedha public_html me aana chahiye, kisi
   extra folder ke andar nahi).
2. Check karein ki ".htaccess" file wahan hai (hidden file ho sakti hai). Ye zaroori
   hai — iske bina page refresh karne par "404" aayega.
3. Site kholein. Agar purani site dikhe to browser me Ctrl+Shift+R dabayein.

Zip me koi secret key NAHI hai (sirf public "anon" key, jo har Supabase website me hoti hai).


NAYA KYA HAI (aur kahan dikhega)
--------------------------------
Public:
  /partner/register           Partner banne ke liye registration (NSM/ZSM/RSM/BSM ya channel partner)
                              Landing page ka "Become a Partner" button ab yahin aata hai
Partner applicant (login ke baad):
  /onboarding/application     Form, documents upload, fee (agar on ho), agreement sign, progress tracker
Staff:
  /team/partner-onboarding    Verification -> Partner review -> Admin review -> Head Office approval
                              -> Agreement -> Joining -> Activation (Partner ID BP001...)
                              + "Application fee settings" (fee default me BAND hai)
  /hr/recruitment             Manpower request (BSM -> RSM -> NSM -> Head Office), candidates,
                              interview, selection, verification, offer, joining, activation (BE501...)
Leads:
  Lead banate waqt customer ki permission ka checkbox ab zaroori hai.
  Same mobile number dobara aaye to lead par "Possible duplicate" ka nishan lagta hai
  (pehli lead ki ownership/commission attribution wahi rehti hai).
Sidebar:
  PDF ke hisaab se sections me bata gaya: Lead Management, Channel Partners Management,
  Our Team Management, Human Resources Management, Financial Management, Administrations.


JO ABHI NAHI BANA (seedha bata raha hoon)
-----------------------------------------
PDFs me ~150 menu items hain. Ye abhi NAHI bane:
  - Login Management desk (RM login desk, banker coordination, lender login reference,
    PD/FI/RCU tracking, queries & rework)  [PDF 4 steps 7-12]
  - Invoice + accountant/GST flow, disbursement-confirmation email  [PDF 4 steps 16-20]
  - Commission "On Hold / Disputed" + partner dispute raise karna; commission-plan versions
  - Partner / BSM / RSM / NSM KPI dashboards (9 formulas)
  - Masters: Bank, Location, Product, Cross-selling, Bank Employee, Mail Confirmation,
    Payout structure, Legal documents
  - HR: attendance, leave, payroll, performance, training, exit screens
  - Customer Portfolio aur Operations modules ke alag pages
  - Email/SMS/OTP: abhi sirf in-app notification hai (email provider connect nahi hai).
    CIBIL score manually enter hota hai (API connect nahi).
Inme se jo pehle chahiye, bata dein — wahi se agla round shuru hoga.

IMPORTANT — kya TEST NAHI hua
-----------------------------
Naye screens ko maine real browser me LOGIN karke click-through NAHI kiya, kyunki naye
database changes abhi live Supabase par lage hi nahi hain (Step 1 aapko chalana hai).
Step 1 + 2 ke baad ek baar ye zaroor dekh lein:
  1. /partner/register se naya partner banayein -> email confirm -> login -> form bharein -> submit
  2. Admin login se /team/partner-onboarding me wo application dikhe
  3. Head Office (super admin) se final approval -> agreement -> joining -> activate
Jo bhi gadbad dikhe, screenshot ke saath bhej dein.
