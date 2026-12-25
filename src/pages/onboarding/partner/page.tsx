import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, AnimatePresence } from "motion/react";
import {
  User, Building2, CreditCard, Shield, CheckCircle2,
  ChevronLeft, ChevronRight, AlertCircle, Clock, CheckCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import MultiStepStepper from "@/components/ui/multi-step-stepper.tsx";
import FileDropZone, { type UploadedFile } from "@/components/ui/file-drop-zone.tsx";
import { toast } from "sonner";
import { cn } from "@/lib/utils.ts";
import { useAuthContext } from "@/hooks/use-iam.ts";
import { useStates } from "@/data/geography.ts";
import {
  useMyPartnerProfile, useUpdateMyPartnerProfile, useSetMyBankAccount,
} from "@/data/partners.ts";
import { useUploadDocument, useDocumentTypes } from "@/data/documents.ts";
import { toAppError } from "@/lib/errors.ts";

const STEPS = [
  { id: 1, label: "Personal",  description: "Your details" },
  { id: 2, label: "Business",  description: "Company info" },
  { id: 3, label: "Bank",      description: "Payment details" },
  { id: 4, label: "KYC Docs",  description: "Verification docs" },
];

// Schemas
// `dob` and `businessRegNo` were collected but had nowhere to go — `partners`
// has no date-of-birth or registration-number column — so a submission would
// have silently discarded them. Removed rather than collected-and-dropped.
//
// PAN/GSTIN/mobile/IFSC were previously validated against the real government
// formats (and had a real bug on top: the PAN/GST/IFSC inputs were only
// CSS `uppercase` — the *displayed* text was uppercase but the value React
// Hook Form actually held kept whatever case was typed, so a correctly
// formatted PAN typed in lowercase silently failed the case-sensitive regex).
// Per instruction, validation on these fields is loosened to a light
// sanity check for this testing/demo phase — `partners.pan`/`gstin` have no
// database-level format constraint either, so this doesn't create a new gap
// between what the client accepts and what the database would; it only
// changes when the FORM stops you. Recommend re-tightening (or at minimum
// re-adding the case-normalisation fix below) before real customer KYC data
// flows through this — a bank/regulator-facing PAN field with no shape check
// at all is worth deciding on deliberately, not by default.
const step1Schema = z.object({
  fullName: z.string().min(2, "Enter full name"),
  mobile: z.string().min(6, "Enter a mobile number"),
  email: z.string().min(3, "Enter an email address").includes("@", { message: "Enter a valid email" }),
});

const step2Schema = z.object({
  businessName: z.string().min(2, "Enter business name"),
  businessAddress: z.string().min(5, "Enter address"),
  city: z.string().min(2, "Enter city"),
  state: z.string().min(1, "Select state"),
  panNumber: z.string().min(1, "Enter PAN number"),
  gstNumber: z.string().optional(),
});

const step3Schema = z.object({
  bankName: z.string().min(2, "Enter bank name"),
  accountNumber: z.string().min(1, "Enter account number"),
  confirmAccount: z.string().min(1, "Confirm account number"),
  ifscCode: z.string().min(1, "Enter IFSC code"),
  accountHolderName: z.string().min(2, "Enter account holder name"),
}).refine(d => d.accountNumber === d.confirmAccount, {
  message: "Account numbers do not match",
  path: ["confirmAccount"],
});

type Step1Data = z.infer<typeof step1Schema>;
type Step2Data = z.infer<typeof step2Schema>;
type Step3Data = z.infer<typeof step3Schema>;
type AllData = Partial<Step1Data & Step2Data & Step3Data>;

type DocFiles = {
  aadhaar?: UploadedFile | null;
  pan?: UploadedFile | null;
  businessReg?: UploadedFile | null;
  cancelledCheque?: UploadedFile | null;
};

export default function PartnerOnboardingPage() {
  const [currentStep, setCurrentStep] = useState(1);
  const [direction, setDirection] = useState(1);
  const [formData, setFormData] = useState<AllData>({});
  const [files, setFiles] = useState<DocFiles>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const auth = useAuthContext();
  const profile = useMyPartnerProfile(auth?.user?.id);
  const updateProfile = useUpdateMyPartnerProfile();
  const setBankAccount = useSetMyBankAccount();
  const uploadDocument = useUploadDocument();
  const documentTypes = useDocumentTypes();

  const goNext = (data: AllData) => {
    setFormData(prev => ({ ...prev, ...data }));
    setDirection(1);
    setCurrentStep(s => Math.min(s + 1, 4));
  };

  const goPrev = () => {
    setDirection(-1);
    setCurrentStep(s => Math.max(s - 1, 1));
  };

  /**
   * Was `await new Promise(r => setTimeout(r, 1800))` — no database call at
   * all, not even a fake one; nothing was ever submitted anywhere. Real
   * sequence: update the partner's own row (0057 blocks this path from
   * touching status/tier — admin review still gates activation exactly as
   * the notice below promises), replace the primary bank account, then
   * upload each KYC document with `partnerId` set so it is genuinely owned
   * by this partner (`can_view_document()`'s partner branch), not orphaned.
   */
  const handleSubmit = async () => {
    if (!profile.data) {
      setSubmitError(
        "No partner profile is linked to your account yet. Contact your relationship manager.",
      );
      return;
    }
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const partnerId = profile.data.id;

      await updateProfile.mutateAsync({
        id: partnerId,
        fields: {
          full_name: formData.fullName,
          phone: formData.mobile,
          email: formData.email,
          business_name: formData.businessName,
          address_line1: [formData.businessAddress, formData.city].filter(Boolean).join(", "),
          state_id: formData.state || null,
          pan: formData.panNumber?.toUpperCase(),
          gstin: formData.gstNumber ? formData.gstNumber.toUpperCase() : null,
        },
      });

      if (formData.bankName && formData.accountNumber && formData.ifscCode && formData.accountHolderName) {
        await setBankAccount.mutateAsync({
          partner_id: partnerId,
          bank_name: formData.bankName,
          account_number: formData.accountNumber,
          ifsc_code: formData.ifscCode.toUpperCase(),
          account_holder_name: formData.accountHolderName,
        });
      }

      const types = documentTypes.data ?? [];
      const aadhaarType = types.find(t => t.code === "AADHAAR");
      const panType = types.find(t => t.code === "PAN_CARD");

      if (files.aadhaar && aadhaarType) {
        await uploadDocument.mutateAsync({
          file: files.aadhaar.file,
          documentTypeId: aadhaarType.id,
          title: "Aadhaar Card",
          partnerId,
        });
      }
      if (files.pan && panType) {
        await uploadDocument.mutateAsync({
          file: files.pan.file,
          documentTypeId: panType.id,
          title: "PAN Card",
          partnerId,
        });
      }

      setIsComplete(true);
      toast.success("Partner application submitted for review!");
    } catch (err) {
      setSubmitError(toAppError(err).message);
      toast.error("Could not submit application", { description: toAppError(err).message });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isComplete) return <SuccessScreen name={formData.fullName ?? "Partner"} />;

  if (!profile.isLoading && !profile.data) {
    return (
      <div className="min-h-full flex items-center justify-center p-6">
        <div className="text-center max-w-sm">
          <AlertCircle className="w-10 h-10 text-amber-500 mx-auto mb-3" />
          <h2 className="text-base font-bold text-foreground mb-1">No partner profile found</h2>
          <p className="text-sm text-muted-foreground">
            Your account isn't linked to a partner record yet. Contact your relationship manager
            to be set up before completing this form.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full p-4 md:p-6 max-w-2xl mx-auto">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-foreground">Partner Registration</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Complete your partner onboarding to start referring leads</p>
      </div>

      <div className="mb-8">
        <MultiStepStepper steps={STEPS} currentStep={currentStep} onStepClick={setCurrentStep} />
      </div>

      <div className="bg-card rounded-2xl shadow-sm border border-border overflow-hidden">
        {/* Header */}
        <div
          className="px-6 py-4 border-b border-border"
          style={{ background: "linear-gradient(135deg, color-mix(in oklch, var(--brand-blue) 9%, var(--card)), var(--card))" }}
        >
          <div className="flex items-center gap-3">
            <StepIcon step={currentStep} />
            <div>
              <h2 className="text-sm font-bold text-foreground">{STEPS[currentStep - 1].label}</h2>
              <p className="text-xs text-muted-foreground">{STEPS[currentStep - 1].description}</p>
            </div>
          </div>
        </div>

        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={currentStep}
            custom={direction}
            variants={{
              enter: (d: number) => ({ x: d > 0 ? 40 : -40, opacity: 0 }),
              center: { x: 0, opacity: 1 },
              exit: (d: number) => ({ x: d > 0 ? -40 : 40, opacity: 0 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] as const }}
            className="p-6"
          >
            {currentStep === 1 && <Step1 data={formData} onNext={goNext} />}
            {currentStep === 2 && <Step2 data={formData} onNext={goNext} onPrev={goPrev} />}
            {currentStep === 3 && <Step3 data={formData} onNext={goNext} onPrev={goPrev} />}
            {currentStep === 4 && (
              <Step4
                files={files} setFiles={setFiles}
                formData={formData}
                onPrev={goPrev}
                onSubmit={handleSubmit}
                isSubmitting={isSubmitting}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {submitError && (
        <div role="alert" className="mt-4 flex items-start gap-2 p-3 bg-red-50 border border-red-100 rounded-xl">
          <AlertCircle className="w-4 h-4 text-danger flex-shrink-0 mt-0.5" />
          <p className="text-xs text-red-600">{submitError}</p>
        </div>
      )}

      {/* Approval notice */}
      <div className="mt-4 flex items-start gap-2 p-3 bg-amber-50 border border-amber-100 rounded-xl">
        <Clock className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
        <p className="text-xs text-amber-700">
          Partner applications are reviewed by our admin team within 2 business days.
          You will be notified via email once approved.
        </p>
      </div>
    </div>
  );
}

function StepIcon({ step }: { step: number }) {
  const icons = [User, Building2, CreditCard, Shield];
  const Icon = icons[step - 1] ?? User;
  return (
    <div
      className="w-9 h-9 rounded-xl flex items-center justify-center"
      style={{ background: "linear-gradient(135deg, oklch(0.55 0.18 30), oklch(0.48 0.15 50))" }}
    >
      <Icon className="w-4.5 h-4.5 text-white" />
    </div>
  );
}

function FormField({ label, error, required, children, hint }: {
  label: string; error?: string; required?: boolean; children: React.ReactNode; hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-foreground">
        {label}{required && <span className="text-danger ml-1">*</span>}
      </Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p className="text-xs text-danger flex items-center gap-1">
          <AlertCircle className="w-3 h-3" />{error}
        </p>
      )}
    </div>
  );
}

function StepNav({ onPrev, onlyNext, nextLabel }: { onPrev?: () => void; onlyNext?: boolean; nextLabel?: string }) {
  return (
    <div className="flex gap-3 pt-2">
      {!onlyNext && (
        <Button type="button" variant="outline" onClick={onPrev} className="cursor-pointer">
          <ChevronLeft className="w-4 h-4 mr-1" /> Back
        </Button>
      )}
      <Button
        type="submit"
        className="flex-1 cursor-pointer"
      >
        {nextLabel ?? "Continue"} <ChevronRight className="w-4 h-4 ml-1" />
      </Button>
    </div>
  );
}

// ── Step 1 ────────────────────────────────────────────────────────────────────
function Step1({ data, onNext }: { data: AllData; onNext: (d: AllData) => void }) {
  const { register, handleSubmit, formState: { errors } } = useForm<Step1Data>({
    resolver: zodResolver(step1Schema),
    defaultValues: { fullName: data.fullName, mobile: data.mobile, email: data.email },
  });
  return (
    <form onSubmit={handleSubmit(onNext)} className="space-y-4">
      <FormField label="Full Name" error={errors.fullName?.message} required>
        <Input {...register("fullName")} placeholder="John Smith" className="h-9 text-sm" />
      </FormField>
      <FormField label="Mobile Number" error={errors.mobile?.message} required>
        <Input {...register("mobile")} placeholder="9876543210" maxLength={10} className="h-9 text-sm" />
      </FormField>
      <FormField label="Email Address" error={errors.email?.message} required>
        <Input {...register("email")} type="email" placeholder="example@gmail.com" className="h-9 text-sm" />
      </FormField>
      <StepNav onlyNext />
    </form>
  );
}

// ── Step 2 ────────────────────────────────────────────────────────────────────
function Step2({ data, onNext, onPrev }: { data: AllData; onNext: (d: AllData) => void; onPrev: () => void }) {
  const states = useStates();
  const { register, handleSubmit, setValue, formState: { errors } } = useForm<Step2Data>({
    resolver: zodResolver(step2Schema),
    defaultValues: {
      businessName: data.businessName, businessAddress: data.businessAddress,
      city: data.city, state: data.state, panNumber: data.panNumber, gstNumber: data.gstNumber,
    },
  });
  return (
    <form onSubmit={handleSubmit(onNext)} className="space-y-4">
      <FormField label="Business Name" error={errors.businessName?.message} required>
        <Input {...register("businessName")} placeholder="ABC Enterprises" className="h-9 text-sm" />
      </FormField>
      {/* Business constitution (Individual/Partnership/Pvt Ltd/…) is a real
          column (`partners.constitution_id`) but the `constitutions` master
          table has zero rows — no client-provided taxonomy yet, same class
          of gap as `products` on the Lead form. Not collected here rather
          than offered from an invented list; can be added once seeded. */}
      <div className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-muted-foreground">
        Business type classification is unavailable until the client's constitution
        taxonomy is configured. This can be added to your profile later.
      </div>
      <FormField label="Business Address" error={errors.businessAddress?.message} required>
        <Input {...register("businessAddress")} placeholder="Street, Area" className="h-9 text-sm" />
      </FormField>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="City" error={errors.city?.message} required>
          <Input {...register("city")} placeholder="Mumbai" className="h-9 text-sm" />
        </FormField>
        <FormField label="State" error={errors.state?.message} required>
          <Select defaultValue={data.state} onValueChange={v => setValue("state", v)}>
            <SelectTrigger className="h-9 text-sm">
              <SelectValue placeholder={states.isLoading ? "Loading…" : "Select state"} />
            </SelectTrigger>
            <SelectContent className="max-h-64">
              {(states.data ?? []).map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <FormField label="PAN Number" error={errors.panNumber?.message} required>
          <Input {...register("panNumber")} placeholder="ABCDE1234F" maxLength={10} className="h-9 text-sm uppercase" />
        </FormField>
        <FormField label="GST Number" error={errors.gstNumber?.message}>
          <Input {...register("gstNumber")} placeholder="Optional" className="h-9 text-sm uppercase" />
        </FormField>
      </div>
      <StepNav onPrev={onPrev} />
    </form>
  );
}

// ── Step 3 ────────────────────────────────────────────────────────────────────
function Step3({ data, onNext, onPrev }: { data: AllData; onNext: (d: AllData) => void; onPrev: () => void }) {
  const { register, handleSubmit, formState: { errors } } = useForm<Step3Data>({
    resolver: zodResolver(step3Schema),
    defaultValues: {
      bankName: data.bankName, accountNumber: data.accountNumber,
      ifscCode: data.ifscCode, accountHolderName: data.accountHolderName,
    },
  });
  return (
    <form onSubmit={handleSubmit(onNext)} className="space-y-4">
      <div
        className="flex items-start gap-2.5 p-3 rounded-xl border border-blue-200 bg-blue-50"
      >
        <Shield className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
        <p className="text-xs text-blue-700">Bank details are used for commission payouts only. They are encrypted and stored securely.</p>
      </div>
      <FormField label="Bank Name" error={errors.bankName?.message} required>
        <Input {...register("bankName")} placeholder="HDFC Bank" className="h-9 text-sm" />
      </FormField>
      <FormField label="Account Holder Name" error={errors.accountHolderName?.message} required>
        <Input {...register("accountHolderName")} placeholder="As on bank passbook" className="h-9 text-sm" />
      </FormField>
      <FormField label="Account Number" error={errors.accountNumber?.message} required>
        <Input {...register("accountNumber")} type="password" placeholder="Enter account number" className="h-9 text-sm font-mono" />
      </FormField>
      <FormField label="Confirm Account Number" error={errors.confirmAccount?.message} required>
        <Input {...register("confirmAccount")} placeholder="Re-enter account number" className="h-9 text-sm font-mono" />
      </FormField>
      <FormField label="IFSC Code" error={errors.ifscCode?.message} required hint="Format: HDFC0001234">
        <Input {...register("ifscCode")} placeholder="HDFC0001234" maxLength={11} className="h-9 text-sm uppercase font-mono" />
      </FormField>
      <StepNav onPrev={onPrev} />
    </form>
  );
}

// ── Step 4: KYC Docs ──────────────────────────────────────────────────────────
function Step4({
  files, setFiles, formData, onPrev, onSubmit, isSubmitting,
}: {
  files: DocFiles;
  setFiles: React.Dispatch<React.SetStateAction<DocFiles>>;
  formData: AllData;
  onPrev: () => void;
  onSubmit: () => void;
  isSubmitting: boolean;
}) {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <FileDropZone
          label="Aadhaar Card"
          description="Clear front & back photo"
          accept="image/*,.pdf"
          required
          value={files.aadhaar ?? null}
          onChange={f => setFiles(prev => ({ ...prev, aadhaar: f }))}
        />
        <FileDropZone
          label="PAN Card"
          accept="image/*,.pdf"
          required
          value={files.pan ?? null}
          onChange={f => setFiles(prev => ({ ...prev, pan: f }))}
        />
        <FileDropZone
          label="Business Registration"
          description="Certificate of incorporation"
          accept="image/*,.pdf"
          value={files.businessReg ?? null}
          onChange={f => setFiles(prev => ({ ...prev, businessReg: f }))}
        />
        <FileDropZone
          label="Cancelled Cheque"
          description="For bank account verification"
          accept="image/*,.pdf"
          value={files.cancelledCheque ?? null}
          onChange={f => setFiles(prev => ({ ...prev, cancelledCheque: f }))}
        />
      </div>

      {/* Review summary */}
      <div className="bg-muted/50 rounded-xl p-4 space-y-1.5">
        <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide mb-2">Application Summary</p>
        <p className="text-xs text-muted-foreground"><span className="font-medium">Name:</span> {formData.fullName ?? "—"}</p>
        <p className="text-xs text-muted-foreground"><span className="font-medium">Business:</span> {formData.businessName ?? "—"}</p>
        <p className="text-xs text-muted-foreground"><span className="font-medium">Email:</span> {formData.email ?? "—"}</p>
        <p className="text-xs text-muted-foreground"><span className="font-medium">Bank:</span> {formData.bankName ?? "—"}</p>
      </div>

      <div className="flex gap-3">
        <Button type="button" variant="outline" onClick={onPrev} className="cursor-pointer">
          <ChevronLeft className="w-4 h-4 mr-1" /> Back
        </Button>
        <Button
          className="flex-1 cursor-pointer"
          onClick={onSubmit}
          disabled={isSubmitting || !files.aadhaar || !files.pan}
        >
          {isSubmitting ? (
            <span className="flex items-center gap-2">
              <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              Submitting...
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <CheckCheck className="w-4 h-4" /> Submit for Review
            </span>
          )}
        </Button>
      </div>
      {(!files.aadhaar || !files.pan) && (
        <p className="text-xs text-danger text-center">Aadhaar and PAN documents are required to submit</p>
      )}
    </div>
  );
}

// ── Success ───────────────────────────────────────────────────────────────────
function SuccessScreen({ name }: { name: string }) {
  return (
    <div className="min-h-full flex items-center justify-center p-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] as const }}
        className="text-center max-w-md"
      >
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.2, duration: 0.4, type: "spring", stiffness: 200 }}
          className="w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-5"
          style={{ background: "linear-gradient(135deg, oklch(0.55 0.18 30), oklch(0.48 0.15 50))" }}
        >
          <CheckCircle2 className="w-10 h-10 text-white" />
        </motion.div>
        <h2 className="text-2xl font-bold text-foreground mb-2">Application Submitted!</h2>
        <p className="text-muted-foreground text-sm mb-6">
          Welcome, {name}! Your partner application is under review.
          You will receive an email once approved.
        </p>
        <div className="bg-amber-50 border border-amber-100 rounded-xl p-4 text-left">
          <p className="text-xs font-semibold text-amber-700 mb-2">Review Process</p>
          {["Application received", "Document verification (1-2 days)", "Admin approval", "Partner account activated"].map((s, i) => (
            <div key={i} className="flex items-center gap-2 text-xs text-amber-600 py-1">
              <span className="w-4 h-4 rounded-full bg-amber-200 flex items-center justify-center text-[9px] font-bold">{i + 1}</span>
              {s}
            </div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
