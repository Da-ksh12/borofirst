import { cn } from "@/lib/utils.ts";
import { Check } from "lucide-react";
import { motion } from "motion/react";

export type Step = {
  id: number;
  label: string;
  description?: string;
};

type Props = {
  steps: Step[];
  currentStep: number;
  onStepClick?: (step: number) => void;
};

export default function MultiStepStepper({ steps, currentStep, onStepClick }: Props) {
  return (
    <div className="w-full">
      {/* Desktop stepper */}
      <div className="hidden md:flex items-start w-full">
        {steps.map((step, idx) => {
          const isCompleted = step.id < currentStep;
          const isActive = step.id === currentStep;
          const isLast = idx === steps.length - 1;

          return (
            <div key={step.id} className={cn("flex-1 flex items-start", !isLast && "")}>
              <div className="flex flex-col items-center w-full">
                {/* Connector + circle row */}
                <div className="flex items-center w-full">
                  {/* Left line */}
                  {idx > 0 && (
                    <div className="flex-1 h-0.5 transition-colors duration-300" style={{
                      background: isCompleted || isActive
                        ? "linear-gradient(90deg, oklch(0.54 0.15 155), oklch(0.54 0.15 155))"
                        : "oklch(0.9 0.01 245)",
                    }} />
                  )}

                  {/* Circle */}
                  <button
                    type="button"
                    onClick={() => isCompleted && onStepClick?.(step.id)}
                    className={cn(
                      "w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 transition-all duration-300 font-semibold text-sm relative z-10",
                      isCompleted && "cursor-pointer",
                      !isCompleted && !isActive && "cursor-default",
                    )}
                    style={{
                      background: isCompleted
                        ? "linear-gradient(135deg, oklch(0.54 0.15 155), oklch(0.40 0.14 175))"
                        : isActive
                          ? "linear-gradient(135deg, oklch(0.42 0.18 245), oklch(0.38 0.16 260))"
                          : "oklch(0.94 0.01 245)",
                      boxShadow: isActive ? "0 0 0 4px oklch(0.42 0.18 245 / 15%)" : undefined,
                      color: isCompleted || isActive ? "white" : "oklch(0.65 0.04 245)",
                    }}
                  >
                    {isCompleted ? <Check className="w-4 h-4" /> : <span>{step.id}</span>}
                    {isActive && (
                      <motion.div
                        className="absolute inset-0 rounded-full"
                        animate={{ scale: [1, 1.15, 1] }}
                        transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" as const }}
                        style={{ background: "oklch(0.42 0.18 245 / 20%)" }}
                      />
                    )}
                  </button>

                  {/* Right line */}
                  {!isLast && (
                    <div className="flex-1 h-0.5 transition-colors duration-300" style={{
                      background: isCompleted
                        ? "linear-gradient(90deg, oklch(0.54 0.15 155), oklch(0.54 0.15 155))"
                        : "oklch(0.9 0.01 245)",
                    }} />
                  )}
                </div>

                {/* Label */}
                <div className="mt-2 text-center px-1">
                  <p className={cn(
                    "text-xs font-semibold transition-colors leading-tight",
                    isActive ? "text-blue-700" : isCompleted ? "text-emerald-700" : "text-slate-400",
                  )}>
                    {step.label}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Mobile stepper — compact */}
      <div className="flex md:hidden items-center gap-2">
        {steps.map((step) => {
          const isCompleted = step.id < currentStep;
          const isActive = step.id === currentStep;
          return (
            <div
              key={step.id}
              className={cn(
                "h-1.5 flex-1 rounded-full transition-all duration-300",
                isCompleted ? "bg-emerald-500" : isActive ? "bg-blue-600" : "bg-slate-200",
              )}
            />
          );
        })}
        <span className="text-xs text-slate-500 whitespace-nowrap ml-1 flex-shrink-0">
          {currentStep}/{steps.length}
        </span>
      </div>

      {/* Current step label on mobile */}
      <div className="flex md:hidden mt-3">
        <p className="text-sm font-semibold text-blue-700">
          Step {currentStep}: {steps.find(s => s.id === currentStep)?.label}
        </p>
      </div>
    </div>
  );
}
