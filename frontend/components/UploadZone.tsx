import { useCallback } from "react";

type Props = {
  disabled?: boolean;
  files: File[];
  onChange: (next: File[]) => void;
};

const accept = ".jpg,.jpeg,.png";

export function UploadZone({ disabled, files, onChange }: Props) {
  const handleFiles = useCallback(
    (list: FileList | null) => {
      if (!list || disabled) return;
      const allowed = [...list].filter((f) =>
        /\.(jpg|jpeg|png)$/i.test(f.name),
      );
      if (!allowed.length) return;
      onChange([...files, ...allowed]);
    },
    [disabled, files, onChange],
  );

  const clearFiles = () => {
    if (disabled) return;
    onChange([]);
  };

  return (
    <div className="space-y-3">
      <label
        className={`relative block rounded-xl border-2 border-dashed border-cream/30 bg-charcoal-soft/70 p-8 text-center transition ${
          disabled ? "opacity-60" : "hover:border-safety hover:bg-charcoal-soft"
        }`}
      >
        <input
          type="file"
          accept={accept}
          multiple
          disabled={disabled}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          onChange={(e) => handleFiles(e.target.files)}
        />
        <p className="text-base font-semibold text-cream">Drag & drop road photos here</p>
        <p className="mt-2 text-sm text-cream-muted">JPG, JPEG, PNG up to 20 MB each</p>
      </label>

      {files.length > 0 && (
        <div className="flex justify-end">
          <button type="button" disabled={disabled} className="text-xs text-cream-muted underline" onClick={clearFiles}>
            Clear uploads
          </button>
        </div>
      )}

      <ul className="space-y-2 text-sm text-cream-muted">
        {files.map((file) => (
          <li key={`${file.name}-${file.lastModified}`} className="flex items-center gap-3 rounded-lg bg-black/40 px-3 py-2">
            <span className="h-2 w-2 rounded-full bg-field" aria-hidden />
            <span className="flex-1 truncate text-cream">{file.name}</span>
            <span className="text-xs">{(file.size / (1024 * 1024)).toFixed(2)} MB</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
