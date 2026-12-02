import type { PolicyWindow } from './types.js';

export interface WindowAssessment extends PolicyWindow {
  recorded_status: PolicyWindow['status'];
  assessed_at: string;
  assessment_basis: 'calendar_only' | 'recorded_only' | 'insufficient_precision';
  timezone: 'Asia/Shanghai';
  notice: string;
}

export const WINDOW_ASSESSMENT_NOTICE = '仅按已记录的申报窗口日期作日历推算，不代表实时核验或当前实际受理；申报窗口关闭不等于政策失效，政策适用性及实际核验时间须另行核实。';

const DAY_MS = 86_400_000;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;

type Boundary = { kind: 'day' | 'timestamp'; milliseconds: number };

function validDay(year: number, month: number, day: number): boolean {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const lengths = [31,leap ? 29 : 28,31,30,31,30,31,31,30,31,30,31];
  return day <= lengths[month - 1]!;
}

// setUTCFullYear avoids Date.UTC's special reinterpretation of years 00..99 as 1900..1999.
function utcMilliseconds(year: number, month: number, day: number, hour = 0, minute = 0, second = 0, millisecond = 0): number {
  const date = new Date(0);
  date.setUTCFullYear(year,month - 1,day);
  date.setUTCHours(hour,minute,second,millisecond);
  return date.getTime();
}

function parseBoundary(value: string | null): Boundary | null {
  // Bounded before the regex: old or malformed stored values must not make reads expensive.
  if (typeof value !== 'string' || value.length < 10 || value.length > 29) return null;
  const day = DAY.exec(value);
  if (day && day[0].length === value.length) {
    const year = Number(day[1]),month = Number(day[2]),date = Number(day[3]);
    if (!validDay(year,month,date)) return null;
    // Business calendar is fixed UTC+08:00, not historical Shanghai local mean time/DST.
    return { kind: 'day',milliseconds: utcMilliseconds(year,month,date) - SHANGHAI_OFFSET_MS };
  }
  const timestamp = TIMESTAMP.exec(value);
  if (!timestamp || timestamp[0].length !== value.length) return null;
  const year = Number(timestamp[1]),month = Number(timestamp[2]),date = Number(timestamp[3]);
  const hour = Number(timestamp[4]),minute = Number(timestamp[5]),second = Number(timestamp[6]);
  if (!validDay(year,month,date) || hour > 23 || minute > 59 || second > 59) return null;
  const zone = timestamp[8]!;
  if (zone === '-00:00') return null; // RFC 3339 unknown offset is not a known instant.
  const offsetHour = Number(timestamp[10] ?? 0),offsetMinute = Number(timestamp[11] ?? 0);
  if (offsetHour > 23 || offsetMinute > 59) return null;
  const offset = (offsetHour * 60 + offsetMinute) * 60_000 * (timestamp[9] === '-' ? -1 : 1);
  const fraction = Number((timestamp[7] ?? '').padEnd(3,'0'));
  return { kind: 'timestamp',milliseconds: utcMilliseconds(year,month,date,hour,minute,second,fraction) - offset };
}

function inclusiveEnd(boundary: Boundary): number {
  return boundary.milliseconds + (boundary.kind === 'day' ? DAY_MS - 1 : 0);
}

/**
 * Read-only projection of stored evidence, not a policy-validity or online-acceptance check.
 * SQL parity contract (first matching row wins):
 * - not_applicable / closed / unknown -> recorded status, recorded_only, regardless of dates.
 * - open / upcoming + valid same-kind ordered pair -> before start upcoming, through end open,
 *   after end closed; calendar_only. Day end includes 23:59:59.999 at fixed UTC+08:00.
 * - open / upcoming + start === null + valid end strictly before at -> closed, calendar_only.
 * - everything else -> unknown, insufficient_precision; never invent missing start/end.
 * Strict dates: YYYY-MM-DD, year 0001..9999 and real Gregorian day. Strict timestamps:
 * YYYY-MM-DDTHH:mm:ss[.1..3 digits](Z|+HH:mm|-HH:mm), real day, HH<=23, mm/ss<=59,
 * offset HH<=23/mm<=59, no -00:00; no whitespace, year/month-only or mixed day/timestamp pair.
 * Invalid or reversed stored dates are data uncertainty, not exceptions. Only invalid at throws.
 * Keep the stored window/publication JSON immutable and call this on the original stored window.
 */
export function deriveWindow(window: PolicyWindow, at = new Date()): WindowAssessment {
  let atMilliseconds: number;
  try { atMilliseconds = Date.prototype.getTime.call(at); }
  catch { throw new RangeError('Window assessment requires a valid Date'); }
  if (!Number.isFinite(atMilliseconds)) throw new RangeError('Window assessment requires a valid Date');
  const assessment: WindowAssessment = {
    ...window,
    recorded_status: window.status,
    status: window.status,
    assessed_at: new Date(atMilliseconds).toISOString(),
    assessment_basis: 'recorded_only',
    timezone: 'Asia/Shanghai',
    notice: WINDOW_ASSESSMENT_NOTICE,
  };
  if (window.status === 'not_applicable' || window.status === 'closed' || window.status === 'unknown') return assessment;

  assessment.status = 'unknown';
  assessment.assessment_basis = 'insufficient_precision';
  // Invalid legacy status is not permission to infer an open window either.
  if (window.status !== 'open' && window.status !== 'upcoming') return assessment;
  const start = parseBoundary(window.start),end = parseBoundary(window.end);
  if (window.start === null && end && atMilliseconds > inclusiveEnd(end)) {
    assessment.status = 'closed';
    assessment.assessment_basis = 'calendar_only';
  } else if (start && end && start.kind === end.kind && start.milliseconds <= end.milliseconds) {
    assessment.status = atMilliseconds < start.milliseconds ? 'upcoming' : atMilliseconds > inclusiveEnd(end) ? 'closed' : 'open';
    assessment.assessment_basis = 'calendar_only';
  }
  return assessment;
}
