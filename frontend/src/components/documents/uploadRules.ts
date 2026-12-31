import { petitionResults } from '@/locales/petitionResults.vi';

const L = petitionResults.documents;

/** What the file pickers offer; the server's own list (`document-upload-policy.ts`) is the one that decides. */
export const UPLOAD_EXTENSIONS = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.jpg', '.jpeg', '.png', '.mp4', '.mp3', '.txt'];

const MB = 1024 * 1024;
/** Recordings filed under their own type may be longer than any other file. */
const MEDIA_TYPE: Readonly<Record<string, string>> = { '.mp3': 'AM_THANH', '.mp4': 'VIDEO' };

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
};

/** Why the server would refuse this file, said as soon as it is chosen; `null` when nothing speaks against it. */
export function whyNotUploadable(file: File, documentType: string): string | null {
  const extension = extensionOf(file.name);
  if (!UPLOAD_EXTENSIONS.includes(extension)) return L.wrongKind(file.name);
  const limit = MEDIA_TYPE[extension] === documentType ? 100 : 10;
  if (file.size > limit * MB) return L.tooBig(file.name, limit);
  return null;
}

/** The title of a file the person gave none: its own name, without the extension. */
export function titleFromName(name: string): string {
  const extension = extensionOf(name);
  return (extension ? name.slice(0, -extension.length) : name).trim() || name;
}
