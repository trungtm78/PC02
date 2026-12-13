import type { ReactNode } from "react";
import { Calendar } from "lucide-react";
import { FKSelect } from "@/components/FKSelect";
import { CAP_DO_TOI_PHAM_OPTIONS } from "@/shared/enums/status-labels";
import { incidentOffence } from "@/locales/incidentOffence.vi";

/** The two cells the stay register reads from an incident: ONE input each, on the first tab (AC-26, BR-22). */
export const O_CUA_SO_TDC = ["capDoToiPham", "ngayXayRa"] as const;

interface Props {
  capDoToiPham: string;
  ngayXayRa: string;
  onCapDoToiPham: (value: string) => void;
  onNgayXayRa: (value: string) => void;
  /** Text under the date: a refusal of the server or of the client check. */
  dateError?: string;
  /** Scan-intake note that follows the date (the layout would have drawn it after the hidden cell). */
  dateNote?: ReactNode;
  disabled?: boolean;
}

export function IncidentOffenceFields({
  capDoToiPham,
  ngayXayRa,
  onCapDoToiPham,
  onNgayXayRa,
  dateError,
  dateNote,
  disabled = false,
}: Props) {
  return (
    <fieldset
      disabled={disabled}
      className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 md:grid-cols-2 gap-4"
      data-testid="offence-fields"
    >
      <div>
        <FKSelect
          label={incidentOffence.classLabel}
          value={capDoToiPham}
          onChange={onCapDoToiPham}
          options={CAP_DO_TOI_PHAM_OPTIONS}
          placeholder={incidentOffence.classPlaceholder}
          canCreate={false}
          testId="field-capDoToiPham"
        />
        <p className="mt-1 text-xs text-slate-500">{incidentOffence.classHint}</p>
      </div>
      <div>
        <label
          className="block text-sm font-medium text-slate-700 mb-2"
          htmlFor="field-ngayXayRa"
        >
          {incidentOffence.dateLabel}
        </label>
        <div className="relative">
          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            id="field-ngayXayRa"
            type="date"
            value={ngayXayRa}
            onChange={(e) => onNgayXayRa(e.target.value)}
            className={`w-full pl-9 pr-4 py-2.5 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 ${
              dateError ? "border-red-300" : "border-slate-300"
            }`}
            aria-invalid={dateError ? true : undefined}
            aria-describedby={dateError ? "field-ngayXayRa-loi" : undefined}
            data-testid="field-ngayXayRa"
          />
        </div>
        {dateError && (
          <p
            id="field-ngayXayRa-loi"
            className="mt-1 text-xs text-red-600"
            role="alert"
            data-testid="field-ngayXayRa-loi"
          >
            {dateError}
          </p>
        )}
        {dateNote}
      </div>
    </fieldset>
  );
}
