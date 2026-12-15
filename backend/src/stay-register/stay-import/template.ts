import * as ExcelJS from 'exceljs';
import {
  FIRST_DATA_ROW,
  SEVERITY_ABBREVIATION,
  STAY_IMPORT_SHEETS,
  TEMPLATE_INPUT_ROWS,
  columnsOf,
  layoutCellsOf,
  type HeaderText,
  type LayoutCell,
  type SheetLayout,
} from './sheet-layout';

/**
 * The import template of the stay registers (SPEC AC-56): one worksheet per sheet of the declaration, its two header
 * rows and merged ranges as the owner's workbook has them, a list on the severity column. Every text, range and width
 * comes from `sheet-layout.ts`; this file only lays them out.
 *
 * Choices made here:
 *  - Data cells of the number, date, "number ↵ date" and two-date columns are formatted as text, so that Excel keeps "11/01/2000"
 *    as typed instead of turning it into a date of its own locale (month first on an English Excel); the cell readers
 *    read dd/mm/yyyy text.
 *  - A column with an input hint shows it on each of those rows (how to write one or two dates).
 *  - The severity list covers {@link TEMPLATE_INPUT_ROWS} rows from row 5, the most one import may hold.
 */

export const TEMPLATE_FILE_NAME = 'mau-nhap-so-tam-dinh-chi.xlsx';
export const XLSX_CONTENT_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const FONT_NAME = 'Times New Roman';
const HEADER_FONT_SIZE = 14;
const TEXT_FORMAT = '@';
/** The columns whose cells may hold two lines. */
const TWO_LINE_KINDS = ['NUMBER_AND_DATE', 'RECEIVED_AND_OCCURRED'];
const TEXT_FORMAT_KINDS = ['CODE', 'DATE', ...TWO_LINE_KINDS];
const THIN: Partial<ExcelJS.Border> = { style: 'thin' };
const BOXED: Partial<ExcelJS.Borders> = {
  top: THIN,
  left: THIN,
  bottom: THIN,
  right: THIN,
};

/** ExcelJS 4 writes worksheet-level validations over a range but leaves the member out of its typings. */
interface WithRangeValidations {
  dataValidations: {
    add(range: string, validation: ExcelJS.DataValidation): void;
  };
}

function headerValue(text: HeaderText): ExcelJS.CellValue {
  if (typeof text === 'string') return text;
  const font = { name: FONT_NAME, size: HEADER_FONT_SIZE };
  return {
    richText: [
      { text: text.lead, font: { ...font, bold: true } },
      { text: text.note, font: { ...font, bold: false } },
    ],
  };
}

function writeCell(
  worksheet: ExcelJS.Worksheet,
  cell: LayoutCell,
  titleFontSize: number,
): void {
  if (cell.merge !== undefined) worksheet.mergeCells(cell.merge);
  const target = worksheet.getCell(cell.address);
  const empty = typeof cell.text === 'string' && cell.text === '';
  if (!empty) target.value = headerValue(cell.text);
  if (cell.isHeader) {
    target.font = { name: FONT_NAME, size: HEADER_FONT_SIZE, bold: true };
    target.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
  } else if (!empty) {
    target.font = { name: FONT_NAME, size: titleFontSize, bold: true };
    target.alignment = {
      horizontal: 'center',
      vertical: 'top',
      wrapText: true,
    };
  }
}

/** One worksheet of the declaration: its banners, header rows, widths and the list of the severity column. */
export function addTemplateSheet(
  workbook: ExcelJS.Workbook,
  sheet: SheetLayout,
): ExcelJS.Worksheet {
  const worksheet = workbook.addWorksheet(sheet.name);
  const columns = columnsOf(sheet);
  for (const column of columns) {
    const target = worksheet.getColumn(column.index);
    target.width = column.width;
    if (TWO_LINE_KINDS.includes(column.value.kind))
      target.alignment = { wrapText: true, vertical: 'top' };
    if (TEXT_FORMAT_KINDS.includes(column.value.kind))
      target.numFmt = TEXT_FORMAT;
  }
  sheet.rowHeights.forEach((height, i) => {
    worksheet.getRow(i + 1).height = height;
  });
  for (const cell of layoutCellsOf(sheet))
    writeCell(worksheet, cell, sheet.titleFontSize);
  for (const row of [3, 4])
    for (const column of columns)
      worksheet.getCell(row, column.index).border = BOXED;

  const lastRow = FIRST_DATA_ROW + TEMPLATE_INPUT_ROWS - 1;
  const { dataValidations } = worksheet as unknown as WithRangeValidations;
  const overInputRows = (letter: string) =>
    `${letter}${FIRST_DATA_ROW}:${letter}${lastRow}`;
  const severity = columns.find((column) => column.value.kind === 'SEVERITY');
  if (severity !== undefined)
    dataValidations.add(overInputRows(severity.letter), {
      type: 'list',
      allowBlank: true,
      showErrorMessage: true,
      formulae: [`"${Object.values(SEVERITY_ABBREVIATION).join(',')}"`],
    });
  // A hint refuses nothing: the rule it is attached to allows any text a cell can hold.
  for (const column of columns)
    if (column.inputHint !== undefined)
      dataValidations.add(overInputRows(column.letter), {
        type: 'textLength',
        operator: 'lessThanOrEqual',
        formulae: [32767],
        allowBlank: true,
        showInputMessage: true,
        promptTitle: column.inputHint.title,
        prompt: column.inputHint.text,
      });
  return worksheet;
}

/** The template workbook, built from the given declaration (the real one unless a test seeds a fault in a copy). */
export async function buildImportTemplate(
  layouts: readonly SheetLayout[] = STAY_IMPORT_SHEETS,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  for (const sheet of layouts) addTemplateSheet(workbook, sheet);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
