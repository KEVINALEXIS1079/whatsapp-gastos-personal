import type { sheets_v4 } from 'googleapis';
import {
  DASHBOARD_SHEET,
  MOVIMIENTOS_SHEET,
  PRESUPUESTO_2026_SHEET,
  PRESUPUESTO_2027_SHEET,
  type GoogleSheetsGateway,
} from './sheets.service.js';

export interface SheetVisualInfo {
  readonly sheetId: number;
  readonly title: string;
  readonly conditionalFormatCount: number;
  readonly chartIds: readonly number[];
}

function rgb(hex: string): sheets_v4.Schema$Color {
  const clean = hex.replace('#', '');
  const num = Number.parseInt(clean, 16);
  return {
    red: ((num >> 16) & 255) / 255,
    green: ((num >> 8) & 255) / 255,
    blue: (num & 255) / 255,
  };
}

function gridRange(
  sheetId: number,
  startRowIndex: number,
  endRowIndex: number,
  startColumnIndex: number,
  endColumnIndex: number,
): sheets_v4.Schema$GridRange {
  return {
    sheetId,
    startRowIndex,
    endRowIndex,
    startColumnIndex,
    endColumnIndex,
  };
}

function styleRangeRequest(params: {
  range: sheets_v4.Schema$GridRange;
  backgroundHex?: string;
  textHex?: string;
  bold?: boolean;
  fontSize?: number;
  horizontalAlignment?: 'LEFT' | 'CENTER' | 'RIGHT';
  numberFormat?: { type: string; pattern?: string };
}): sheets_v4.Schema$Request {
  const userEnteredFormat: sheets_v4.Schema$CellFormat = {};
  const fields: string[] = [];

  if (params.backgroundHex) {
    userEnteredFormat.backgroundColor = rgb(params.backgroundHex);
    fields.push('userEnteredFormat.backgroundColor');
  }

  if (
    params.textHex !== undefined ||
    params.bold !== undefined ||
    params.fontSize !== undefined
  ) {
    userEnteredFormat.textFormat = {};
    if (params.textHex) {
      userEnteredFormat.textFormat.foregroundColor = rgb(params.textHex);
    }
    if (params.bold !== undefined) {
      userEnteredFormat.textFormat.bold = params.bold;
    }
    if (params.fontSize !== undefined) {
      userEnteredFormat.textFormat.fontSize = params.fontSize;
    }
    fields.push('userEnteredFormat.textFormat');
  }

  if (params.horizontalAlignment) {
    userEnteredFormat.horizontalAlignment = params.horizontalAlignment;
    fields.push('userEnteredFormat.horizontalAlignment');
  }

  if (params.numberFormat) {
    userEnteredFormat.numberFormat = params.numberFormat;
    fields.push('userEnteredFormat.numberFormat');
  }

  return {
    repeatCell: {
      range: params.range,
      cell: { userEnteredFormat },
      fields: fields.join(','),
    },
  };
}

function customFormulaRuleRequest(params: {
  index: number;
  ranges: sheets_v4.Schema$GridRange[];
  formula: string;
  backgroundHex: string;
  textHex: string;
  bold?: boolean;
  strikethrough?: boolean;
}): sheets_v4.Schema$Request {
  return {
    addConditionalFormatRule: {
      index: params.index,
      rule: {
        ranges: params.ranges,
        booleanRule: {
          condition: {
            type: 'CUSTOM_FORMULA',
            values: [{ userEnteredValue: params.formula }],
          },
          format: {
            backgroundColor: rgb(params.backgroundHex),
            textFormat: {
              foregroundColor: rgb(params.textHex),
              bold: params.bold ?? false,
              strikethrough: params.strikethrough ?? false,
            },
          },
        },
      },
    },
  };
}

function textContainsRuleRequest(params: {
  index: number;
  ranges: sheets_v4.Schema$GridRange[];
  text: string;
  backgroundHex: string;
  textHex: string;
  bold?: boolean;
}): sheets_v4.Schema$Request {
  return {
    addConditionalFormatRule: {
      index: params.index,
      rule: {
        ranges: params.ranges,
        booleanRule: {
          condition: {
            type: 'TEXT_CONTAINS',
            values: [{ userEnteredValue: params.text }],
          },
          format: {
            backgroundColor: rgb(params.backgroundHex),
            textFormat: {
              foregroundColor: rgb(params.textHex),
              bold: params.bold ?? false,
            },
          },
        },
      },
    },
  };
}

export function buildVisualBatchRequests(
  sheetsInfo: readonly SheetVisualInfo[],
): sheets_v4.Schema$Request[] {
  const requests: sheets_v4.Schema$Request[] = [];
  const byTitle = new Map(sheetsInfo.map((s) => [s.title, s]));

  const mov = byTitle.get(MOVIMIENTOS_SHEET);
  const dash = byTitle.get(DASHBOARD_SHEET);
  const p2026 = byTitle.get(PRESUPUESTO_2026_SHEET);
  const p2027 = byTitle.get(PRESUPUESTO_2027_SHEET);

  // 1. Limpieza idempotente de reglas condicionales y gráficos previos
  for (const target of [mov, dash]) {
    if (!target) continue;
    for (let i = target.conditionalFormatCount - 1; i >= 0; i--) {
      requests.push({
        deleteConditionalFormatRule: {
          sheetId: target.sheetId,
          index: i,
        },
      });
    }
  }

  if (dash) {
    for (const chartId of dash.chartIds) {
      requests.push({
        deleteEmbeddedObject: {
          objectId: chartId,
        },
      });
    }
  }

  // 2. Configuración visual y colores por Tipo de Gasto en `Movimientos`
  if (mov) {
    const sid = mov.sheetId;
    requests.push({
      updateSheetProperties: {
        properties: {
          sheetId: sid,
          index: 1,
          gridProperties: { frozenRowCount: 1 },
          tabColorStyle: { rgbColor: rgb('#2563EB') },
        },
        fields: 'index,gridProperties.frozenRowCount,tabColorStyle',
      },
    });

    // Cabecera oscura A1:L1
    requests.push(
      styleRangeRequest({
        range: gridRange(sid, 0, 1, 0, 12),
        backgroundHex: '#0F172A',
        textHex: '#FFFFFF',
        bold: true,
        fontSize: 10,
      }),
    );

    // Fechas y Periodos como texto plano (@) y Monto como moneda COP ($#,##0)
    requests.push(
      styleRangeRequest({
        range: gridRange(sid, 1, 2000, 2, 4),
        numberFormat: { type: 'TEXT' },
      }),
      styleRangeRequest({
        range: gridRange(sid, 1, 2000, 6, 7),
        numberFormat: { type: 'CURRENCY', pattern: '$#,##0' },
      }),
      styleRangeRequest({
        range: gridRange(sid, 1, 2000, 4, 5),
        horizontalAlignment: 'CENTER',
      }),
    );

    const fullRowRange = [gridRange(sid, 1, 2000, 0, 12)];
    const typeColRange = [gridRange(sid, 1, 2000, 4, 5)];
    const paymentColRange = [gridRange(sid, 1, 2000, 7, 8)];

    // Prioridad de formato condicional (índice 0 gana sobre los siguientes)
    requests.push(
      customFormulaRuleRequest({
        index: 0,
        ranges: fullRowRange,
        formula: '=$L2="ELIMINADO"',
        backgroundHex: '#F1F5F9',
        textHex: '#64748B',
        strikethrough: true,
      }),
      textContainsRuleRequest({
        index: 1,
        ranges: paymentColRange,
        text: 'Crédito',
        backgroundHex: '#F3E8FF',
        textHex: '#6B21A8',
        bold: true,
      }),
      customFormulaRuleRequest({
        index: 2,
        ranges: typeColRange,
        formula: '=$E2="EMERGENCIA"',
        backgroundHex: '#FCA5A5',
        textHex: '#7F1D1D',
        bold: true,
      }),
      customFormulaRuleRequest({
        index: 3,
        ranges: typeColRange,
        formula: '=$E2="HORMIGA"',
        backgroundHex: '#FCD34D',
        textHex: '#78350F',
        bold: true,
      }),
      customFormulaRuleRequest({
        index: 4,
        ranges: typeColRange,
        formula: '=$E2="VARIABLE"',
        backgroundHex: '#7DD3FC',
        textHex: '#0C4A6E',
        bold: true,
      }),
      customFormulaRuleRequest({
        index: 5,
        ranges: fullRowRange,
        formula: '=$E2="EMERGENCIA"',
        backgroundHex: '#FEE2E2',
        textHex: '#7F1D1D',
      }),
      customFormulaRuleRequest({
        index: 6,
        ranges: fullRowRange,
        formula: '=$E2="HORMIGA"',
        backgroundHex: '#FEF3C7',
        textHex: '#78350F',
      }),
      customFormulaRuleRequest({
        index: 7,
        ranges: fullRowRange,
        formula: '=$E2="VARIABLE"',
        backgroundHex: '#E0F2FE',
        textHex: '#0C4A6E',
      }),
    );

    requests.push({
      autoResizeDimensions: {
        dimensions: {
          sheetId: sid,
          dimension: 'COLUMNS',
          startIndex: 0,
          endIndex: 12,
        },
      },
    });
  }

  // 3. Configuración visual, selector desplegable y gráficos nativos en `📊 Dashboard`
  if (dash) {
    const sid = dash.sheetId;
    requests.push({
      updateSheetProperties: {
        properties: {
          sheetId: sid,
          index: 0,
          gridProperties: {
            frozenRowCount: 2,
            rowCount: 60,
            columnCount: 20,
          },
          tabColorStyle: { rgbColor: rgb('#10B981') },
        },
        fields:
          'index,gridProperties.frozenRowCount,gridProperties.rowCount,gridProperties.columnCount,tabColorStyle',
      },
    });

    // Selector desplegable de periodo en B2
    const dropdownPeriods = [
      'TODOS',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
      '2027-04',
      '2027-05',
      '2027-06',
      '2027-07',
      '2027-08',
      '2027-09',
      '2027-10',
      '2027-11',
      '2027-12',
    ];

    requests.push(
      styleRangeRequest({
        range: gridRange(sid, 1, 2, 1, 2),
        backgroundHex: '#FEF9C3',
        textHex: '#0F172A',
        bold: true,
        horizontalAlignment: 'CENTER',
        numberFormat: { type: 'TEXT' },
      }),
      {
        setDataValidation: {
          range: gridRange(sid, 1, 2, 1, 2),
          rule: {
            condition: {
              type: 'ONE_OF_LIST',
              values: dropdownPeriods.map((v) => ({ userEnteredValue: v })),
            },
            showCustomUi: true,
            strict: false,
          },
        },
      },
    );

    // Banner y cabeceras de las 3 tablas
    requests.push(
      styleRangeRequest({
        range: gridRange(sid, 0, 1, 0, 6),
        backgroundHex: '#0F172A',
        textHex: '#FFFFFF',
        bold: true,
        fontSize: 12,
      }),
      styleRangeRequest({
        range: gridRange(sid, 1, 2, 0, 1),
        bold: true,
      }),
      // Títulos de sección
      styleRangeRequest({
        range: gridRange(sid, 3, 4, 0, 6),
        backgroundHex: '#1E293B',
        textHex: '#FFFFFF',
        bold: true,
      }),
      styleRangeRequest({
        range: gridRange(sid, 10, 11, 0, 6),
        backgroundHex: '#1E293B',
        textHex: '#FFFFFF',
        bold: true,
      }),
      styleRangeRequest({
        range: gridRange(sid, 24, 25, 0, 5),
        backgroundHex: '#1E293B',
        textHex: '#FFFFFF',
        bold: true,
      }),
      // Cabeceras de columnas
      styleRangeRequest({
        range: gridRange(sid, 4, 5, 0, 6),
        backgroundHex: '#334155',
        textHex: '#FFFFFF',
        bold: true,
      }),
      styleRangeRequest({
        range: gridRange(sid, 11, 12, 0, 6),
        backgroundHex: '#334155',
        textHex: '#FFFFFF',
        bold: true,
      }),
      styleRangeRequest({
        range: gridRange(sid, 25, 26, 0, 5),
        backgroundHex: '#334155',
        textHex: '#FFFFFF',
        bold: true,
      }),
      // Filas de Totales
      styleRangeRequest({
        range: gridRange(sid, 8, 9, 0, 6),
        backgroundHex: '#E2E8F0',
        textHex: '#0F172A',
        bold: true,
      }),
      styleRangeRequest({
        range: gridRange(sid, 22, 23, 0, 6),
        backgroundHex: '#E2E8F0',
        textHex: '#0F172A',
        bold: true,
      }),
      styleRangeRequest({
        range: gridRange(sid, 37, 38, 0, 5),
        backgroundHex: '#E2E8F0',
        textHex: '#0F172A',
        bold: true,
      }),
      // Colores semánticos en Tabla 1 (Hormiga, Emergencia, Variable)
      styleRangeRequest({
        range: gridRange(sid, 5, 6, 0, 6),
        backgroundHex: '#FEF3C7',
        textHex: '#78350F',
      }),
      styleRangeRequest({
        range: gridRange(sid, 5, 6, 0, 1),
        backgroundHex: '#FCD34D',
        textHex: '#78350F',
        bold: true,
      }),
      styleRangeRequest({
        range: gridRange(sid, 6, 7, 0, 6),
        backgroundHex: '#FEE2E2',
        textHex: '#7F1D1D',
      }),
      styleRangeRequest({
        range: gridRange(sid, 6, 7, 0, 1),
        backgroundHex: '#FCA5A5',
        textHex: '#7F1D1D',
        bold: true,
      }),
      styleRangeRequest({
        range: gridRange(sid, 7, 8, 0, 6),
        backgroundHex: '#E0F2FE',
        textHex: '#0C4A6E',
      }),
      styleRangeRequest({
        range: gridRange(sid, 7, 8, 0, 1),
        backgroundHex: '#7DD3FC',
        textHex: '#0C4A6E',
        bold: true,
      }),
    );

    // Reglas condicionales en columna Tipo de Tabla 2 (B13:B22)
    const dashCatTypeRange = [gridRange(sid, 12, 22, 1, 2)];
    requests.push(
      textContainsRuleRequest({
        index: 0,
        ranges: dashCatTypeRange,
        text: 'EMERGENCIA',
        backgroundHex: '#FCA5A5',
        textHex: '#7F1D1D',
        bold: true,
      }),
      textContainsRuleRequest({
        index: 1,
        ranges: dashCatTypeRange,
        text: 'HORMIGA',
        backgroundHex: '#FCD34D',
        textHex: '#78350F',
        bold: true,
      }),
      textContainsRuleRequest({
        index: 2,
        ranges: dashCatTypeRange,
        text: 'VARIABLE',
        backgroundHex: '#7DD3FC',
        textHex: '#0C4A6E',
        bold: true,
      }),
    );

    // Formatos numéricos (Moneda COP, Conteos y Porcentajes)
    requests.push(
      styleRangeRequest({
        range: gridRange(sid, 5, 9, 1, 4),
        numberFormat: { type: 'CURRENCY', pattern: '$#,##0' },
      }),
      styleRangeRequest({
        range: gridRange(sid, 5, 9, 4, 5),
        numberFormat: { type: 'NUMBER', pattern: '#,##0' },
      }),
      styleRangeRequest({
        range: gridRange(sid, 5, 9, 5, 6),
        numberFormat: { type: 'PERCENT', pattern: '0.0%' },
      }),
      styleRangeRequest({
        range: gridRange(sid, 12, 23, 2, 5),
        numberFormat: { type: 'CURRENCY', pattern: '$#,##0' },
      }),
      styleRangeRequest({
        range: gridRange(sid, 12, 23, 5, 6),
        numberFormat: { type: 'PERCENT', pattern: '0.0%' },
      }),
      styleRangeRequest({
        range: gridRange(sid, 26, 38, 2, 3),
        numberFormat: { type: 'CURRENCY', pattern: '$#,##0' },
      }),
      styleRangeRequest({
        range: gridRange(sid, 26, 38, 3, 4),
        numberFormat: { type: 'NUMBER', pattern: '#,##0' },
      }),
      styleRangeRequest({
        range: gridRange(sid, 26, 38, 4, 5),
        numberFormat: { type: 'PERCENT', pattern: '0.0%' },
      }),
    );

    // Anchos cómodos para columnas A..F
    const colWidths = [235, 145, 145, 145, 125, 105];
    colWidths.forEach((px, colIdx) => {
      requests.push({
        updateDimensionProperties: {
          range: {
            sheetId: sid,
            dimension: 'COLUMNS',
            startIndex: colIdx,
            endIndex: colIdx + 1,
          },
          properties: { pixelSize: px },
          fields: 'pixelSize',
        },
      });
    });

    // Gráfico 1: Dona de Gastos por Tipo (Hormiga vs. Emergencia vs. Variable)
    requests.push({
      addChart: {
        chart: {
          spec: {
            title: 'Distribución por Tipo (Hormiga vs. Emergencia vs. Variable)',
            pieChart: {
              legendPosition: 'RIGHT_LEGEND',
              pieHole: 0.45,
              domain: {
                sourceRange: {
                  sources: [gridRange(sid, 5, 8, 0, 1)],
                },
              },
              series: {
                sourceRange: {
                  sources: [gridRange(sid, 5, 8, 3, 4)],
                },
              },
            },
          },
          position: {
            overlayPosition: {
              anchorCell: {
                sheetId: sid,
                rowIndex: 1,
                columnIndex: 7,
              },
              widthPixels: 560,
              heightPixels: 300,
            },
          },
        },
      },
    });

    // Gráfico 2: Barras Horizontales Apiladas por Categoría (Efectivo/Débito vs. Crédito)
    requests.push({
      addChart: {
        chart: {
          spec: {
            title: 'Totales por Categoría (Efectivo/Débito vs. Tarjeta Crédito)',
            basicChart: {
              chartType: 'BAR',
              legendPosition: 'BOTTOM_LEGEND',
              stackedType: 'STACKED',
              headerCount: 1,
              axis: [
                { position: 'BOTTOM_AXIS', title: 'Monto COP ($)' },
                { position: 'LEFT_AXIS', title: 'Categoría' },
              ],
              domains: [
                {
                  domain: {
                    sourceRange: {
                      sources: [gridRange(sid, 11, 22, 0, 1)],
                    },
                  },
                },
              ],
              series: [
                {
                  series: {
                    sourceRange: {
                      sources: [gridRange(sid, 11, 22, 2, 3)],
                    },
                  },
                  targetAxis: 'BOTTOM_AXIS',
                  colorStyle: { rgbColor: rgb('#0284C7') },
                },
                {
                  series: {
                    sourceRange: {
                      sources: [gridRange(sid, 11, 22, 3, 4)],
                    },
                  },
                  targetAxis: 'BOTTOM_AXIS',
                  colorStyle: { rgbColor: rgb('#9333EA') },
                },
              ],
            },
          },
          position: {
            overlayPosition: {
              anchorCell: {
                sheetId: sid,
                rowIndex: 17,
                columnIndex: 7,
              },
              widthPixels: 560,
              heightPixels: 350,
            },
          },
        },
      },
    });

    // Gráfico 3: Columnas por Medio de Pago
    requests.push({
      addChart: {
        chart: {
          spec: {
            title: 'Gasto Total por Medio de Pago',
            basicChart: {
              chartType: 'COLUMN',
              legendPosition: 'NO_LEGEND',
              headerCount: 1,
              axis: [
                { position: 'BOTTOM_AXIS', title: 'Medio de Pago' },
                { position: 'LEFT_AXIS', title: 'Total COP ($)' },
              ],
              domains: [
                {
                  domain: {
                    sourceRange: {
                      sources: [gridRange(sid, 25, 37, 0, 1)],
                    },
                  },
                },
              ],
              series: [
                {
                  series: {
                    sourceRange: {
                      sources: [gridRange(sid, 25, 37, 2, 3)],
                    },
                  },
                  targetAxis: 'LEFT_AXIS',
                  colorStyle: { rgbColor: rgb('#0D9488') },
                },
              ],
            },
          },
          position: {
            overlayPosition: {
              anchorCell: {
                sheetId: sid,
                rowIndex: 35,
                columnIndex: 7,
              },
              widthPixels: 560,
              heightPixels: 320,
            },
          },
        },
      },
    });
  }

  // 4. Formato moneda y cabeceras en Presupuesto 2026 y Presupuesto 2027
  for (const [idx, budgetSheet, numCols] of [
    [2, p2026, 5],
    [3, p2027, 13],
  ] as const) {
    if (!budgetSheet) continue;
    const sid = budgetSheet.sheetId;
    requests.push(
      {
        updateSheetProperties: {
          properties: {
            sheetId: sid,
            index: idx,
            gridProperties: { frozenRowCount: 3, frozenColumnCount: 1 },
            tabColorStyle: { rgbColor: rgb('#8B5CF6') },
          },
          fields:
            'index,gridProperties.frozenRowCount,gridProperties.frozenColumnCount,tabColorStyle',
        },
      },
      styleRangeRequest({
        range: gridRange(sid, 0, 1, 0, numCols),
        backgroundHex: '#0F172A',
        textHex: '#FFFFFF',
        bold: true,
        fontSize: 11,
      }),
      styleRangeRequest({
        range: gridRange(sid, 2, 3, 0, numCols),
        backgroundHex: '#334155',
        textHex: '#FFFFFF',
        bold: true,
      }),
      styleRangeRequest({
        range: gridRange(sid, 4, 65, 1, numCols),
        numberFormat: { type: 'CURRENCY', pattern: '$#,##0' },
      }),
      {
        autoResizeDimensions: {
          dimensions: {
            sheetId: sid,
            dimension: 'COLUMNS',
            startIndex: 0,
            endIndex: numCols,
          },
        },
      },
    );
  }

  return requests;
}

export async function applyVisualStylingAndCharts(
  gateway: GoogleSheetsGateway,
): Promise<void> {
  const sheets = gateway.getSheetsClient();
  const spreadsheetId = gateway.getSpreadsheetId();

  const metaRes = await sheets.spreadsheets.get({
    spreadsheetId,
    fields:
      'sheets(properties(sheetId,title),conditionalFormats,charts(chartId))',
  });

  const sheetsInfo: SheetVisualInfo[] =
    metaRes.data.sheets
      ?.map((s): SheetVisualInfo | null => {
        const sheetId = s.properties?.sheetId;
        const title = s.properties?.title;
        if (sheetId === undefined || sheetId === null || !title) return null;
        return {
          sheetId,
          title,
          conditionalFormatCount: s.conditionalFormats?.length ?? 0,
          chartIds:
            s.charts
              ?.map((c) => c.chartId)
              .filter((id): id is number => typeof id === 'number') ?? [],
        };
      })
      .filter((x): x is SheetVisualInfo => x !== null) ?? [];

  const requests = buildVisualBatchRequests(sheetsInfo);
  if (requests.length > 0) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests },
    });
  }
}
