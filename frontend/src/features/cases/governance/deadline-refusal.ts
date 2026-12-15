import { caseDeadline } from "@/locales/caseDeadline.vi";

const titles: Record<string, string> = caseDeadline.inputs;
const gravities: Record<string, string> = caseDeadline.gravities;
const datedInputs = ["restoration", "dossierReceipt", "requestReceipt"];

/**
 * The sentence of a refused calculation of a new investigation deadline, or undefined for any other refusal. The
 * server sends a code and the inputs concerned; the words, naming the cells of the form, are the screen's.
 */
export function deadlineRefusal(
  code: string | undefined,
  details: Record<string, unknown>[],
): string | undefined {
  if (code === "DEADLINE_DURATION_NOT_CONFIGURED") {
    const gravity = String(details[0]?.gravity ?? "");
    return caseDeadline.durationNotConfigured(gravities[gravity] ?? gravity);
  }
  if (code !== "DEADLINE_INPUTS_NOT_READY" || !details.length) return undefined;
  const cellsFrom = (source: string) =>
    details
      .filter((detail) => detail.source === source)
      .map((detail) => {
        const input = String(detail.input);
        const title = titles[input] ?? input;
        return datedInputs.includes(input) ? caseDeadline.dated(title) : title;
      });
  const onForm = cellsFrom("PAYLOAD");
  const onCase = cellsFrom("CASE");
  return [
    onForm.length ? caseDeadline.missingOnForm(onForm) : "",
    onCase.length ? caseDeadline.missingOnCase(onCase) : "",
  ]
    .filter(Boolean)
    .join(" ");
}
