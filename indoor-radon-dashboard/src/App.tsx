import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { CSVLink } from 'react-csv';
import {
  Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  Activity, AlertCircle, ArrowDownRight, ArrowUpRight, Building2, Check, ChevronDown,
  Download, House, MapPin, Moon, Printer, RefreshCw, ShieldCheck, Sun, Wind,
} from 'lucide-react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
// @ts-expect-error Vite raw CSV import
import housingCsv from '../../api-server/data/radon-housing.csv?raw';
// @ts-expect-error Vite raw CSV import
import publicBuildingsCsv from '../../api-server/data/radon-public-buildings.csv?raw';

const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

type CsvRow = Record<string, string>;

const seasonColumns = [
  { season: '여름', column: '여름철 실내 라돈 농도' },
  { season: '가을', column: '가을철 실내 라돈 농도' },
  { season: '겨울', column: '겨울철 실내 라돈 농도' },
  { season: '봄', column: '봄철 실내 라돈 농도' },
] as const;

function parseCsv(csvText: string): CsvRow[] {
  const text = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== '')) rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cells) => {
    const record: CsvRow = {};
    headers.forEach((header, idx) => {
      if (header) record[header] = cells[idx] ?? '';
    });
    return record;
  });
}

function numericValue(row: CsvRow, column: string): number | null {
  const value = Number.parseFloat((row[column] ?? '').trim());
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

function buildDashboardData() {
  const housingRows = parseCsv(housingCsv);
  const publicBuildingRows = parseCsv(publicBuildingsCsv);
  const completePublicRows = publicBuildingRows.filter((row) =>
    seasonColumns.every(({ column }) => numericValue(row, column) !== null),
  );
  const winterPublicRows = publicBuildingRows.filter(
    (row) => numericValue(row, '겨울철 실내 라돈 농도') !== null,
  );

  const seasonalSummary = seasonColumns.map(({ season, column }) => {
    const values = completePublicRows.map((row) => numericValue(row, column)!);
    return { season, ...summarize(values) };
  });

  const facilitySeasonalSummary = [...groupBy(completePublicRows, (row) =>
    (row['구분'] ?? '').trim(),
  )].flatMap(([facilityType, rows]) =>
    seasonColumns.map(({ season, column }) => ({
      facilityType,
      season,
      ...summarize(rows.map((row) => numericValue(row, column)!)),
    })),
  );

  const housingRowsWithConcentration = housingRows.filter(
    (row) => numericValue(row, '겨울철 실내라돈농도 (Bq/m³)') !== null,
  );
  const housingTypeSummary = [...groupBy(housingRowsWithConcentration, (row) =>
    (row['주택유형'] ?? '').trim(),
  )].map(([housingType, rows]) => ({
    housingType,
    ...summarize(
      rows.map((row) => numericValue(row, '겨울철 실내라돈농도 (Bq/m³)')!),
    ),
  }));

  const provinceRows = housingRowsWithConcentration.filter((row) =>
    (row['시/도'] ?? '').trim(),
  );
  const provinceSummary = [...groupBy(provinceRows, (row) =>
    (row['시/도'] ?? '').trim(),
  )].map(([region, rows]) => ({
    region,
    ...summarize(
      rows.map((row) => numericValue(row, '겨울철 실내라돈농도 (Bq/m³)')!),
    ),
  }));

  const districtRows = housingRowsWithConcentration.filter(
    (row) => (row['시/군/구'] ?? '').trim(),
  );
  const districtSummary = [...groupBy(
    districtRows,
    (row) => `${(row['시/도'] ?? '').trim()}||${(row['시/군/구'] ?? '').trim()}`,
  )].map(([key, rows]) => {
    const [province, district] = key.split('||');
    return {
      province: province ?? '',
      district: district ?? '',
      ...summarize(
        rows.map((row) => numericValue(row, '겨울철 실내라돈농도 (Bq/m³)')!),
      ),
    };
  });

  const publicProvinceRows = winterPublicRows.filter((row) =>
    (row['시도'] ?? '').trim(),
  );
  const publicBuildingWinterProvinceSummary = [...groupBy(
    publicProvinceRows,
    (row) => (row['시도'] ?? '').trim(),
  )].map(([region, rows]) => ({
    region,
    ...summarize(
      rows.map((row) => numericValue(row, '겨울철 실내 라돈 농도')!),
    ),
  }));

  const publicDistrictRows = winterPublicRows.filter(
    (row) => (row['시군구'] ?? '').trim(),
  );
  const publicBuildingWinterDistrictSummary = [...groupBy(
    publicDistrictRows,
    (row) => `${(row['시도'] ?? '').trim()}||${(row['시군구'] ?? '').trim()}`,
  )].map(([key, rows]) => {
    const [province, district] = key.split('||');
    return {
      province: province ?? '',
      district: district ?? '',
      ...summarize(
        rows.map((row) => numericValue(row, '겨울철 실내 라돈 농도')!),
      ),
    };
  });

  return {
    metadata: {
      housingRecords: housingRows.length,
      housingRecordsWithDistrict: districtRows.length,
      publicBuildingRecords: publicBuildingRows.length,
      publicBuildingCompleteSeasonRecords: completePublicRows.length,
      unit: 'Bq/m³',
      housingReferencePeriod: '2018',
      publicBuildingReferencePeriod: '2009',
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

const COLORS = { blue: '#3e63df', teal: '#54b9bd', ink: '#202d4a', coral: '#d98668', lilac: '#9582c7' };
const COLOR_LIST = [COLORS.blue, COLORS.teal, COLORS.ink, COLORS.coral, COLORS.lilac];
const REFRESH_OPTIONS = [
  { label: '5분마다', ms: 5 * 60 * 1000 },
  { label: '15분마다', ms: 15 * 60 * 1000 },
  { label: '1시간마다', ms: 60 * 60 * 1000 },
  { label: '24시간마다', ms: 24 * 60 * 60 * 1000 },
];
const EXPLANATION = '라돈 발생원의 약 90%에 해당하는 것은 바로 주택하부의 토양이며, 그 외 콘크리트, 석고보드, 석면 슬레이트 등의 건축자재 중에 존재하기도 한다. 라돈은 화강암에 가장 높게 존재하며 변성암, 옥천계 변성암, 퇴적암, 화산암, 지하수 순으로 존재한다. 라돈에 장기간 노출되면 폐암에 걸릴 수 있다. 라돈은 환기를 해야 라돈 농도를 낮출 수 있는데 겨울 철에는 추운 날씨로 인해서 환기를 덜 하기 때문에 환기를 자주 하는 여름 철보다 라돈 농도가 높아진다. 하지만 겨울철 라돈 수치가 높아지는 것이 모든 건물에는 적용되지 않는다';

function fmt(value?: number) {
  return typeof value === 'number' ? value.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) : '—';
}
function seasonName(value: string) {
  const names: Record<string, string> = { spring: '봄', summer: '여름', autumn: '가을', fall: '가을', winter: '겨울' };
  return names[value.toLowerCase()] ?? value;
}
function useDarkMode() {
  const [isDark, setIsDark] = useState(() => {
    try { return localStorage.getItem('radon-dashboard-theme') === 'dark'; } catch { return false; }
  });
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try { localStorage.setItem('radon-dashboard-theme', isDark ? 'dark' : 'light'); } catch { /* storage is optional */ }
  }, [isDark]);
  return [isDark, setIsDark] as const;
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; color: string }>; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-[13px] text-slate-800 shadow-lg">
      <p className="mb-1.5 font-semibold">{label}</p>
      {payload.map((item, index) => (
        <div key={`${item.name}-${index}`} className="flex min-w-[150px] items-center gap-2 py-0.5">
          <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: item.color }} />
          <span className="text-slate-500">{item.name}</span>
          <strong className="ml-auto pl-3 tabular-nums">{fmt(item.value)}</strong>
        </div>
      ))}
      <p className="mt-1 border-t border-slate-100 pt-1 text-[11px] text-slate-400">Bq/m³</p>
    </div>
  );
}

function CsvAction({ data, filename, isDark, testId }: { data: object[]; filename: string; isDark: boolean; testId: string }) {
  if (!data.length) return null;
  return (
    <CSVLink
      data={data as never[]}
      filename={filename}
      className="print:hidden inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-slate-100 dark:hover:bg-white/10"
      style={{ color: isDark ? '#cbd5e1' : '#64748b' }}
      aria-label={`${filename.replace('.csv', '')} CSV 내려받기`}
      data-testid={testId}
    >
      <Download size={15} />
    </CSVLink>
  );
}

function SectionCard({ id, eyebrow, title, subtitle, data, filename, isDark, children }: {
  id: string; eyebrow: string; title: string; subtitle: string; data: object[]; filename: string;
  isDark: boolean; children: ReactNode;
}) {
  return (
    <section id={id} className="radon-card min-w-0 overflow-hidden" data-testid={`section-${id}`}>
      <div className="flex items-start justify-between gap-4 px-5 pb-1 pt-5 sm:px-6">
        <div className="min-w-0">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-[.16em] text-primary">{eyebrow}</p>
          <h2 className="dashboard-title text-[18px] font-bold tracking-tight">{title}</h2>
          <p className="mt-1 text-[12px] leading-5 text-muted-foreground">{subtitle}</p>
        </div>
        <CsvAction data={data} filename={filename} isDark={isDark} testId={`button-export-${id}`} />
      </div>
      {children}
    </section>
  );
}

function Metric({ label, value, unit, icon, tone, note, testId }: {
  label: string; value: string; unit: string; icon: ReactNode; tone: string; note: string; testId: string;
}) {
  return (
    <article className="radon-card relative min-w-0 overflow-hidden p-5 sm:p-6" data-testid={testId}>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-[12px] font-medium text-muted-foreground">{label}</p>
          <div className="mt-3 flex items-baseline gap-2">
            <strong className="dashboard-title text-[30px] font-bold leading-none tracking-[-.05em] text-primary tabular-nums">{value}</strong>
            <span className="text-[12px] text-muted-foreground">{unit}</span>
          </div>
        </div>
        <span className="flex h-10 w-10 items-center justify-center rounded-[12px]" style={{ background: `${tone}18`, color: tone }}>{icon}</span>
      </div>
      <p className="mt-4 border-t border-border pt-3 text-[11px] leading-4 text-muted-foreground" data-testid={`${testId}-note`}>{note}</p>
    </article>
  );
}

function Dashboard() {
  const [isDark, setIsDark] = useDarkMode();
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [intervalMs, setIntervalMs] = useState(5 * 60 * 1000);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [selectedProvince, setSelectedProvince] = useState('');
  const [winterSelectedProvince, setWinterSelectedProvince] = useState('');
  const [isSpinning, setIsSpinning] = useState(false);
  const [dataUpdatedAt, setDataUpdatedAt] = useState(() => Date.now());
  const dropdownRef = useRef<HTMLDivElement>(null);

  const data = useMemo(() => buildDashboardData(), []);
  const loading = false;

  const refresh = () => {
    setIsSpinning(true);
    setDataUpdatedAt(Date.now());
    window.setTimeout(() => setIsSpinning(false), 600);
  };

  useEffect(() => {
    if (!autoRefresh) return undefined;
    const timer = window.setInterval(() => setDataUpdatedAt(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [autoRefresh, intervalMs]);

  useEffect(() => {
    function outside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) setDropdownOpen(false);
    }
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, []);

  const seasonal = useMemo(() => (data.seasonalSummary ?? []).map((row) => ({ ...row, seasonLabel: seasonName(row.season) })), [data.seasonalSummary]);
  const provinces = useMemo(() => [...(data.provinceSummary ?? [])].sort((a, b) => b.mean - a.mean), [data.provinceSummary]);
  const districts = useMemo(() => (data.districtSummary ?? []).filter((row) => !selectedProvince || row.province === selectedProvince).sort((a, b) => b.mean - a.mean), [data.districtSummary, selectedProvince]);
  const winterProvinces = useMemo(() => [...(data.publicBuildingWinterProvinceSummary ?? [])].sort((a, b) => b.mean - a.mean), [data.publicBuildingWinterProvinceSummary]);
  const winterPublicCount = winterProvinces.reduce((sum, row) => sum + row.count, 0);
  const winterProvinceName = winterSelectedProvince || winterProvinces[0]?.region || '';
  const winterDistricts = useMemo(
    () => (data.publicBuildingWinterDistrictSummary ?? [])
      .filter((row) => row.province === winterProvinceName)
      .sort((a, b) => b.mean - a.mean),
    [data.publicBuildingWinterDistrictSummary, winterProvinceName],
  );
  const housing = data.housingTypeSummary ?? [];
  const facilitySeasonal = useMemo(() => {
    const seasons = Array.from(new Set((data.facilitySeasonalSummary ?? []).map((item) => item.season)));
    const facilities = Array.from(new Set((data.facilitySeasonalSummary ?? []).map((item) => item.facilityType)));
    return seasons.map((season) => {
      const row: Record<string, string | number> = { seasonLabel: seasonName(season) };
      facilities.forEach((facility) => {
        const value = data.facilitySeasonalSummary.find((item) => item.season === season && item.facilityType === facility);
        row[facility] = value?.mean ?? 0;
      });
      return row;
    });
  }, [data.facilitySeasonalSummary]);
  const facilityCompleteSampleCounts = useMemo(() => {
    const byFacility = new Map<string, Map<string, number>>();
    (data.facilitySeasonalSummary ?? []).forEach((item) => {
      const seasons = byFacility.get(item.facilityType) ?? new Map<string, number>();
      seasons.set(seasonName(item.season), item.count);
      byFacility.set(item.facilityType, seasons);
    });
    return Array.from(byFacility, ([facilityType, countsBySeason]) => {
      const completeSeasons = ['봄', '여름', '가을', '겨울'].map((season) => countsBySeason.get(season));
      const hasAllFourSeasons = completeSeasons.every((count) => typeof count === 'number');
      return {
        facilityType,
        count: hasAllFourSeasons
          ? Math.min(...completeSeasons.filter((count): count is number => typeof count === 'number'))
          : null,
      };
    });
  }, [data.facilitySeasonalSummary]);
  const topProvince = provinces[0];
  const lowProvince = provinces[provinces.length - 1];
  const lastRefreshed = dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : null;
  const gridColor = isDark ? 'rgba(255,255,255,.09)' : '#e8ebf0';
  const tickColor = isDark ? '#aab2c0' : '#7f8999';
  const textFill = isDark ? '#d5dbe5' : '#354154';

  return (
    <div className="dashboard-shell flex min-h-[100dvh] bg-background text-foreground">
      <aside className="dashboard-sidebar sticky top-0 hidden h-[100dvh] w-[218px] shrink-0 flex-col bg-sidebar px-4 py-5 text-sidebar-foreground lg:flex">
        <div className="mb-10 flex items-center gap-3 px-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-white"><Activity size={19} /></span>
          <div><p className="text-[14px] font-bold tracking-tight text-white">숨, 데이터</p><p className="mt-0.5 text-[10px] tracking-wide text-slate-400">RADON OBSERVATORY</p></div>
        </div>
        <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[.16em] text-slate-500">대시보드</p>
        <nav className="space-y-1" aria-label="대시보드 섹션">
          {[
            { href: '#overview', label: '한눈에 보기', icon: Activity },
            { href: '#seasonal', label: '계절별 측정', icon: Wind },
            { href: '#regions', label: '지역별 비교', icon: MapPin },
            { href: '#winter-public-buildings', label: '공공건물 겨울 지역 비교', icon: Building2 },
            { href: '#housing', label: '주택 유형', icon: House },
            { href: '#method', label: '자료 안내', icon: ShieldCheck },
          ].map(({ href, label, icon: Icon }, index) => (
            <a key={href} href={href} className={`nav-link flex items-center gap-3 rounded-lg px-3 py-2.5 text-[12px] ${index === 0 ? 'bg-sidebar-accent text-white' : 'text-slate-400 hover:bg-sidebar-accent hover:text-white'}`} data-testid={`link-nav-${href.slice(1)}`}>
              <Icon size={16} strokeWidth={1.8} /><span>{label}</span>{index === 0 && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#63c5c5]" />}
            </a>
          ))}
        </nav>
        <div className="mt-auto rounded-xl border border-white/10 bg-white/[.035] p-3.5">
          <p className="flex items-center gap-2 text-[11px] font-semibold text-slate-200"><span className="h-1.5 w-1.5 rounded-full bg-[#61b8ac]" /> 자료 기준</p>
          <p className="mt-2 text-[11px] leading-5 text-slate-400">공공건물 2009<br />주택 2018</p>
        </div>
        <p className="px-2 pt-4 text-[10px] text-slate-500">대한민국 실내 라돈 자료</p>
      </aside>

      <main className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex min-h-[62px] items-center justify-between border-b border-border/80 bg-card/95 px-4 backdrop-blur-md sm:px-7 lg:px-9 print:hidden">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-[11px] text-muted-foreground">분석</span><span className="text-muted-foreground/60">/</span><strong className="truncate text-[11px] font-semibold">전국 실내 라돈 현황</strong>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <span className="hidden text-[11px] text-muted-foreground sm:inline">측정 단위</span>
            <span className="rounded-md border border-border bg-background px-2.5 py-1 text-[11px] font-semibold">Bq/m³</span>
            <span className="mx-0.5 h-5 w-px bg-border" />
            <div className="relative" ref={dropdownRef}>
              <div className="flex h-8 items-center overflow-hidden rounded-lg border border-border bg-background text-[11px]">
                <button onClick={refresh} disabled={loading} className="flex h-full items-center gap-1.5 px-2.5 transition-colors hover:bg-muted disabled:opacity-50" data-testid="button-refresh">
                  <RefreshCw size={14} className={isSpinning ? 'animate-spin' : ''} /><span className="hidden sm:inline">새로고침</span>
                </button>
                <span className="h-4 w-px bg-border" />
                <button onClick={() => setDropdownOpen((open) => !open)} aria-expanded={dropdownOpen} aria-label="자동 새로고침 설정" className="flex h-full items-center px-2 transition-colors hover:bg-muted" data-testid="button-refresh-options">
                  <ChevronDown size={14} />
                </button>
              </div>
              {dropdownOpen && (
                <div className="absolute right-0 top-10 z-40 w-[218px] rounded-xl border border-border bg-card p-3 shadow-xl" data-testid="menu-refresh-options">
                  <div className="mb-2 flex items-center justify-between border-b border-border pb-3">
                    <div><p className="text-[12px] font-semibold">자동 새로고침</p><p className="mt-0.5 text-[10px] text-muted-foreground">최소 간격 5분</p></div>
                    <button type="button" role="switch" aria-checked={autoRefresh} onClick={() => setAutoRefresh((enabled) => !enabled)} className={`relative h-5 w-9 rounded-full transition-colors ${autoRefresh ? 'bg-primary' : 'bg-muted-foreground/30'}`} data-testid="toggle-auto-refresh">
                      <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${autoRefresh ? 'translate-x-4' : 'translate-x-0.5'}`} />
                    </button>
                  </div>
                  {REFRESH_OPTIONS.map((option) => (
                    <button key={option.ms} disabled={!autoRefresh} onClick={() => setIntervalMs(option.ms)} className="flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-[11px] text-muted-foreground transition-colors hover:bg-muted disabled:opacity-45" data-testid={`button-interval-${option.ms}`}>
                      {option.label}{intervalMs === option.ms && <Check size={13} className="text-primary" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button onClick={() => window.print()} disabled={loading} aria-label="PDF로 인쇄" className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-muted disabled:opacity-50" data-testid="button-print">
              <Printer size={15} />
            </button>
            <button onClick={() => setIsDark((dark) => !dark)} aria-label={isDark ? '라이트 모드로 전환' : '다크 모드로 전환'} className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:bg-muted" data-testid="button-theme-toggle">
              {isDark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-[1440px] px-4 pb-12 pt-7 sm:px-7 sm:pt-8 lg:px-9">
          <div id="overview" className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.18em] text-primary"><span className="h-px w-5 bg-primary" /> 실내 환경 데이터 리포트</p>
              <h1 className="dashboard-title text-[29px] font-bold leading-tight tracking-[-.05em] sm:text-[36px]" data-testid="text-dashboard-title">우리 공간의 라돈,<br className="sm:hidden" /> 숫자로 살펴보기</h1>
              <p className="mt-2 max-w-[650px] text-[12px] leading-5 text-muted-foreground sm:text-[13px]">계절·지역·주택 유형별 과거 측정 자료를 한눈에 비교합니다. 서로 다른 조사 연도를 구분해 읽어주세요.</p>
              <div className="mt-3 flex flex-wrap gap-2" data-testid="data-reference-periods">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-[#e7ebff] px-2 py-1 text-[10px] font-semibold text-[#3e55ac] dark:bg-[#303d66] dark:text-[#c9d3ff]"><Building2 size={12} /> 공공건물 · {data.metadata.publicBuildingReferencePeriod ?? '2009'}</span>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-[#e1f2f0] px-2 py-1 text-[10px] font-semibold text-[#276f70] dark:bg-[#214647] dark:text-[#a7e1df]"><House size={12} /> 주택 · {data.metadata.housingReferencePeriod ?? '2018'}</span>
              </div>
              {lastRefreshed && <p className="mt-3 text-[10px] text-muted-foreground" data-testid="text-last-refreshed">마지막 확인 {lastRefreshed}{autoRefresh ? ` · ${REFRESH_OPTIONS.find((item) => item.ms === intervalMs)?.label} 자동 갱신` : ''}</p>}
            </div>
            <div className="hidden shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-[10px] text-muted-foreground sm:flex">
              <span className="h-2 w-2 rounded-full bg-[#54b9bd]" /> 기록된 측정 요약 <span className="text-border">|</span> 단위 <strong className="text-foreground">Bq/m³</strong>
            </div>
          </div>

          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="공공건물 조사 표본" value={fmt(data.metadata.publicBuildingRecords)} unit="건" icon={<Building2 size={18} />} tone={COLORS.blue} note={`완전한 4계절 표본 ${fmt(data.metadata.publicBuildingCompleteSeasonRecords)}건`} testId="metric-public-building-samples" />
            <Metric label="주택 조사 표본" value={fmt(data.metadata.housingRecords)} unit="건" icon={<House size={18} />} tone={COLORS.teal} note={`시군구 정보 포함 ${fmt(data.metadata.housingRecordsWithDistrict)}건`} testId="metric-housing-samples" />
            <Metric label="계절별 최고 평균" value={fmt(seasonal.reduce((best, row) => row.mean > best.mean ? row : best, seasonal[0] ?? { mean: 0 }).mean)} unit="Bq/m³" icon={<ArrowUpRight size={18} />} tone={COLORS.coral} note={seasonal.length ? `${seasonName(seasonal.reduce((best, row) => row.mean > best.mean ? row : best, seasonal[0]).season)} 평균 · 완전한 계절 자료 기준` : '계절별 자료 없음'} testId="metric-peak-season" />
            <Metric label="지역별 평균 범위" value={`${fmt(lowProvince?.mean)}–${fmt(topProvince?.mean)}`} unit="Bq/m³" icon={<MapPin size={18} />} tone={COLORS.ink} note={topProvince && lowProvince ? `최고 ${topProvince.region} · 최저 ${lowProvince.region}` : '지역별 자료 없음'} testId="metric-region-range" />
          </div>

          <div className="mb-5 grid grid-cols-1 gap-4 xl:grid-cols-[1.28fr_.92fr]">
            <SectionCard id="seasonal" eyebrow="PUBLIC BUILDINGS · 2009" title="계절에 따른 측정 차이" subtitle="완전한 4계절 자료가 있는 건물만 비교합니다 · Bq/m³" data={seasonal} filename="seasonal-public-building-radon.csv" isDark={isDark}>
              <div className="chart-scroll px-2 pb-1 pt-3 sm:px-4">
                {seasonal.length ? (
                  <div className="min-w-[470px]">
                    <ResponsiveContainer width="100%" height={250} debounce={0}>
                      <ComposedChart data={seasonal} margin={{ top: 8, right: 18, bottom: 0, left: -6 }}>
                        <CartesianGrid stroke={gridColor} strokeDasharray="3 5" vertical={false} />
                        <XAxis dataKey="seasonLabel" tick={{ fontSize: 12, fill: tickColor }} tickLine={false} axisLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: tickColor }} tickLine={false} axisLine={false} />
                        <Tooltip content={<ChartTooltip />} isAnimationActive={false} cursor={{ fill: 'rgba(65,90,150,.06)', stroke: 'none' }} />
                        <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                        <Bar dataKey="mean" name="평균" fill={COLORS.blue} fillOpacity={0.85} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                        <Line dataKey="median" name="중앙값" stroke={COLORS.teal} strokeWidth={2.5} dot={{ r: 3, fill: COLORS.teal, strokeWidth: 0 }} isAnimationActive={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                ) : <NoChartData />}
              </div>
              <div className="mx-5 mb-5 flex flex-col gap-2 rounded-lg bg-[#f1f4fb] px-3.5 py-3 dark:bg-white/[.045] sm:mx-6 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] leading-5 text-muted-foreground" data-testid="note-incomplete-seasons"><strong className="text-foreground">1,100건 중 127건</strong>은 적어도 한 계절 측정이 빠져 있어 이 계절 비교에서 제외했습니다.</p>
                <span className="shrink-0 rounded-md bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300">{fmt(data.metadata.publicBuildingCompleteSeasonRecords)}개 완전 표본</span>
              </div>
            </SectionCard>

            <SectionCard id="facility-seasonal" eyebrow="FACILITY DETAIL" title="시설 유형별 계절 평균" subtitle="시설 유형에 따른 계절별 공공건물 평균 · Bq/m³" data={data.facilitySeasonalSummary ?? []} filename="facility-seasonal-radon.csv" isDark={isDark}>
              <div className="chart-scroll px-2 pb-5 pt-4 sm:px-4">
                {facilitySeasonal.length ? (
                  <div className="min-w-[430px]">
                    <ResponsiveContainer width="100%" height={250} debounce={0}>
                      <LineChart data={facilitySeasonal} margin={{ top: 10, right: 20, bottom: 0, left: -8 }}>
                        <CartesianGrid stroke={gridColor} strokeDasharray="3 5" vertical={false} />
                        <XAxis dataKey="seasonLabel" tick={{ fontSize: 11, fill: tickColor }} tickLine={false} axisLine={false} />
                        <YAxis tick={{ fontSize: 10, fill: tickColor }} tickLine={false} axisLine={false} />
                        <Tooltip content={<ChartTooltip />} isAnimationActive={false} cursor={{ stroke: tickColor, strokeDasharray: '3 3' }} />
                        <Legend wrapperStyle={{ fontSize: 10, paddingTop: 8 }} />
                        {Array.from(new Set((data.facilitySeasonalSummary ?? []).map((item) => item.facilityType))).map((facility, index) => (
                          <Line key={facility} dataKey={facility} name={facility} stroke={COLOR_LIST[index % COLOR_LIST.length]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : <NoChartData />}
                <p className="px-3 pt-2 text-[10px] text-muted-foreground">요약값은 완전한 4계절 측정 기록을 기준으로 합니다.</p>
                <div className="mx-3 mt-3 rounded-lg border border-border bg-muted/35 p-3 sm:mx-4" data-testid="facility-seasonal-source">
                  <p className="break-all text-[10px] font-medium leading-5 text-muted-foreground">
                    원자료: <span className="text-foreground">기후에너지환경부_국립환경과학원_전국실내라돈정보_공공건물_20091231_1795492756680.csv</span>
                  </p>
                  <p className="mt-1 text-[10px] leading-4 text-muted-foreground">누락되었거나 네 계절이 모두 완전하지 않은 측정은 제외했습니다. 아래 표본 수는 계절별 count 중 네 계절 모두에 공통으로 확인되는 수(최솟값)입니다.</p>
                  <div className="mt-2 grid gap-1.5">
                    {facilityCompleteSampleCounts.map(({ facilityType, count }, index) => (
                      <div key={facilityType} className="flex items-center justify-between gap-3 rounded-md bg-background/75 px-2.5 py-2 text-[10px]" data-testid={`row-facility-complete-sample-${index}`}>
                        <span className="font-medium text-foreground">{facilityType}</span>
                        <span className="shrink-0 tabular-nums text-muted-foreground">4계절 완전 표본 <strong className="ml-1 text-foreground">{count === null ? '—' : fmt(count)}건</strong></span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </SectionCard>
          </div>

          <div className="mb-5 grid grid-cols-1 gap-4 xl:grid-cols-[1.3fr_.9fr]">
            <SectionCard id="regions" eyebrow="HOUSING · 2018" title="지역별 주택 라돈 평균" subtitle="시도별 평균을 높은 순으로 비교합니다 · Bq/m³" data={provinces} filename="province-housing-radon.csv" isDark={isDark}>
              <div className="px-4 pb-5 pt-4 sm:px-5">
                {provinces.length ? (
                  <>
                    <div className="mb-4 flex flex-wrap gap-2">
                      <span className="rounded-md bg-[#f9ebe5] px-2.5 py-1.5 text-[10px] font-semibold text-[#9e573e] dark:bg-[#523a32] dark:text-[#ffd0bd]" data-testid="badge-highest-province"><ArrowUpRight className="mr-1 inline" size={12} />높은 평균 · {topProvince?.region} {fmt(topProvince?.mean)}</span>
                      <span className="rounded-md bg-[#e4f1ed] px-2.5 py-1.5 text-[10px] font-semibold text-[#327768] dark:bg-[#284740] dark:text-[#b3e5d8]" data-testid="badge-lowest-province"><ArrowDownRight className="mr-1 inline" size={12} />낮은 평균 · {lowProvince?.region} {fmt(lowProvince?.mean)}</span>
                    </div>
                    <div className="chart-scroll">
                      <div className="min-w-[570px]">
                        <ResponsiveContainer width="100%" height={310} debounce={0}>
                          <BarChart data={provinces} layout="vertical" margin={{ top: 2, right: 38, bottom: 2, left: 16 }} barSize={13}>
                            <CartesianGrid stroke={gridColor} strokeDasharray="3 5" horizontal={false} />
                            <XAxis type="number" tick={{ fontSize: 10, fill: tickColor }} tickLine={false} axisLine={false} />
                            <YAxis type="category" dataKey="region" width={80} tick={{ fontSize: 11, fill: textFill }} tickLine={false} axisLine={false} />
                            <Tooltip content={<ChartTooltip />} isAnimationActive={false} cursor={false} />
                            <Bar dataKey="mean" name="평균" fill={COLORS.blue} fillOpacity={0.82} activeBar={{ fillOpacity: 1 }} radius={[0, 4, 4, 0]} isAnimationActive={false}>
                              {provinces.map((province, index) => <Cell key={province.region} fill={index === 0 ? COLORS.coral : index === provinces.length - 1 ? COLORS.teal : COLORS.blue} />)}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                    <div className="mt-2 overflow-x-auto rounded-lg border border-border">
                      <table className="data-table w-full text-[11px]" data-testid="table-province-ranking">
                        <thead><tr><th>순위 · 시도</th><th>평균</th><th>중앙값</th><th>표본</th></tr></thead>
                        <tbody>{provinces.map((row, index) => (
                          <tr key={row.region} data-testid={`row-province-${index}`}>
                            <td><button onClick={() => setSelectedProvince(row.region)} className={`font-semibold underline-offset-2 hover:underline ${selectedProvince === row.region ? 'text-primary' : ''}`} data-testid={`button-select-province-${index}`}>{String(index + 1).padStart(2, '0')} {row.region}</button></td>
                            <td className="tabular-nums">{fmt(row.mean)}</td><td className="tabular-nums">{fmt(row.median)}</td><td className="tabular-nums">{fmt(row.count)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  </>
                ) : <NoChartData />}
              </div>
            </SectionCard>

            <SectionCard id="districts" eyebrow="DISTRICT DETAIL" title="시군구별 측정 요약" subtitle={selectedProvince ? `${selectedProvince} · 평균이 높은 순` : '시도별 표본을 선택해 시군구를 확인하세요'} data={districts} filename="district-housing-radon.csv" isDark={isDark}>
              <div className="px-4 pb-5 pt-4 sm:px-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <label htmlFor="province-select" className="text-[11px] font-medium text-muted-foreground">시도 선택</label>
                  <select id="province-select" value={selectedProvince} onChange={(event) => setSelectedProvince(event.target.value)} className="max-w-[190px] rounded-lg border border-border bg-background px-3 py-2 text-[11px] text-foreground outline-none focus:ring-2 focus:ring-primary/30" data-testid="select-district-province">
                    <option value="">전체 시도</option>
                    {provinces.map((province) => <option key={province.region} value={province.region}>{province.region}</option>)}
                  </select>
                </div>
                {districts.length ? (
                  <div className="max-h-[390px] overflow-auto rounded-lg border border-border">
                    <table className="data-table w-full text-[11px]" data-testid="table-district-summary">
                      <thead className="sticky top-0 bg-card"><tr><th>시도 · 시군구</th><th>평균</th><th>중앙값</th><th>표본</th></tr></thead>
                      <tbody>{districts.map((row, index) => (
                        <tr key={`${row.province}-${row.district}`} data-testid={`row-district-${index}`}>
                          <td><span className="font-medium">{row.province}</span><span className="mx-1.5 text-muted-foreground/50">/</span>{row.district}</td><td className="tabular-nums">{fmt(row.mean)}</td><td className="tabular-nums">{fmt(row.median)}</td><td className="tabular-nums">{fmt(row.count)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                ) : <div className="flex min-h-[250px] flex-col items-center justify-center rounded-lg bg-muted/60 px-5 text-center" data-testid="state-district-empty">
                  <MapPin size={20} className="mb-2 text-muted-foreground" /><p className="text-[12px] font-semibold">{selectedProvince ? '선택한 지역의 시군구 요약이 없습니다' : '시도를 선택해 세부 지역을 살펴보세요'}</p><p className="mt-1 text-[10px] text-muted-foreground">지역 이름을 선택하거나 위 목록에서 시도를 골라주세요.</p>
                </div>}
              </div>
            </SectionCard>
          </div>

          <div id="winter-public-buildings" className="mb-5 scroll-mt-20" data-testid="section-winter-public-buildings">
            <div className="mb-3 flex flex-col gap-2 border-l-2 border-[#54b9bd] pl-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[.16em] text-primary">PUBLIC BUILDINGS · WINTER · 2009</p>
                <h2 className="dashboard-title mt-1 text-[20px] font-bold tracking-tight">공공건물 겨울철 지역 비교</h2>
                <p className="mt-1 text-[11px] leading-5 text-muted-foreground">2018년 주택 지역 비교와 별도의 2009년 공공건물 겨울 자료입니다. 겨울 유효 측정 {fmt(winterPublicCount)}건 · 시도·시군구 집계 · Bq/m³</p>
              </div>
              <span className="w-fit rounded-md bg-[#e7ebff] px-2.5 py-1.5 text-[10px] font-semibold text-[#3e55ac] dark:bg-[#303d66] dark:text-[#c9d3ff]" data-testid="badge-winter-source-period">자료 기준 · 공공건물 2009년</span>
            </div>
            <div className="grid grid-cols-1 gap-4">
              <SectionCard id="winter-province-summary" eyebrow="PUBLIC BUILDINGS · 2009" title="시도별 겨울 평균·중앙값" subtitle="전국 시도의 겨울철 평균, 중앙값과 표본 수 · Bq/m³" data={winterProvinces} filename="winter-public-building-province-chart.csv" isDark={isDark}>
                <div className="px-4 pb-5 pt-3 sm:px-5">
                  {winterProvinces.length ? (
                    <>
                      <div className="chart-scroll" data-testid="chart-winter-province-comparison">
                        <div className="min-w-[560px]">
                          <ResponsiveContainer width="100%" height={Math.max(260, winterProvinces.length * 34)} debounce={0}>
                            <BarChart data={winterProvinces} layout="vertical" margin={{ top: 4, right: 34, bottom: 4, left: 18 }} barSize={12}>
                              <CartesianGrid stroke={gridColor} strokeDasharray="3 5" horizontal={false} />
                              <XAxis type="number" tick={{ fontSize: 10, fill: tickColor }} tickLine={false} axisLine={false} />
                              <YAxis type="category" dataKey="region" width={82} tick={{ fontSize: 11, fill: textFill }} tickLine={false} axisLine={false} />
                              <Tooltip content={<ChartTooltip />} isAnimationActive={false} cursor={false} />
                              <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                              <Bar dataKey="mean" name="평균" fill={COLORS.blue} fillOpacity={0.84} radius={[0, 4, 4, 0]} isAnimationActive={false} />
                              <Bar dataKey="median" name="중앙값" fill={COLORS.teal} fillOpacity={0.9} radius={[0, 4, 4, 0]} isAnimationActive={false} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                      <div className="mt-3 overflow-x-auto rounded-lg border border-border">
                        <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
                          <p className="text-[11px] font-semibold" data-testid="text-winter-province-table-count">시도 {winterProvinces.length}곳 · 전체 요약</p>
                          <CsvAction data={winterProvinces} filename="winter-public-building-province-table.csv" isDark={isDark} testId="button-export-winter-province-table" />
                        </div>
                        <table className="data-table w-full text-[11px]" data-testid="table-winter-province-summary">
                          <thead><tr><th>시도</th><th>평균 (Bq/m³)</th><th>중앙값 (Bq/m³)</th><th>표본 수</th></tr></thead>
                          <tbody>{winterProvinces.map((row, index) => (
                            <tr key={row.region} data-testid={`row-winter-province-${index}`}>
                              <td className="font-semibold">{row.region}</td><td className="tabular-nums">{fmt(row.mean)}</td><td className="tabular-nums">{fmt(row.median)}</td><td className="tabular-nums">{fmt(row.count)}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    </>
                  ) : <NoChartData />}
                </div>
              </SectionCard>

              <SectionCard id="winter-district-summary" eyebrow="DISTRICT DETAIL · PUBLIC BUILDINGS · 2009" title="선택 시도의 시군구별 겨울 측정" subtitle={winterProvinceName ? `${winterProvinceName} · 겨울 평균이 높은 순 · 선택 시도의 시군구 전체` : '시도를 선택해 시군구별 겨울 측정값을 확인하세요'} data={winterDistricts} filename="winter-public-building-district-chart.csv" isDark={isDark}>
                <div className="px-4 pb-5 pt-3 sm:px-5">
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                    <div className="w-full max-w-[260px]">
                      <label htmlFor="winter-province-select" className="mb-1.5 block text-[11px] font-medium text-muted-foreground">공공건물 자료 시도 선택</label>
                      <Select value={winterProvinceName} onValueChange={setWinterSelectedProvince}>
                        <SelectTrigger id="winter-province-select" className="w-full bg-background text-[12px]" data-testid="select-winter-district-province">
                          <SelectValue placeholder="시도 선택" />
                        </SelectTrigger>
                        <SelectContent>
                          {winterProvinces.map((province, index) => (
                            <SelectItem key={province.region} value={province.region} data-testid={`option-winter-district-province-${index}`}>
                              {province.region}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <p className="text-[10px] text-muted-foreground" data-testid="text-winter-district-count">{winterDistricts.length ? `${winterDistricts.length}개 시군구 전체 표시 · 표본 수 포함` : '선택 지역의 시군구 자료 없음'}</p>
                  </div>
                  <p className="mb-3 rounded-lg border border-[#e8d8c9] bg-[#fbf5ef] px-3 py-2 text-[10px] leading-5 text-[#7f5a43] dark:border-[#554235] dark:bg-[#302820] dark:text-[#e8c8ae]" role="note" data-testid="text-winter-district-sample-note">전체 시군구별 겨울 표본은 1~16건(중앙값 5건)으로 적습니다. 지역 평균은 표본 수와 함께 참고해 주세요.</p>
                  {winterDistricts.length ? (
                    <>
                      <div className="chart-scroll" data-testid="chart-winter-district-comparison">
                        <div className="min-w-[560px]">
                          <ResponsiveContainer width="100%" height={Math.max(250, winterDistricts.length * 32)} debounce={0}>
                            <BarChart data={winterDistricts} layout="vertical" margin={{ top: 4, right: 34, bottom: 4, left: 18 }} barSize={11}>
                              <CartesianGrid stroke={gridColor} strokeDasharray="3 5" horizontal={false} />
                              <XAxis type="number" tick={{ fontSize: 10, fill: tickColor }} tickLine={false} axisLine={false} />
                              <YAxis type="category" dataKey="district" width={112} tick={{ fontSize: 10, fill: textFill }} tickLine={false} axisLine={false} />
                              <Tooltip content={<ChartTooltip />} isAnimationActive={false} cursor={false} />
                              <Bar dataKey="mean" name="평균" fill={COLORS.blue} fillOpacity={0.84} radius={[0, 4, 4, 0]} isAnimationActive={false} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                      <div className="mt-3 overflow-x-auto rounded-lg border border-border">
                        <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
                          <p className="text-[11px] font-semibold" data-testid="text-winter-district-table-count">{winterProvinceName} · 시군구 {winterDistricts.length}곳 전체</p>
                          <CsvAction data={winterDistricts} filename={`winter-public-building-${winterProvinceName}-district-table.csv`} isDark={isDark} testId="button-export-winter-district-table" />
                        </div>
                        <table className="data-table w-full text-[11px]" data-testid="table-winter-district-summary">
                          <thead><tr><th>시도 · 시군구</th><th>평균 (Bq/m³)</th><th>중앙값 (Bq/m³)</th><th>표본 수</th></tr></thead>
                          <tbody>{winterDistricts.map((row, index) => (
                            <tr key={`${row.province}-${row.district}`} data-testid={`row-winter-district-${index}`}>
                              <td><span className="font-semibold">{row.province}</span><span className="mx-1.5 text-muted-foreground/50">/</span>{row.district}</td><td className="tabular-nums">{fmt(row.mean)}</td><td className="tabular-nums">{fmt(row.median)}</td><td className="tabular-nums">{fmt(row.count)}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    </>
                  ) : <div className="flex min-h-[220px] flex-col items-center justify-center rounded-lg bg-muted/60 px-5 text-center" data-testid="state-winter-district-empty">
                    <MapPin size={20} className="mb-2 text-muted-foreground" /><p className="text-[12px] font-semibold">선택 지역의 시군구 요약이 없습니다</p><p className="mt-1 text-[10px] text-muted-foreground">선택한 시도에는 표시할 겨울 공공건물 자료가 없습니다.</p>
                  </div>}
                </div>
              </SectionCard>
            </div>
          </div>

          <div className="mb-5">
            <SectionCard id="housing" eyebrow="HOUSING TYPES · 2018" title="주택 유형별 라돈 농도" subtitle="단독주택과 연립·저층 공동주택의 평균, 중앙값, 표본 수를 비교합니다 · Bq/m³" data={housing} filename="housing-type-radon.csv" isDark={isDark}>
              <div className="px-4 pb-5 pt-4 sm:px-5">
                {housing.length ? (
                  <>
                    <div className="chart-scroll">
                      <div className="min-w-[450px]">
                        <ResponsiveContainer width="100%" height={230} debounce={0}>
                          <BarChart data={housing} margin={{ top: 8, right: 18, bottom: 6, left: -8 }} barGap={5}>
                            <CartesianGrid stroke={gridColor} strokeDasharray="3 5" vertical={false} />
                            <XAxis dataKey="housingType" tick={{ fontSize: 11, fill: textFill }} tickLine={false} axisLine={false} />
                            <YAxis tick={{ fontSize: 10, fill: tickColor }} tickLine={false} axisLine={false} />
                            <Tooltip content={<ChartTooltip />} isAnimationActive={false} cursor={{ fill: 'rgba(65,90,150,.06)', stroke: 'none' }} />
                            <Legend wrapperStyle={{ fontSize: 11 }} />
                            <Bar dataKey="mean" name="평균" fill={COLORS.blue} fillOpacity={0.85} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                            <Bar dataKey="median" name="중앙값" fill={COLORS.teal} fillOpacity={0.9} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                    <div className="mt-2 overflow-x-auto rounded-lg border border-border">
                      <table className="data-table w-full text-[12px]" data-testid="table-housing-types">
                        <thead><tr><th>주택 유형</th><th>평균 (Bq/m³)</th><th>중앙값 (Bq/m³)</th><th>표본 수</th></tr></thead>
                        <tbody>{housing.map((row, index) => (
                          <tr key={row.housingType} data-testid={`row-housing-type-${index}`}>
                            <td className="font-semibold">{row.housingType}</td><td className="tabular-nums">{fmt(row.mean)}</td><td className="tabular-nums">{fmt(row.median)}</td><td className="tabular-nums">{fmt(row.count)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  </>
                ) : <NoChartData />}
              </div>
            </SectionCard>
          </div>

          <section id="method" className="radon-card overflow-hidden" data-testid="section-method">
            <div className="grid grid-cols-1 lg:grid-cols-[.72fr_1.28fr]">
              <div className="bg-[#edf1f8] p-5 dark:bg-white/[.035] sm:p-6">
                <p className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.16em] text-primary"><ShieldCheck size={14} /> 해석 전 확인</p>
                <h2 className="dashboard-title text-[19px] font-bold">자료의 범위와 한계</h2>
                <div className="mt-4 space-y-3 text-[11px] leading-[1.75] text-muted-foreground">
                  <p><strong className="text-foreground">과거의 기술통계 표본</strong>입니다. 현재 시점의 전국 측정치나 모든 주택·건물을 대표하는 수치로 해석하지 마세요.</p>
                  <p><strong className="text-foreground">조사 연도가 다릅니다.</strong> 공공건물은 {data.metadata.publicBuildingReferencePeriod ?? '2009'}년, 주택은 {data.metadata.housingReferencePeriod ?? '2018'}년 자료이며 직접적인 동시점 비교가 아닙니다.</p>
                  <p>계절별 공공건물 비교는 네 계절이 모두 확인된 기록만 사용하며, 1,100건 중 127건은 적어도 한 계절이 누락됐습니다.</p>
                </div>
                <div className="mt-4 rounded-lg border border-[#dbe2ed] bg-white/70 p-3 text-[10px] leading-5 text-muted-foreground dark:border-white/10 dark:bg-white/[.035]" data-testid="note-data-quality">
                  측정 단위: <strong className="text-foreground">{data.metadata.unit ?? 'Bq/m³'}</strong> · 주택 조사 {fmt(data.metadata.housingRecords)}건 · 시군구 포함 {fmt(data.metadata.housingRecordsWithDistrict)}건
                </div>
              </div>
              <div className="p-5 sm:p-6">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">사용자 제공 설명 · 원자료로 검증되지 않음</p>
                <p className="border-l-2 border-[#54b9bd] pl-4 text-[12px] leading-[1.9] text-foreground/85" data-testid="text-provided-explanation">{EXPLANATION}</p>
                <p className="mt-4 flex items-start gap-2 text-[10px] leading-5 text-muted-foreground"><AlertCircle size={14} className="mt-0.5 shrink-0 text-[#c27a55]" />위 설명은 사용자가 제공한 일반 설명이며, 대시보드에 연결된 CSV 자료를 통해 사실 여부를 확인한 내용이 아닙니다.</p>
              </div>
            </div>
          </section>
          <footer className="flex flex-col gap-1.5 px-1 py-5 text-[10px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between" data-testid="footer-data-method">
            <span>실내 라돈 분석 대시보드 · 표본 기반 기술통계</span>
            <span>출처 기준: 공공건물 {data.metadata.publicBuildingReferencePeriod ?? '2009'} · 주택 {data.metadata.housingReferencePeriod ?? '2018'} · 단위 Bq/m³</span>
          </footer>
        </div>
      </main>
    </div>
  );
}

function NoChartData() {
  return <div className="flex min-h-[240px] flex-col items-center justify-center text-center text-muted-foreground" data-testid="state-chart-empty"><Activity size={20} className="mb-2 opacity-50" /><p className="text-[12px] font-medium">표시할 요약 자료가 없습니다</p></div>;
}

function Router() {
  return (
    <RoutedErrorBoundary>
      <Switch>
        <Route path="/" component={Dashboard} />
        <Route path="/dashboard" component={Dashboard} />
        <Route component={Dashboard} />
      </Switch>
    </RoutedErrorBoundary>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <TooltipProvider>
      <WouterRouter base={basePath}>
        <Router />
      </WouterRouter>
      <Toaster />
    </TooltipProvider>
  );
}

export default App;
