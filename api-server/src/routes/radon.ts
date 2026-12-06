import { readFile } from "node:fs/promises";
import { Router, type IRouter } from "express";
import Papa from "papaparse";
import { GetRadonDashboardResponse } from "@workspace/api-zod";
import { requireAuth } from "../middlewares/requireAuth";

const router: IRouter = Router();

router.use(requireAuth);

const housingFileUrl = new URL("../data/radon-housing.csv", import.meta.url);
const publicBuildingsFileUrl = new URL(
  "../data/radon-public-buildings.csv",
  import.meta.url,
);

const seasonColumns = [
  { season: "여름", column: "여름철 실내 라돈 농도" },
  { season: "가을", column: "가을철 실내 라돈 농도" },
  { season: "겨울", column: "겨울철 실내 라돈 농도" },
  { season: "봄", column: "봄철 실내 라돈 농도" },
] as const;

type CsvRow = Record<string, string>;

function parseCsv(csvText: string, label: string): CsvRow[] {
  const parsed = Papa.parse<CsvRow>(csvText, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.trim(),
  });

  if (parsed.errors.length > 0) {
    throw new Error(
      `${label} CSV parsing failed: ${parsed.errors[0]?.message ?? "unknown error"}`,
    );
  }

  return parsed.data;
}

function numericValue(row: CsvRow, column: string): number | null {
  const value = Number.parseFloat((row[column] ?? "").trim());
  return Number.isFinite(value) ? value : null;
}

function summarize(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0
      ? (sorted[middle - 1]! + sorted[middle]!) / 2
      : sorted[middle]!;

  return {
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    median,
    count: values.length,
  };
}

function groupBy<T>(items: T[], keyFor: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyFor(item);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return groups;
}

async function buildDashboardData() {
  const [housingCsv, publicBuildingsCsv] = await Promise.all([
    readFile(housingFileUrl, "utf8"),
    readFile(publicBuildingsFileUrl, "utf8"),
  ]);

  const housingRows = parseCsv(housingCsv, "Housing");
  const publicBuildingRows = parseCsv(publicBuildingsCsv, "Public buildings");
  const completePublicRows = publicBuildingRows.filter((row) =>
    seasonColumns.every(({ column }) => numericValue(row, column) !== null),
  );
  const winterPublicRows = publicBuildingRows.filter(
    (row) => numericValue(row, "겨울철 실내 라돈 농도") !== null,
  );

  const seasonalSummary = seasonColumns.map(({ season, column }) => {
    const values = completePublicRows.map((row) => numericValue(row, column)!);
    return { season, ...summarize(values) };
  });

  const facilitySeasonalSummary = [...groupBy(completePublicRows, (row) =>
    (row["구분"] ?? "").trim(),
  )].flatMap(([facilityType, rows]) =>
    seasonColumns.map(({ season, column }) => ({
      facilityType,
      season,
      ...summarize(rows.map((row) => numericValue(row, column)!)),
    })),
  );

  const housingRowsWithConcentration = housingRows.filter(
    (row) => numericValue(row, "겨울철 실내라돈농도 (Bq/m³)") !== null,
  );
  const housingTypeSummary = [...groupBy(housingRowsWithConcentration, (row) =>
    (row["주택유형"] ?? "").trim(),
  )].map(([housingType, rows]) => ({
    housingType,
    ...summarize(
      rows.map((row) => numericValue(row, "겨울철 실내라돈농도 (Bq/m³)")!),
    ),
  }));

  const provinceRows = housingRowsWithConcentration.filter((row) =>
    (row["시/도"] ?? "").trim(),
  );
  const provinceSummary = [...groupBy(provinceRows, (row) =>
    (row["시/도"] ?? "").trim(),
  )].map(([region, rows]) => ({
    region,
    ...summarize(
      rows.map((row) => numericValue(row, "겨울철 실내라돈농도 (Bq/m³)")!),
    ),
  }));

  const districtRows = housingRowsWithConcentration.filter(
    (row) => (row["시/군/구"] ?? "").trim(),
  );
  const districtSummary = [...groupBy(
    districtRows,
    (row) => `${(row["시/도"] ?? "").trim()}||${(row["시/군/구"] ?? "").trim()}`,
  )].map(([key, rows]) => {
    const [province, district] = key.split("||");
    return {
      province: province ?? "",
      district: district ?? "",
      ...summarize(
        rows.map((row) => numericValue(row, "겨울철 실내라돈농도 (Bq/m³)")!),
      ),
    };
  });

  const publicProvinceRows = winterPublicRows.filter((row) =>
    (row["시도"] ?? "").trim(),
  );
  const publicBuildingWinterProvinceSummary = [...groupBy(
    publicProvinceRows,
    (row) => (row["시도"] ?? "").trim(),
  )].map(([region, rows]) => ({
    region,
    ...summarize(
      rows.map((row) => numericValue(row, "겨울철 실내 라돈 농도")!),
    ),
  }));

  const publicDistrictRows = winterPublicRows.filter(
    (row) => (row["시군구"] ?? "").trim(),
  );
  const publicBuildingWinterDistrictSummary = [...groupBy(
    publicDistrictRows,
    (row) => `${(row["시도"] ?? "").trim()}||${(row["시군구"] ?? "").trim()}`,
  )].map(([key, rows]) => {
    const [province, district] = key.split("||");
    return {
      province: province ?? "",
      district: district ?? "",
      ...summarize(
        rows.map((row) => numericValue(row, "겨울철 실내 라돈 농도")!),
      ),
    };
  });

  return {
    metadata: {
      housingRecords: housingRows.length,
      housingRecordsWithDistrict: districtRows.length,
      publicBuildingRecords: publicBuildingRows.length,
      publicBuildingCompleteSeasonRecords: completePublicRows.length,
      unit: "Bq/m³",
      housingReferencePeriod: "2018",
      publicBuildingReferencePeriod: "2009",
    },
    seasonalSummary,
    facilitySeasonalSummary,
    housingTypeSummary,
    provinceSummary,
    districtSummary,
    publicBuildingWinterProvinceSummary,
    publicBuildingWinterDistrictSummary,
  };
}

let dashboardDataPromise: ReturnType<typeof buildDashboardData> | undefined;

router.get("/radon/dashboard", async (req, res): Promise<void> => {
  dashboardDataPromise ??= buildDashboardData();
  const response = await dashboardDataPromise;
  req.log.debug("Serving indoor radon dashboard summaries");
  res.json(GetRadonDashboardResponse.parse(response));
});

export default router;
