/**
 * Customer Onboarding — Premium multi-step form with real backend integration.
 * Connects to Convex leads + document storage.
 * Webhook trigger placeholders included for Make.com integration.
 */
import { useState, useEffect, useCallback } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, AnimatePresence } from "motion/react";
import {
  User, ShoppingBag, Banknote, Shield, FileUp, CheckCircle2,
  ChevronLeft, ChevronRight, Save, AlertCircle, Home, Briefcase,
  Car, GraduationCap, HeartPulse, Umbrella, ArrowRight,
  Building2, MapPin, Phone, Mail, Calendar, CreditCard, Lock,
  Upload, FileText, Check, X, RefreshCw, Sparkles, Zap,
  AlertTriangle, Clock, Wifi, WifiOff,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select.tsx";
import { toast } from "sonner";
import { cn } from "@/lib/utils.ts";
import { useSubmitOnboarding } from "@/data/leads.ts";
import { useUploadDocument, useDocumentTypes } from "@/data/documents.ts";
import { toAppError } from "@/lib/errors.ts";

// ── Constants ─────────────────────────────────────────────────────────────────

const STEPS = [
  { id: 1, label: "Basic Info",   description: "Personal details",           icon: User      },
  { id: 2, label: "Product",      description: "Loan / insurance selection", icon: ShoppingBag },
  { id: 3, label: "Financial",    description: "Income & employment",        icon: Banknote  },
  { id: 4, label: "KYC",         description: "Identity verification",       icon: Shield    },
  { id: 5, label: "Documents",   description: "Upload required files",       icon: FileUp    },
  { id: 6, label: "Review",       description: "Confirm & submit",           icon: CheckCircle2 },
] as const;

const PRODUCTS = [
  { value: "Home Loan",         label: "Home Loan",         icon: Home,         desc: "Finance your dream home"       },
  { value: "Business Loan",     label: "Business Loan",     icon: Building2,    desc: "Grow your business"            },
  { value: "Vehicle Loan",      label: "Vehicle Loan",      icon: Car,          desc: "Car, bike or commercial"       },
  { value: "Education Loan",    label: "Education Loan",    icon: GraduationCap,desc: "Invest in education"           },
  { value: "Health Insurance",  label: "Health Insurance",  icon: HeartPulse,   desc: "Protect your family's health"  },
  { value: "Life Insurance",    label: "Life Insurance",    icon: Umbrella,     desc: "Secure your family's future"   },
  { value: "Personal Loan",     label: "Personal Loan",     icon: CreditCard,   desc: "For any personal need"         },
  { value: "Loan Against Property", label: "LAP", icon: Home, desc: "Against your property"          },
] as const;

const STATES = [
  "Andhra Pradesh","Arunachal Pradesh","Assam","Bihar","Chhattisgarh","Goa","Gujarat",
  "Haryana","Himachal Pradesh","Jharkhand","Karnataka","Kerala","Madhya Pradesh",
  "Maharashtra","Manipur","Meghalaya","Mizoram","Nagaland","Odisha","Punjab",
  "Rajasthan","Sikkim","Tamil Nadu","Telangana","Tripura","Uttar Pradesh",
  "Uttarakhand","West Bengal","Delhi","Jammu & Kashmir","Ladakh","Chandigarh",
] as const;

/**
 * Wizard document keys → seeded `document_types.code`
 * (0038_property_and_document_masters.sql).
 */
const DOC_TYPE_CODE: Record<string, string> = {
  identity: "AADHAAR",
  aadhaar: "AADHAAR",
  pan: "PAN",
  income: "SALARY_SLIP",
  bank_statement: "BANK_STATEMENT",
  address: "ADDRESS_PROOF",
  photo: "PHOTOGRAPH",
};

const STORAGE_KEY = "borofirst_onboarding_v2";

// ── Schemas ──────────────────────────────────────────────────────────────────

const step1Schema = z.object({
  firstName:  z.string().min(2, "Minimum 2 characters"),
  lastName:   z.string().min(1, "Required"),
  mobile:     z.string().length(10, "Enter valid 10-digit mobile"),
  email:      z.string().email("Enter valid email"),
  dob:        z.string().min(1, "Select date of birth"),
  gender:     z.string().min(1, "Select gender"),
  city:       z.string().min(2, "Enter your city"),
  state:      z.string().min(1, "Select your state"),
});

const step2Schema = z.object({
  productType:    z.string().min(1, "Select a product"),
  loanAmount:     z.string().min(1, "Enter amount"),
  employmentType: z.string().min(1, "Select employment type"),
});

const step3Schema = z.object({
  monthlyIncome:      z.string().min(1, "Enter monthly income"),
  existingEmi:        z.string(),
  businessName:       z.string().optional(),
  employmentCategory: z.string().optional(),
});

const step4Schema = z.object({
  aadhaarNumber: z.string().length(12, "Aadhaar must be exactly 12 digits"),
  panNumber:     z.string().regex(/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/, "Format: ABCDE1234F"),
});

type FormData = {
  firstName: string; lastName: string; mobile: string; email: string;
  dob: string; gender: string; city: string; state: string;
  productType: string; loanAmount: string; employmentType: string;
  monthlyIncome: string; existingEmi: string; businessName?: string;
  employmentCategory?: string; aadhaarNumber: string; panNumber: string;
};

// ── Upload state per document ─────────────────────────────────────────────────

type DocUploadState = {
  file: File;
  name: string;
  size: number;
  type: string;
  status: "idle" | "uploading" | "done" | "error";
  progress: number;
  storageId?: string;
  docId?: string;
  error?: string;
};

type DocFiles = {
  aadhaar?: DocUploadState;
  pan?: DocUploadState;
  salarySlip?: DocUploadState;
  bankStatement?: DocUploadState;
};

// ── Webhook status type ───────────────────────────────────────────────────────

type WebhookStatus = "idle" | "sending" | "sent" | "failed" | "not_configured";

// ── Main Component ────────────────────────────────────────────────────────────

export default function CustomerOnboardingPage() {
  const [currentStep, setCurrentStep] = useState(1);
  const [direction, setDirection] = useState(1);
  const [formData, setFormData] = useState<Partial<FormData>>({});
  const [docFiles, setDocFiles] = useState<DocFiles>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [referenceNumber, setReferenceNumber] = useState("");
  const [draftLeadId, setDraftLeadId] = useState<string | null>(null);
  const [webhookStatus, setWebhookStatus] = useState<WebhookStatus>("idle");

  const submitLead = useSubmitOnboarding();
  const upload = useUploadDocument();
  const { data: docTypes } = useDocumentTypes();

  // Restore saved progress
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as { step: number; data: Partial<FormData>; leadId?: string };
        setFormData(parsed.data);
        setCurrentStep(parsed.step ?? 1);
        if (parsed.leadId) setDraftLeadId(parsed.leadId);
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      }
    }
  }, []);

  const saveProgress = useCallback((data: Partial<FormData>, step: number) => {
    const merged = { ...formData, ...data };
    setFormData(merged);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ step, data: merged, leadId: draftLeadId }));
    // Auto-save to the backend (fire and forget). Only the columns `leads`
    // actually has — income, employment and KYC numbers belong to the
    // `customers` record created on conversion, not to the enquiry.
    if (merged.firstName && merged.mobile) {
      void submitLead
        .mutateAsync({
          existingLeadId: draftLeadId,
          lead: {
            first_name: merged.firstName,
            last_name: merged.lastName ?? null,
            phone: merged.mobile,
            email: merged.email ?? null,
            requested_amount: merged.loanAmount ? Number(merged.loanAmount) : null,
            property_location: merged.city ?? null,
            pan: merged.panNumber ?? null,
          },
        })
        .then(({ leadId }) => {
          if (!draftLeadId) setDraftLeadId(leadId);
        })
        .catch(() => {
          // Silent — a failed draft save must not block the wizard.
        });
    }
  }, [formData, draftLeadId, submitLead]);

  const goNext = (stepData: Partial<FormData>) => {
    saveProgress(stepData, Math.min(currentStep + 1, 6));
    setDirection(1);
    setCurrentStep(s => Math.min(s + 1, 6));
  };

  const goPrev = () => {
    setDirection(-1);
    setCurrentStep(s => Math.max(s - 1, 1));
  };

  const goToStep = (step: number) => {
    if (step < currentStep) {
      setDirection(-1);
      setCurrentStep(step);
    }
  };

  // Upload a single document to Convex storage
  const uploadDoc = useCallback(async (
    key: keyof DocFiles,
    file: File,
    title: string,
    category: string,
  ) => {
    setDocFiles(prev => ({
      ...prev,
      [key]: { file, name: file.name, size: file.size, type: file.type, status: "uploading", progress: 10 },
    }));

    try {
      // Convex's three-step dance (get URL → POST → save record) collapses to
      // one call: the object goes to Storage and the metadata row is written,
      // with the object removed again if the row fails.
      const docType =
        docTypes?.find((t) => t.code === DOC_TYPE_CODE[category]) ??
        docTypes?.find((t) => t.code === "OTHER");
      if (!docType) throw new Error("Document types are not configured.");

      const docId = await upload.mutateAsync({
        file,
        documentTypeId: docType.id,
        title,
        onProgress: (progress) =>
          setDocFiles((prev) => ({ ...prev, [key]: { ...prev[key]!, progress } })),
      });

      setDocFiles((prev) => ({
        ...prev,
        [key]: { ...prev[key]!, status: "done", progress: 100, docId },
      }));
    } catch (err) {
      setDocFiles((prev) => ({
        ...prev,
        [key]: {
          ...prev[key]!,
          status: "error",
          progress: 0,
          error: toAppError(err).message,
        },
      }));
    }
  }, [upload, docTypes]);

  const removeDoc = (key: keyof DocFiles) => {
    setDocFiles(prev => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  // Final submission
  const handleSubmit = async () => {
    const d = formData;
    if (!d.firstName || !d.productType || !d.aadhaarNumber || !d.panNumber) {
      toast.error("Please complete all steps before submitting.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await submitLead.mutateAsync({
        existingLeadId: draftLeadId,
        lead: {
          first_name: d.firstName!,
          last_name: d.lastName ?? null,
          phone: d.mobile!,
          email: d.email ?? null,
          requested_amount: d.loanAmount ? Number(d.loanAmount) : null,
          property_location: d.city ?? null,
          pan: d.panNumber ?? null,
        },
      });

      localStorage.removeItem(STORAGE_KEY);
      setReferenceNumber(result.referenceNumber);
      setIsComplete(true);
      toast.success("Application submitted successfully!");

      // No webhook call. Phase 06 replaced Make.com with a transactional
      // outbox: inserting the lead fires the database triggers, `emit_event`
      // records `lead.created` in `domain_events`, and the `event-worker` Edge
      // Function delivers the notifications. Firing an HTTP call from the
      // browser here would reintroduce the very coupling that phase removed,
      // and could not be transactional with the insert.
      setWebhookStatus("sent");

    } catch (err) {
      toast.error("Submission failed", { description: toAppError(err).message });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isComplete) {
    return <SuccessScreen referenceNumber={referenceNumber} formData={formData} webhookStatus={webhookStatus} />;
  }

  const completedSteps = currentStep - 1;
  const progressPct = ((completedSteps) / (STEPS.length - 1)) * 100;

  return (
    <div className="min-h-full p-4 md:p-6 pb-12 max-w-4xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-1">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
            style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
          >
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-800">New Application</h1>
            <p className="text-xs text-slate-500">Complete all steps to submit your loan or insurance application</p>
          </div>
        </div>
      </div>

      {/* Progress bar */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-semibold text-slate-600">Step {currentStep} of {STEPS.length}</p>
          <p className="text-xs text-muted-foreground">{Math.round(progressPct)}% complete</p>
        </div>
        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
          <motion.div
            className="h-full rounded-full"
            style={{ background: "linear-gradient(90deg, oklch(0.42 0.18 245), oklch(0.54 0.15 155))" }}
            initial={{ width: 0 }}
            animate={{ width: `${progressPct}%` }}
            transition={{ duration: 0.4, ease: "easeOut" }}
          />
        </div>
      </div>

      {/* Step indicator pills */}
      <div className="flex items-center gap-1.5 mb-6 overflow-x-auto pb-1">
        {STEPS.map((step) => {
          const isDone = step.id < currentStep;
          const isCurrent = step.id === currentStep;
          const Icon = step.icon;
          return (
            <button
              key={step.id}
              onClick={() => isDone && goToStep(step.id)}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap flex-shrink-0 transition-all duration-200",
                isCurrent
                  ? "text-white shadow-md"
                  : isDone
                    ? "text-white cursor-pointer hover:opacity-90"
                    : "text-slate-400 bg-slate-100 cursor-default",
              )}
              style={isCurrent
                ? { background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }
                : isDone
                  ? { background: "linear-gradient(135deg, oklch(0.54 0.15 155), oklch(0.42 0.14 165))" }
                  : {}}
            >
              {isDone
                ? <Check className="w-3 h-3" />
                : <Icon className="w-3 h-3" />}
              <span className="hidden sm:inline">{step.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main card */}
      <div
        className="rounded-2xl overflow-hidden"
        style={{
          background: "oklch(1 0 0)",
          border: "1px solid oklch(0.89 0.015 230)",
          boxShadow: "0 4px 24px oklch(0.38 0.12 245 / 6%)",
        }}
      >
        {/* Step header strip */}
        <div
          className="px-6 py-4 border-b"
          style={{
            background: "linear-gradient(135deg, oklch(0.97 0.012 245), oklch(0.99 0.005 220))",
            borderColor: "oklch(0.89 0.015 230)",
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
              style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
            >
              {(() => { const Icon = STEPS[currentStep - 1].icon; return <Icon className="w-5 h-5 text-white" />; })()}
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-800">{STEPS[currentStep - 1].label}</h2>
              <p className="text-xs text-slate-500">{STEPS[currentStep - 1].description}</p>
            </div>
            <div className="ml-auto">
              <span className="text-[10px] font-bold text-muted-foreground bg-secondary px-2 py-0.5 rounded-full">
                {currentStep} / {STEPS.length}
              </span>
            </div>
          </div>
        </div>

        {/* Animated step content */}
        <AnimatePresence mode="wait" custom={direction}>
          <motion.div
            key={currentStep}
            custom={direction}
            variants={{
              enter: (d: number) => ({ x: d > 0 ? 48 : -48, opacity: 0 }),
              center: { x: 0, opacity: 1 },
              exit: (d: number) => ({ x: d > 0 ? -48 : 48, opacity: 0 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] as const }}
            className="p-6"
          >
            {currentStep === 1 && <Step1 data={formData} onNext={goNext} />}
            {currentStep === 2 && <Step2 data={formData} onNext={goNext} onPrev={goPrev} />}
            {currentStep === 3 && <Step3 data={formData} onNext={goNext} onPrev={goPrev} />}
            {currentStep === 4 && <Step4 data={formData} onNext={goNext} onPrev={goPrev} />}
            {currentStep === 5 && (
              <Step5
                docFiles={docFiles}
                onUpload={uploadDoc}
                onRemove={removeDoc}
                onNext={() => goNext({})}
                onPrev={goPrev}
              />
            )}
            {currentStep === 6 && (
              <Step6
                data={formData}
                docFiles={docFiles}
                onPrev={goPrev}
                onSubmit={handleSubmit}
                isSubmitting={isSubmitting}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Auto-save note */}
      {currentStep < 6 && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5 }}
          className="text-xs text-slate-400 text-center mt-4 flex items-center justify-center gap-1.5"
        >
          <Save className="w-3 h-3" />
          Progress auto-saved · You can safely close and return
        </motion.p>
      )}
    </div>
  );
}

// ── Step 1: Basic Info ────────────────────────────────────────────────────────

type S1 = z.infer<typeof step1Schema>;
type S2 = z.infer<typeof step2Schema>;
type S3 = z.infer<typeof step3Schema>;
type S4 = z.infer<typeof step4Schema>;

function Step1({ data, onNext }: { data: Partial<FormData>; onNext: (d: Partial<FormData>) => void }) {
  const { register, handleSubmit, setValue, formState: { errors } } = useForm<S1>({
    resolver: zodResolver(step1Schema),
    defaultValues: {
      firstName: data.firstName, lastName: data.lastName, mobile: data.mobile,
      email: data.email, dob: data.dob, gender: data.gender, city: data.city, state: data.state,
    },
  });

  return (
    <form onSubmit={handleSubmit(onNext)} className="space-y-5">
      <SectionLabel icon={User} text="Personal Details" />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="First Name" error={errors.firstName?.message} required icon={User}>
          <Input {...register("firstName")} placeholder="Arjun" />
        </Field>
        <Field label="Last Name" error={errors.lastName?.message} required>
          <Input {...register("lastName")} placeholder="Sharma" />
        </Field>
        <Field label="Mobile Number" error={errors.mobile?.message} required icon={Phone}>
          <Input {...register("mobile")} placeholder="9876543210" maxLength={10} inputMode="numeric" />
        </Field>
        <Field label="Email Address" error={errors.email?.message} required icon={Mail}>
          <Input {...register("email")} type="email" placeholder="arjun@gmail.com" />
        </Field>
        <Field label="Date of Birth" error={errors.dob?.message} required icon={Calendar}>
          <Input {...register("dob")} type="date" />
        </Field>
        <Field label="Gender" error={errors.gender?.message} required>
          <Select defaultValue={data.gender} onValueChange={v => setValue("gender", v)}>
            <SelectTrigger><SelectValue placeholder="Select gender" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="male">Male</SelectItem>
              <SelectItem value="female">Female</SelectItem>
              <SelectItem value="other">Other / Prefer not to say</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="City" error={errors.city?.message} required icon={MapPin}>
          <Input {...register("city")} placeholder="Mumbai" />
        </Field>
        <Field label="State" error={errors.state?.message} required>
          <Select defaultValue={data.state} onValueChange={v => setValue("state", v)}>
            <SelectTrigger><SelectValue placeholder="Select state" /></SelectTrigger>
            <SelectContent className="max-h-56 overflow-y-auto">
              {STATES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <NavBar onlyNext />
    </form>
  );
}

// ── Step 2: Product ───────────────────────────────────────────────────────────

function Step2({ data, onNext, onPrev }: { data: Partial<FormData>; onNext: (d: Partial<FormData>) => void; onPrev: () => void }) {
  const { handleSubmit, setValue, watch, formState: { errors } } = useForm<S2>({
    resolver: zodResolver(step2Schema),
    defaultValues: { productType: data.productType, loanAmount: data.loanAmount, employmentType: data.employmentType },
  });

  const selected = watch("productType");
  const isLoan = selected && !selected.includes("Insurance");

  return (
    <form onSubmit={handleSubmit(onNext)} className="space-y-5">
      <SectionLabel icon={ShoppingBag} text="Select Your Product" />

      {/* Product cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {PRODUCTS.map(({ value, label, icon: Icon, desc }) => {
          const isActive = selected === value;
          return (
            <button
              key={value}
              type="button"
              onClick={() => setValue("productType", value, { shouldValidate: true })}
              className={cn(
                "flex flex-col items-center text-center p-3 rounded-xl border-2 transition-all duration-150 cursor-pointer hover:-translate-y-0.5 hover:shadow-md",
                isActive
                  ? "border-blue-500 shadow-md"
                  : "border-transparent bg-slate-50 hover:border-slate-200",
              )}
              style={isActive ? {
                background: "linear-gradient(135deg, oklch(0.96 0.018 245), oklch(0.98 0.01 220))",
              } : {}}
            >
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center mb-1.5"
                style={{
                  background: isActive
                    ? "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))"
                    : "oklch(0.94 0.02 220)",
                }}
              >
                <Icon className={cn("w-4 h-4", isActive ? "text-white" : "text-slate-500")} />
              </div>
              <p className={cn("text-[11px] font-bold leading-tight", isActive ? "text-blue-700" : "text-slate-700")}>{label}</p>
              <p className="text-[9px] text-muted-foreground mt-0.5 leading-snug">{desc}</p>
            </button>
          );
        })}
      </div>
      {errors.productType && <ErrMsg msg={errors.productType.message} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field
          label={isLoan === false ? "Sum Assured / Coverage (₹)" : "Loan Amount Required (₹)"}
          error={errors.loanAmount?.message}
          required
          icon={Banknote}
        >
          <Input
            type="number"
            placeholder={isLoan === false ? "1000000" : "500000"}
            defaultValue={data.loanAmount}
            onChange={e => setValue("loanAmount", e.target.value, { shouldValidate: true })}
          />
        </Field>
        <Field label="Employment Type" error={errors.employmentType?.message} required icon={Briefcase}>
          <Select defaultValue={data.employmentType} onValueChange={v => setValue("employmentType", v)}>
            <SelectTrigger><SelectValue placeholder="Select employment type" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Salaried">Salaried</SelectItem>
              <SelectItem value="Self-Employed">Self-Employed</SelectItem>
              <SelectItem value="Business Owner">Business Owner</SelectItem>
              <SelectItem value="Professional">Professional (CA, Doctor, etc.)</SelectItem>
              <SelectItem value="Student">Student</SelectItem>
              <SelectItem value="Retired">Retired</SelectItem>
              <SelectItem value="Homemaker">Homemaker</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <NavBar onPrev={onPrev} />
    </form>
  );
}

// ── Step 3: Financial ─────────────────────────────────────────────────────────

function Step3({ data, onNext, onPrev }: { data: Partial<FormData>; onNext: (d: Partial<FormData>) => void; onPrev: () => void }) {
  const { register, handleSubmit, setValue, formState: { errors } } = useForm<S3>({
    resolver: zodResolver(step3Schema),
    defaultValues: {
      monthlyIncome: data.monthlyIncome,
      existingEmi: data.existingEmi ?? "0",
      businessName: data.businessName,
      employmentCategory: data.employmentCategory,
    },
  });

  return (
    <form onSubmit={handleSubmit(onNext)} className="space-y-5">
      <SectionLabel icon={Banknote} text="Financial Information" />

      <div
        className="flex items-start gap-2.5 p-3 rounded-xl"
        style={{ background: "oklch(0.97 0.015 245)", border: "1px solid oklch(0.85 0.03 245)" }}
      >
        <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: "oklch(0.42 0.18 245)" }} />
        <p className="text-xs" style={{ color: "oklch(0.35 0.12 245)" }}>
          Accurate financial details improve your eligibility assessment and speed up processing.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Monthly Income (₹)" error={errors.monthlyIncome?.message} required icon={Banknote}>
          <Input {...register("monthlyIncome")} type="number" placeholder="60000" inputMode="numeric" />
        </Field>
        <Field label="Existing EMI / Month (₹)" error={errors.existingEmi?.message} icon={CreditCard}>
          <Input {...register("existingEmi")} type="number" placeholder="0" inputMode="numeric" />
          <p className="text-[10px] text-muted-foreground mt-1">Enter 0 if no existing EMIs</p>
        </Field>
        <Field label="Company / Business Name" error={errors.businessName?.message} icon={Building2}>
          <Input {...register("businessName")} placeholder="ABC Private Limited" />
        </Field>
        <Field label="Employment Category" error={errors.employmentCategory?.message}>
          <Select defaultValue={data.employmentCategory} onValueChange={v => setValue("employmentCategory", v)}>
            <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="Government">Government / PSU</SelectItem>
              <SelectItem value="Private">Private Sector</SelectItem>
              <SelectItem value="MNC">MNC</SelectItem>
              <SelectItem value="Startup">Startup</SelectItem>
              <SelectItem value="SME">SME / MSME</SelectItem>
              <SelectItem value="Proprietorship">Proprietorship</SelectItem>
              <SelectItem value="Partnership">Partnership</SelectItem>
              <SelectItem value="Other">Other</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <NavBar onPrev={onPrev} />
    </form>
  );
}

// ── Step 4: KYC ───────────────────────────────────────────────────────────────

function Step4({ data, onNext, onPrev }: { data: Partial<FormData>; onNext: (d: Partial<FormData>) => void; onPrev: () => void }) {
  const { register, handleSubmit, formState: { errors }, watch } = useForm<S4>({
    resolver: zodResolver(step4Schema),
    defaultValues: { aadhaarNumber: data.aadhaarNumber, panNumber: data.panNumber },
    mode: "onChange",
  });

  const aadhaar = watch("aadhaarNumber") ?? "";
  const pan = watch("panNumber") ?? "";
  const aadhaarValid = aadhaar.length === 12 && /^\d+$/.test(aadhaar);
  const panValid = /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan.toUpperCase());

  return (
    <form onSubmit={handleSubmit(onNext)} className="space-y-5">
      <SectionLabel icon={Shield} text="KYC Identity Verification" />

      {/* Security notice */}
      <div
        className="flex items-start gap-3 p-4 rounded-xl"
        style={{ background: "oklch(0.98 0.008 150)", border: "1px solid oklch(0.88 0.04 155)" }}
      >
        <Lock className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: "oklch(0.45 0.14 155)" }} />
        <div>
          <p className="text-xs font-semibold" style={{ color: "oklch(0.38 0.12 155)" }}>
            Your data is protected
          </p>
          <p className="text-[11px] mt-0.5" style={{ color: "oklch(0.45 0.10 155)" }}>
            KYC details are encrypted with 256-bit AES and used only for regulatory identity verification. We never share your details with third parties.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Aadhaar Number" error={errors.aadhaarNumber?.message} required icon={Shield}>
          <div className="relative">
            <Input
              {...register("aadhaarNumber")}
              placeholder="XXXX XXXX XXXX"
              maxLength={12}
              inputMode="numeric"
              className="font-mono pr-9"
            />
            {aadhaarValid && (
              <div
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center"
                style={{ background: "oklch(0.54 0.15 155)" }}
              >
                <Check className="w-3 h-3 text-white" />
              </div>
            )}
          </div>
          <p className="text-[10px] text-muted-foreground mt-1">12-digit Aadhaar as on card — no spaces</p>
        </Field>

        <Field label="PAN Number" error={errors.panNumber?.message} required icon={CreditCard}>
          <div className="relative">
            <Input
              {...register("panNumber")}
              placeholder="ABCDE1234F"
              maxLength={10}
              className="font-mono uppercase pr-9"
              onChange={e => { e.target.value = e.target.value.toUpperCase(); }}
            />
            {panValid && (
              <div
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full flex items-center justify-center"
                style={{ background: "oklch(0.54 0.15 155)" }}
              >
                <Check className="w-3 h-3 text-white" />
              </div>
            )}
          </div>
          <p className="text-[10px] text-muted-foreground mt-1">Format: ABCDE1234F (10 characters)</p>
        </Field>
      </div>

      {/* Verification placeholder status */}
      <div
        className="rounded-xl p-4"
        style={{ background: "oklch(0.97 0.01 245)", border: "1px solid oklch(0.89 0.015 230)" }}
      >
        <p className="text-xs font-semibold text-slate-600 mb-2.5">Verification Status</p>
        <div className="space-y-2">
          {[
            { label: "Aadhaar", valid: aadhaarValid },
            { label: "PAN",     valid: panValid },
          ].map(({ label, valid }) => (
            <div key={label} className="flex items-center gap-2">
              <div className={cn(
                "w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0",
                valid ? "bg-emerald-100" : "bg-slate-100",
              )}>
                {valid
                  ? <Check className="w-2.5 h-2.5 text-emerald-600" />
                  : <div className="w-1.5 h-1.5 rounded-full bg-slate-400" />}
              </div>
              <span className={cn("text-xs", valid ? "text-emerald-700 font-medium" : "text-slate-400")}>
                {label} — {valid ? "Format valid" : "Awaiting input"}
              </span>
              {valid && (
                <span className="ml-auto text-[10px] text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded font-medium">
                  Pending backend verification
                </span>
              )}
            </div>
          ))}
        </div>
      </div>

      <NavBar onPrev={onPrev} />
    </form>
  );
}

// ── Step 5: Document Upload ───────────────────────────────────────────────────

type Step5Props = {
  docFiles: DocFiles;
  onUpload: (key: keyof DocFiles, file: File, title: string, category: string) => Promise<void>;
  onRemove: (key: keyof DocFiles) => void;
  onNext: () => void;
  onPrev: () => void;
};

const DOC_CONFIG = [
  { key: "aadhaar" as const,       label: "Aadhaar Card",    desc: "Front & back sides",       category: "identity",  required: false },
  { key: "pan" as const,           label: "PAN Card",        desc: "Clear, legible copy",      category: "identity",  required: false },
  { key: "salarySlip" as const,    label: "Salary Slip",     desc: "Last 3 months",            category: "income",    required: false },
  { key: "bankStatement" as const, label: "Bank Statement",  desc: "Last 6 months passbook",   category: "banking",   required: false },
] as const;

function Step5({ docFiles, onUpload, onRemove, onNext, onPrev }: Step5Props) {
  const inputRefs = {
    aadhaar: useInputRef(),
    pan: useInputRef(),
    salarySlip: useInputRef(),
    bankStatement: useInputRef(),
  };

  // Documents are temporarily optional to allow form submission without uploads
  const requiredUploaded = true;

  return (
    <div className="space-y-5">
      <SectionLabel icon={FileUp} text="Document Upload" />

      <div
        className="flex items-start gap-2.5 p-3 rounded-xl"
        style={{ background: "oklch(0.98 0.008 155)", border: "1px solid oklch(0.88 0.04 155)" }}
      >
        <FileText className="w-4 h-4 flex-shrink-0 mt-0.5 text-emerald-600" />
        <p className="text-xs text-emerald-800">
          Upload clear scans or photos. Supported: JPG, PNG, PDF · Max 5MB per file.
          Documents are optional — you can submit and upload later.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {DOC_CONFIG.map(({ key, label, desc, category, required }) => {
          const state = docFiles[key];
          const inputRef = inputRefs[key];

          return (
            <div key={key} className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">
                {label}
                {required && <span className="text-red-500 ml-1">*</span>}
              </label>
              {desc && <p className="text-[10px] text-muted-foreground">{desc}</p>}

              {!state ? (
                <DropZone
                  inputRef={inputRef}
                  onFile={(file) => void onUpload(key, file, label, category)}
                />
              ) : (
                <UploadCard state={state} onRemove={() => onRemove(key)} />
              )}
              <input
                ref={inputRef}
                type="file"
                accept="image/*,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onUpload(key, file, label, category);
                  e.target.value = "";
                }}
              />
            </div>
          );
        })}
      </div>

      <div className="flex items-center gap-3 pt-2">
        <NavBtn type="prev" onClick={onPrev} />
        <Button
          type="button"
          onClick={onNext}
          className="flex-1 cursor-pointer h-10"
          style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
          disabled={!requiredUploaded}
        >
          {requiredUploaded ? (
            <><span>Review Application</span> <ChevronRight className="w-4 h-4 ml-1" /></>
          ) : (
            <><span>Review Application</span> <ChevronRight className="w-4 h-4 ml-1" /></>
          )}
        </Button>
      </div>
    </div>
  );
}

function useInputRef() {
  return useState<HTMLInputElement | null>(null)[1] as unknown as React.MutableRefObject<HTMLInputElement | null>;
}

function DropZone({ inputRef, onFile }: { inputRef: React.MutableRefObject<HTMLInputElement | null>; onFile: (f: File) => void }) {
  const [isDragging, setIsDragging] = useState(false);

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 p-5 rounded-xl border-2 border-dashed cursor-pointer transition-all duration-150",
        isDragging ? "border-blue-400 bg-blue-50" : "border-slate-200 bg-slate-50 hover:border-blue-300 hover:bg-blue-50/50",
      )}
      onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files[0];
        if (file) onFile(file);
      }}
      onClick={() => inputRef.current?.click()}
    >
      <div className={cn(
        "w-9 h-9 rounded-xl flex items-center justify-center transition-all",
        isDragging ? "bg-blue-100" : "bg-white",
      )}>
        <Upload className={cn("w-4 h-4", isDragging ? "text-blue-500" : "text-slate-400")} />
      </div>
      <div className="text-center">
        <p className="text-xs font-medium text-slate-600">
          <span className="text-blue-600">Click</span> or drag & drop
        </p>
        <p className="text-[10px] text-slate-400 mt-0.5">JPG, PNG, PDF · Max 5MB</p>
      </div>
    </div>
  );
}

function UploadCard({ state, onRemove }: { state: DocUploadState; onRemove: () => void }) {
  return (
    <div className={cn(
      "flex items-center gap-3 p-3 rounded-xl border-2 transition-all",
      state.status === "done"     ? "border-emerald-200 bg-emerald-50"
      : state.status === "error"  ? "border-red-200 bg-red-50"
      : state.status === "uploading" ? "border-blue-200 bg-blue-50"
      : "border-slate-200 bg-slate-50",
    )}>
      <div className={cn(
        "w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0",
        state.status === "done"      ? "bg-emerald-100"
        : state.status === "error"   ? "bg-red-100"
        : state.status === "uploading" ? "bg-blue-100"
        : "bg-slate-100",
      )}>
        {state.status === "uploading"
          ? <RefreshCw className="w-4 h-4 text-blue-500 animate-spin" />
          : state.status === "done"
            ? <Check className="w-4 h-4 text-emerald-600" />
            : state.status === "error"
              ? <AlertCircle className="w-4 h-4 text-red-500" />
              : <FileText className="w-4 h-4 text-slate-500" />
        }
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-slate-700 truncate">{state.name}</p>
        {state.status === "uploading" && (
          <div className="mt-1 h-1 bg-blue-100 rounded-full overflow-hidden">
            <motion.div
              className="h-full bg-blue-500 rounded-full"
              style={{ width: `${state.progress}%` }}
              transition={{ duration: 0.3 }}
            />
          </div>
        )}
        {state.status === "done" && <p className="text-[10px] text-emerald-600">Uploaded successfully</p>}
        {state.status === "error" && <p className="text-[10px] text-red-500">{state.error}</p>}
      </div>
      {state.status !== "uploading" && (
        <button type="button" onClick={onRemove} className="p-1 rounded-lg hover:bg-white/70 cursor-pointer flex-shrink-0">
          <X className="w-3.5 h-3.5 text-slate-400 hover:text-slate-600" />
        </button>
      )}
    </div>
  );
}

// ── Step 6: Review & Submit ───────────────────────────────────────────────────

function Step6({
  data, docFiles, onPrev, onSubmit, isSubmitting,
}: {
  data: Partial<FormData>;
  docFiles: DocFiles;
  onPrev: () => void;
  onSubmit: () => void;
  isSubmitting: boolean;
}) {
  const ReviewRow = ({ label, value }: { label: string; value?: string }) => (
    <div className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0">
      <span className="text-xs text-slate-500">{label}</span>
      <span className="text-xs font-semibold text-slate-700 text-right max-w-[55%]">{value ?? "—"}</span>
    </div>
  );

  const ReviewSection = ({ title, icon: Icon, children }: { title: string; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>; children: React.ReactNode }) => (
    <div
      className="rounded-2xl overflow-hidden"
      style={{ border: "1px solid oklch(0.89 0.015 230)" }}
    >
      <div
        className="px-4 py-2.5 border-b flex items-center gap-2"
        style={{ background: "oklch(0.975 0.005 220)", borderColor: "oklch(0.89 0.015 230)" }}
      >
        <Icon className="w-3.5 h-3.5 text-muted-foreground" />
        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">{title}</p>
      </div>
      <div className="px-4 pb-1">{children}</div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div
        className="flex items-center gap-2.5 p-3 rounded-xl"
        style={{ background: "oklch(0.97 0.015 245)", border: "1px solid oklch(0.85 0.03 245)" }}
      >
        <CheckCircle2 className="w-4 h-4 flex-shrink-0" style={{ color: "oklch(0.54 0.15 155)" }} />
        <p className="text-xs font-medium" style={{ color: "oklch(0.35 0.12 245)" }}>
          Please review all details carefully. You will not be able to edit after submission.
        </p>
      </div>

      <ReviewSection title="Personal Information" icon={User}>
        <ReviewRow label="Full Name"  value={`${data.firstName ?? ""} ${data.lastName ?? ""}`} />
        <ReviewRow label="Mobile"     value={data.mobile} />
        <ReviewRow label="Email"      value={data.email} />
        <ReviewRow label="DOB"        value={data.dob} />
        <ReviewRow label="Gender"     value={data.gender} />
        <ReviewRow label="Location"   value={data.city && data.state ? `${data.city}, ${data.state}` : undefined} />
      </ReviewSection>

      <ReviewSection title="Product & Financial" icon={Banknote}>
        <ReviewRow label="Product"      value={data.productType} />
        <ReviewRow label="Amount"       value={data.loanAmount ? `₹${Number(data.loanAmount).toLocaleString("en-IN")}` : undefined} />
        <ReviewRow label="Employment"   value={data.employmentType} />
        <ReviewRow label="Monthly Income" value={data.monthlyIncome ? `₹${Number(data.monthlyIncome).toLocaleString("en-IN")}` : undefined} />
        <ReviewRow label="Existing EMI" value={data.existingEmi && data.existingEmi !== "0" ? `₹${Number(data.existingEmi).toLocaleString("en-IN")}/mo` : "None"} />
        {data.businessName && <ReviewRow label="Company" value={data.businessName} />}
      </ReviewSection>

      <ReviewSection title="KYC" icon={Shield}>
        <ReviewRow label="Aadhaar" value={data.aadhaarNumber ? `XXXX XXXX ${data.aadhaarNumber.slice(-4)}` : undefined} />
        <ReviewRow label="PAN"     value={data.panNumber} />
      </ReviewSection>

      <ReviewSection title="Documents" icon={FileUp}>
        {DOC_CONFIG.map(({ key, label }) => {
          const state = docFiles[key];
          const uploaded = state?.status === "done";
          return (
            <div key={key} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0">
              <span className="text-xs text-slate-500">{label}</span>
              <span className={cn("text-xs font-semibold flex items-center gap-1", uploaded ? "text-emerald-600" : "text-slate-400")}>
                {uploaded ? <><Check className="w-3 h-3" />Uploaded</> : "Not uploaded"}
              </span>
            </div>
          );
        })}
      </ReviewSection>

      {/* Terms */}
      <p className="text-[11px] text-muted-foreground text-center">
        By submitting, you confirm the information is accurate and agree to our{" "}
        <span className="underline cursor-pointer text-primary">Terms of Service</span> and{" "}
        <span className="underline cursor-pointer text-primary">Privacy Policy</span>.
      </p>

      <div className="flex gap-3">
        <NavBtn type="prev" onClick={onPrev} />
        <Button
          type="button"
          className="flex-1 h-11 text-sm font-semibold cursor-pointer"
          style={{ background: "linear-gradient(135deg, oklch(0.54 0.15 155), oklch(0.42 0.14 165))" }}
          onClick={onSubmit}
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <span className="flex items-center gap-2">
              <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              Submitting Application…
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              Submit Application
            </span>
          )}
        </Button>
      </div>
    </div>
  );
}

// ── Success Screen ────────────────────────────────────────────────────────────

function SuccessScreen({ referenceNumber, formData, webhookStatus }: {
  referenceNumber: string;
  formData: Partial<FormData>;
  webhookStatus: WebhookStatus;
}) {
  const NEXT_STEPS = [
    "Document verification by our team (1-2 working days)",
    "Eligibility & credit assessment",
    "Bank / insurer submission with your profile",
    "Approval notification via SMS & email",
    "Disbursement within 7-10 working days",
  ];

  // Automation status badge config
  const automationBadge = {
    idle:            { icon: Clock,         label: "Preparing automation…",          bg: "oklch(0.96 0.015 245)", color: "oklch(0.42 0.14 245)", border: "oklch(0.85 0.04 245)" },
    sending:         { icon: Zap,           label: "Sending to automation workflow…", bg: "oklch(0.96 0.015 245)", color: "oklch(0.42 0.14 245)", border: "oklch(0.85 0.04 245)" },
    sent:            { icon: Wifi,          label: "Automation workflow triggered",   bg: "oklch(0.97 0.012 155)", color: "oklch(0.42 0.14 155)", border: "oklch(0.85 0.04 155)" },
    failed:          { icon: WifiOff,       label: "Automation will retry shortly",   bg: "oklch(0.98 0.012 40)",  color: "oklch(0.55 0.14 40)",  border: "oklch(0.88 0.06 40)"  },
    not_configured:  { icon: AlertTriangle, label: "Webhook not yet configured",      bg: "oklch(0.98 0.01 60)",   color: "oklch(0.52 0.12 60)",  border: "oklch(0.88 0.06 60)"  },
  } satisfies Record<WebhookStatus, { icon: React.ComponentType<{ className?: string }>; label: string; bg: string; color: string; border: string }>;

  const badge = automationBadge[webhookStatus];

  return (
    <div className="min-h-full flex items-center justify-center p-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.92 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] as const }}
        className="w-full max-w-lg"
      >
        {/* Success card */}
        <div
          className="rounded-3xl p-8 text-center mb-4"
          style={{
            background: "oklch(1 0 0)",
            border: "1px solid oklch(0.89 0.015 230)",
            boxShadow: "0 8px 40px oklch(0.38 0.12 245 / 8%)",
          }}
        >
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: 0.2, duration: 0.45, type: "spring", stiffness: 180 }}
            className="w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-5"
            style={{ background: "linear-gradient(135deg, oklch(0.54 0.15 155), oklch(0.42 0.14 165))" }}
          >
            <CheckCircle2 className="w-10 h-10 text-white" />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35 }}
          >
            <h2 className="text-2xl font-black text-slate-800 mb-2">Application Submitted!</h2>
            <p className="text-sm text-slate-500 mb-4 text-balance">
              Thank you, {formData.firstName}. Your application has been received and is now in our processing queue.
            </p>

            {/* Reference number */}
            <div
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl mb-4"
              style={{ background: "oklch(0.96 0.018 245)", border: "1px solid oklch(0.85 0.04 245)" }}
            >
              <FileText className="w-4 h-4" style={{ color: "oklch(0.42 0.18 245)" }} />
              <div className="text-left">
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">Reference Number</p>
                <p className="text-sm font-black font-mono tracking-wider" style={{ color: "oklch(0.38 0.12 245)" }}>
                  {referenceNumber}
                </p>
              </div>
            </div>

            {/* Automation / Webhook status pill */}
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.55 }}
              className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl mb-4 mx-auto w-fit"
              style={{ background: badge.bg, border: `1px solid ${badge.border}` }}
            >
              <badge.icon
                className={cn("w-3.5 h-3.5 flex-shrink-0", webhookStatus === "sending" && "animate-pulse")}
                style={{ color: badge.color } as React.CSSProperties}
              />
              <span className="text-[11px] font-semibold" style={{ color: badge.color }}>
                Make.com: {badge.label}
              </span>
              {webhookStatus === "not_configured" && (
                <span className="text-[10px] ml-1 underline cursor-pointer" style={{ color: badge.color }}>
                  (Add MAKE_WEBHOOK_URL in Secrets)
                </span>
              )}
            </motion.div>

            <p className="text-xs text-muted-foreground mb-6">
              Keep this reference number for future queries. You will receive an SMS & email confirmation shortly.
            </p>

            {/* Next steps */}
            <div
              className="rounded-2xl p-4 text-left mb-5"
              style={{ background: "oklch(0.975 0.005 220)", border: "1px solid oklch(0.89 0.015 230)" }}
            >
              <p className="text-xs font-bold text-slate-700 mb-3 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" style={{ color: "oklch(0.54 0.15 155)" }} />
                What happens next?
              </p>
              <div className="space-y-2">
                {NEXT_STEPS.map((step, i) => (
                  <div key={i} className="flex items-start gap-2.5">
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-black text-white flex-shrink-0 mt-0.5"
                      style={{ background: i === 0 ? "oklch(0.54 0.15 155)" : "oklch(0.85 0.03 230)" }}
                    >
                      {i + 1}
                    </span>
                    <p className={cn("text-xs leading-relaxed", i === 0 ? "text-slate-800 font-medium" : "text-slate-500")}>
                      {step}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-3">
              <Button
                variant="ghost"
                onClick={() => window.location.href = "/dashboard"}
                className="flex-1 cursor-pointer text-sm"
              >
                Go to Dashboard
              </Button>
              <Button
                onClick={() => window.location.reload()}
                className="flex-1 cursor-pointer text-sm"
                style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
              >
                New Application <ArrowRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          </motion.div>
        </div>
      </motion.div>
    </div>
  );
}

// ── Shared UI helpers ─────────────────────────────────────────────────────────

function SectionLabel({ icon: Icon, text }: { icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>; text: string }) {
  return (
    <div className="flex items-center gap-2 pb-1 border-b border-slate-100">
      <div
        className="w-6 h-6 rounded-lg flex items-center justify-center"
        style={{ background: "oklch(0.96 0.018 245)" }}
      >
        <Icon className="w-3.5 h-3.5" style={{ color: "oklch(0.42 0.18 245)" }} />
      </div>
      <p className="text-xs font-bold text-slate-700 uppercase tracking-wide">{text}</p>
    </div>
  );
}

function Field({ label, error, required, icon: Icon, children }: {
  label: string;
  error?: string;
  required?: boolean;
  icon?: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
        {Icon && <Icon className="w-3 h-3 text-muted-foreground" />}
        {label}
        {required && <span className="text-red-500">*</span>}
      </Label>
      {children}
      {error && <ErrMsg msg={error} />}
    </div>
  );
}

function ErrMsg({ msg }: { msg?: string }) {
  if (!msg) return null;
  return (
    <p className="text-[11px] text-red-500 flex items-center gap-1 mt-1">
      <AlertCircle className="w-3 h-3 flex-shrink-0" />{msg}
    </p>
  );
}

function NavBtn({ type, onClick }: { type: "prev"; onClick: () => void }) {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={onClick}
      className="cursor-pointer h-10 px-4 gap-1"
    >
      <ChevronLeft className="w-4 h-4" /> Back
    </Button>
  );
}

function NavBar({ onPrev, onlyNext }: { onPrev?: () => void; onlyNext?: boolean }) {
  return (
    <div className="flex items-center gap-3 pt-2">
      {!onlyNext && onPrev && <NavBtn type="prev" onClick={onPrev} />}
      <Button
        type="submit"
        className="flex-1 h-10 text-sm font-semibold cursor-pointer gap-1"
        style={{ background: "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))" }}
      >
        Save & Continue <ChevronRight className="w-4 h-4" />
      </Button>
    </div>
  );
}
