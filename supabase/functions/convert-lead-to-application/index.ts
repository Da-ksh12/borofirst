/**
 * convert-lead-to-application — turns a qualified lead into a real loan
 * application, and provisions the customer's portal login in the same step.
 *
 * The database side of this (convert_lead_to_application(), 0063) already
 * creates the customer row and the application, correctly re-checking
 * applications.create + scope itself — that part runs as the CALLER
 * (userClient), not service_role, so RLS/permission checks are the real
 * ones, not this function's opinion of them.
 *
 * What the database function structurally CANNOT do is mint an Auth
 * identity — that needs the Admin API, service_role only. Without this,
 * every converted lead left `customers.user_id` null forever: a real file
 * with no way for the customer who owns it to ever log in and see it. This
 * function does the conversion, then — if the resulting customer has no
 * login yet — invites one, exactly like admin-create-user/-partner.
 *
 * Deploy:  supabase functions deploy convert-lead-to-application
 */
import { withAuthorization } from "../_shared/authorize.ts";
import { ok, fail } from "../_shared/response.ts";
import { serviceClient, userClient } from "../_shared/supabase.ts";

type Body = {
  leadId: string;
  productId: string;
  lenderId?: string;
  /** Used only if the lead itself has no email on file. */
  customerEmail?: string;
};

Deno.serve(
  withAuthorization({ permissions: ["applications.create"] }, async (req, caller) => {
    if (req.method !== "POST") {
      return fail(req, "VALIDATION", "POST required.");
    }

    let body: Body;
    try {
      body = await req.json();
    } catch {
      return fail(req, "VALIDATION", "Invalid JSON body.");
    }

    if (!body.leadId || !body.productId) {
      return fail(req, "VALIDATION", "leadId and productId are required.");
    }

    // Runs as the CALLER — convert_lead_to_application() re-checks
    // applications.create + can_access_case() itself against auth.uid(),
    // so this must carry the real caller's session, not service_role.
    const { data: applicationId, error: convertError } = await userClient(req).rpc(
      "convert_lead_to_application",
      {
        p_lead_id: body.leadId,
        p_product_id: body.productId,
        p_lender_id: body.lenderId ?? null,
      },
    );

    if (convertError) {
      return fail(req, "CONFLICT", convertError.message);
    }

    const db = serviceClient();

    const { data: application } = await db
      .from("applications")
      .select("application_number, customer_id")
      .eq("id", applicationId)
      .maybeSingle();

    if (!application) {
      // The conversion itself succeeded; this would only happen if something
      // deleted the row in the instant between insert and this read.
      return ok(req, { applicationId, customerCredentialsCreated: false }, 201);
    }

    const { data: customer } = await db
      .from("customers")
      .select("id, user_id, email, first_name, last_name, phone")
      .eq("id", application.customer_id)
      .maybeSingle();

    let customerCredentialsCreated = false;
    let customerEmailUsed: string | null = null;

    if (customer && !customer.user_id) {
      const email = (customer.email || body.customerEmail || "").trim().toLowerCase();

      if (email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        const { data: emailClash } = await db
          .from("users").select("id").eq("email", email).maybeSingle();

        if (!emailClash) {
          const primaryOrigin = (Deno.env.get("PUBLIC_APP_ORIGINS") ?? "")
            .split(",")[0]?.trim();
          const { data: authUser, error: authError } =
            await db.auth.admin.inviteUserByEmail(email, {
              redirectTo: primaryOrigin ? `${primaryOrigin}/auth/callback` : undefined,
            });

          if (!authError && authUser.user) {
            const { data: newUser, error: userError } = await db
              .from("users")
              .insert({
                auth_user_id: authUser.user.id,
                principal_type: "customer",
                full_name: `${customer.first_name} ${customer.last_name ?? ""}`.trim(),
                email,
                phone: customer.phone,
                status: "pending_activation",
                must_change_password: true,
                created_by: caller.appUserId,
              })
              .select("id")
              .single();

            if (!userError && newUser) {
              const { error: linkError } = await db
                .from("customers")
                .update({ user_id: newUser.id, email })
                .eq("id", customer.id);

              if (!linkError) {
                const { data: company } = await db
                  .from("companies").select("id").order("created_at").limit(1).maybeSingle();
                const { data: role } = company
                  ? await db.from("roles").select("id")
                      .eq("company_id", company.id).eq("code", "customer").maybeSingle()
                  : { data: null };

                if (role) {
                  await db.from("user_roles").insert({
                    user_id: newUser.id, role_id: role.id, assigned_by: caller.appUserId,
                  });
                }
                customerCredentialsCreated = true;
                customerEmailUsed = email;
              }
            } else if (authUser.user?.id) {
              // Roll back the orphaned identity — same discipline as
              // admin-create-user/-partner.
              await db.auth.admin.deleteUser(authUser.user.id);
            }
          }
          // A failed invite (e.g. the email-sender issue) does not fail the
          // whole conversion — the application is real either way; the
          // customer just doesn't have portal access until this is retried.
        }
      }
    }

    return ok(req, {
      applicationId,
      applicationNumber: application.application_number,
      customerCredentialsCreated,
      customerEmailUsed,
    }, 201);
  }),
);
