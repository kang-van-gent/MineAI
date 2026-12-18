"use client";
import { IMAGE_UPLOAD, MODEL_UPLOAD } from "@aicos/contracts";
import { CloudUpload, FileCheck } from "lucide-react";
import type { ReactNode } from "react";
import { ErrorCode, useDropzone, type Accept } from "react-dropzone";
import type { Msg } from "@/lib/i18n";
import { useT } from "@/lib/prefs";

const MB = 1024 * 1024;
const PNG_WEBP: Accept = { "image/png": [".png"], "image/webp": [".webp"] };
const IMAGES: Accept = { ...PNG_WEBP, "image/jpeg": [".jpg", ".jpeg"] };

/** What each upload spot takes. Limits match the server's (contracts), which re-checks the real bytes. */
const KINDS = {
  image: { accept: IMAGES, types: "PNG, WebP, JPG", prompt: "Drop an image here, paste it, or click to choose" },
  cutout: { accept: PNG_WEBP, types: "PNG, WebP", prompt: "Drop an image here, paste it, or click to choose" },
  asset: { accept: { ...IMAGES, [MODEL_UPLOAD.mime]: [".glb"] }, types: "PNG, WebP, JPG, GLB", prompt: "Drop an image or GLB model here, paste it, or click to choose" },
} as const satisfies Record<string, { accept: Accept; types: string; prompt: Msg }>;

const limitOf = (f: File) => (/\.glb$/i.test(f.name) || f.type === MODEL_UPLOAD.mime ? MODEL_UPLOAD.maxBytes : IMAGE_UPLOAD.maxBytes);

/**
 * One-file drop area: drop, paste, click or keyboard. A rejected file is explained here and never
 * replaces the file already chosen. `children` is the preview shown once there is one.
 */
export function FileDropzone({ kind, label, file, onFile, disabled, className = "", children }: {
  kind: keyof typeof KINDS; label: string; file: File | null; onFile: (file: File) => void; disabled?: boolean; className?: string; children?: ReactNode;
}) {
  const tr = useT();
  const { accept, types, prompt } = KINDS[kind];
  const { getRootProps, getInputProps, isDragActive, isDragReject, isDragGlobal, fileRejections } = useDropzone({
    accept, disabled, multiple: false, autoFocus: true,
    validator: (f) => (f.size > limitOf(f) ? { code: ErrorCode.FileTooLarge, message: "file is too large" } : null),
    onDropAccepted: ([f]) => { if (f) onFile(f); },
  });

  const rejected = fileRejections[0];
  const codes = rejected?.errors.map((e) => e.code) ?? [];
  const problem = !rejected ? null
    : fileRejections.length > 1 || codes.includes(ErrorCode.TooManyFiles) ? tr("Add one file at a time.")
    : codes.includes(ErrorCode.FileInvalidType) ? tr("{name} is not a supported file. Use {types}.", { name: rejected.file.name, types })
    : tr("{name} is {size} MB. The limit is {max} MB.", { name: rejected.file.name, size: Math.ceil((rejected.file.size / MB) * 10) / 10, max: limitOf(rejected.file) / MB });

  const state = isDragReject ? "border-coral bg-coral/10" : isDragActive ? "border-teal bg-teal/15" : isDragGlobal ? "border-teal bg-sand" : "border-ink/50 bg-sand hover:border-teal";
  return (
    <div>
      <div {...getRootProps({ role: "button", "aria-label": label, "aria-disabled": disabled || undefined })} data-dropzone={kind}
        className={`flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-3 text-center transition-colors ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer"} ${state} ${className}`}>
        {/* The area itself is the labelled control; a second one would be read out twice. */}
        <input {...getInputProps({ "aria-hidden": true })} />
        {children ?? (file ? <FileCheck className="size-6 text-teal" aria-hidden /> : <CloudUpload className="size-6 opacity-70" aria-hidden />)}
        <span className="font-semibold">{isDragReject ? tr("This file cannot be used here") : isDragActive ? tr("Drop it now") : file ? <span className="break-all">{file.name}</span> : tr(prompt)}</span>
        <span className="text-xs opacity-70">{file ? tr("Drop, paste or click to replace") : tr("{types} · images up to {max} MB, {px} px", { types, max: IMAGE_UPLOAD.maxBytes / MB, px: IMAGE_UPLOAD.maxDimension })}{!file && kind === "asset" ? ` · ${tr("models up to {max} MB", { max: MODEL_UPLOAD.maxBytes / MB })}` : ""}</span>
      </div>
      {problem && <div role="alert" className="mt-1 text-xs break-words text-alert">{problem}</div>}
    </div>
  );
}
