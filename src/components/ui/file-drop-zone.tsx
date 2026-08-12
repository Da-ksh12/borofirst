import { useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import { Upload, File, X, CheckCircle, AlertCircle } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

export type UploadedFile = {
  id: string;
  name: string;
  size: number;
  type: string;
  file: File;
  status: "pending" | "uploading" | "done" | "error";
  progress?: number;
};

type Props = {
  label: string;
  description?: string;
  accept?: string;
  maxSizeMb?: number;
  value?: UploadedFile | null;
  onChange: (file: UploadedFile | null) => void;
  className?: string;
  required?: boolean;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function FileDropZone({
  label,
  description,
  accept = "image/*,.pdf",
  maxSizeMb = 5,
  value,
  onChange,
  className,
  required,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = (file: File) => {
    setError(null);
    if (file.size > maxSizeMb * 1024 * 1024) {
      setError(`File too large. Max size is ${maxSizeMb}MB.`);
      return;
    }
    const uploaded: UploadedFile = {
      id: `${Date.now()}-${Math.random()}`,
      name: file.name,
      size: file.size,
      type: file.type,
      file,
      status: "pending",
    };
    onChange(uploaded);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = "";
  };

  const getFileIcon = (type: string) => {
    if (type.startsWith("image/")) return "🖼️";
    if (type === "application/pdf") return "📄";
    return "📎";
  };

  return (
    <div className={cn("space-y-1.5", className)}>
      <label className="block text-sm font-medium text-slate-700">
        {label}
        {required && <span className="text-red-500 ml-1">*</span>}
      </label>
      {description && <p className="text-xs text-slate-500">{description}</p>}

      <AnimatePresence mode="wait">
        {value ? (
          <motion.div
            key="file"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
            className={cn(
              "flex items-center gap-3 p-3 rounded-xl border-2 transition-all",
              value.status === "done"
                ? "border-emerald-200 bg-emerald-50"
                : value.status === "error"
                  ? "border-red-200 bg-red-50"
                  : "border-blue-200 bg-blue-50",
            )}
          >
            <span className="text-2xl flex-shrink-0">{getFileIcon(value.type)}</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-slate-700 truncate">{value.name}</p>
              <p className="text-xs text-slate-500">{formatBytes(value.size)}</p>
              {value.status === "uploading" && (
                <div className="mt-1.5 h-1 bg-blue-100 rounded-full overflow-hidden">
                  <motion.div
                    className="h-full bg-blue-500 rounded-full"
                    initial={{ width: "0%" }}
                    animate={{ width: `${value.progress ?? 0}%` }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {value.status === "done" && <CheckCircle className="w-4 h-4 text-emerald-500" />}
              {value.status === "error" && <AlertCircle className="w-4 h-4 text-red-500" />}
              <button
                type="button"
                onClick={() => onChange(null)}
                className="p-1 rounded-lg hover:bg-white/70 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-400 hover:text-slate-600" />
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="drop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className={cn(
              "relative flex flex-col items-center justify-center gap-2 p-6 rounded-xl border-2 border-dashed transition-all cursor-pointer group",
              isDragging
                ? "border-blue-400 bg-blue-50"
                : "border-slate-200 bg-slate-50 hover:border-blue-300 hover:bg-blue-50/50",
            )}
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
          >
            <div
              className={cn(
                "w-10 h-10 rounded-xl flex items-center justify-center transition-all",
                isDragging ? "bg-blue-100" : "bg-white group-hover:bg-blue-50",
              )}
              style={{ boxShadow: "0 1px 4px oklch(0.42 0.18 245 / 15%)" }}
            >
              <Upload className={cn("w-5 h-5 transition-colors", isDragging ? "text-blue-600" : "text-slate-400 group-hover:text-blue-500")} />
            </div>
            <div className="text-center">
              <p className="text-sm font-medium text-slate-600">
                <span className="text-blue-600">Click to upload</span> or drag & drop
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                {accept.replace(/\*/g, "all").replace(/,/g, ", ")} · Max {maxSizeMb}MB
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {error && (
        <p className="text-xs text-red-600 flex items-center gap-1">
          <AlertCircle className="w-3.5 h-3.5" />
          {error}
        </p>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={onInputChange}
      />
    </div>
  );
}
