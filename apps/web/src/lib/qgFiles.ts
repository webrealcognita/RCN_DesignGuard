/** Quality Gate upload limits (same as the engine): checked in the browser and again on the server. */
export const QG_MAX_FILES = 12;
export const QG_MAX_MB = 100;
export const QG_MAX_TOTAL_MB = 300;
export const QG_MAX_PAGES = 300;
export const QG_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg", ".csv", ".xlsx"] as const;
export const QG_ACCEPT = QG_EXTENSIONS.join(",");
export const QG_LIMITS_TEXT = `PDF, PNG, JPG, CSV or XLSX · up to ${QG_MAX_FILES} files · ${QG_MAX_MB} MB each, ${QG_MAX_TOTAL_MB} MB together · PDFs up to ${QG_MAX_PAGES} pages`;

type FileLike = { name: string; size: number };

const ext = (name: string) => {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i).toLowerCase();
};

/** The first problem with this set of files, as a sentence for the user; null when the set can be uploaded. */
export function checkUploads(files: FileLike[]): string | null {
  if (files.length === 0) return "Add at least one file.";
  if (files.length > QG_MAX_FILES) return `Upload at most ${QG_MAX_FILES} files at a time.`;
  const seen = new Set<string>();
  for (const f of files) {
    if (!(QG_EXTENSIONS as readonly string[]).includes(ext(f.name))) {
      return `${f.name}: only PDF, PNG, JPG, CSV and XLSX files can be uploaded.`;
    }
    if (f.size === 0) return `${f.name} is empty.`;
    if (f.size > QG_MAX_MB * 1024 * 1024) return `${f.name} is larger than ${QG_MAX_MB} MB.`;
    const key = f.name.toLowerCase();
    if (seen.has(key)) return `Two files are named ${f.name}. Rename one so every file name is different.`;
    seen.add(key);
  }
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > QG_MAX_TOTAL_MB * 1024 * 1024) return `The files are larger than ${QG_MAX_TOTAL_MB} MB together. Upload them in two goes.`;
  return null;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
