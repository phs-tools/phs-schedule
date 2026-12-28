import { DateTime, Interval } from "luxon";
import {
  DailySchedule,
  getScheduleForDay,
  VisiblePeriod,
  SCHOOL_YEAR_END,
  SCHOOL_YEAR_START,
} from "@/lib/schedule";
import { NextResponse } from "next/server";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  // Parse date range parameters - default to school year if not provided
  let startDate = SCHOOL_YEAR_START.toISODate()!;
  let endDate = SCHOOL_YEAR_END.toISODate()!;

  const startParam = searchParams.get("start_date");
  const endParam = searchParams.get("end_date");

  // Only update if parameter is non-null and non-empty
  if (startParam != null && startParam.trim() !== "") {
    startDate = startParam!;
  }

  if (endParam != null && endParam.trim() !== "") {
    endDate = endParam!;
  }

  // Validate dates are in correct format (YYYY-MM-DD)
  let startDateTime: DateTime | null = null;
  try {
    startDateTime = DateTime.fromISO(startDate);
  } catch (e) {
    return NextResponse.json({ error: "Invalid date format. Use YYYY-MM-DD" }, { status: 400 });
  }

  let endDateTime: DateTime | null = null;
  try {
    endDateTime = DateTime.fromISO(endDate);
  } catch (e) {
    return NextResponse.json({ error: "Invalid date format. Use YYYY-MM-DD" }, { status: 400 });
  }

  if (!startDateTime || !endDateTime) {
    return NextResponse.json(
      { error: "Invalid date format. Use YYYY-MM-DD" },
      { status: 400 },
    );
  }

  // Ensure start_date <= end_date (startDate and endDate are never null here)
  if (startDate > endDate) {
    return NextResponse.json(
      { error: "start_date must be before or equal to end_date" },
      { status: 400 },
    );
  }

  // Clamp dates to school year boundaries using static methods
  const clampedStart = DateTime.min(startDateTime, SCHOOL_YEAR_START);
  const clampedEnd = DateTime.max(endDateTime, SCHOOL_YEAR_END);
  const finalStartDate = clampedStart.toISODate()!;
  const finalEndDate = clampedEnd.toISODate()!;

  // Create array of DailySchedule with filtered periods
  const daysForRange: Array<{ periods: VisiblePeriod[] }> = [];
  
  let currentDay: DateTime = DateTime.fromISO(finalStartDate)!;
  const endDateTimeObj: DateTime = DateTime.fromISO(finalEndDate)!;
  
  while (currentDay <= endDateTimeObj) {
    const dailySchedule = await getScheduleForDay(currentDay);
    
    // Filter to only include visible periods using type assertion after filter
    const isPassingType = (p: { type: string }): p is VisiblePeriod => 
      p.type !== "passing";
    
    const visiblePeriods: VisiblePeriod[] = dailySchedule.periods.filter(isPassingType);
    
    daysForRange.push({
      ...dailySchedule,
      periods: visiblePeriods,
    });
    
    currentDay = currentDay.plus({ days: 1 });
  }

  // Convert to portable format for JSON serialization
  interface PeriodOutput {
    id: string;
    type: "instructional" | "break" | "homeroom";
    name: string;
    subheading?: string;
    interval: { start: string; end: string };
  }

  interface DateEntry {
    date: string;
    periods: PeriodOutput[];
  }

  type ScheduleData = Record<string, DateEntry[]>;

  const scheduleData: ScheduleData = {};

  for (const day of daysForRange) {
    // Get date key from first period's interval or fall back to finalStartDate
    let dateKey: string = finalStartDate;
    
    if (day.periods.length > 0 && day.periods[0].interval.start != null) {
      const intervalDate = day.periods[0].interval.start.toFormat("yyyy-LL-dd");
      // Only use this if it's within our date range
      let parsedDate: DateTime | null = null;
      try {
        parsedDate = DateTime.fromISO(intervalDate);
      } catch (e) {
        // ignore invalid dates
      }
      if (parsedDate && parsedDate >= startDateTime && parsedDate <= endDateTime) {
        dateKey = intervalDate;
      }
    }
    
    scheduleData[dateKey] = [{
      date: dateKey,
      periods: day.periods.map((period) => ({
        id: period.id!,
        type: period.type,
        name: period.name!,
        subheading: period.subheading ?? "",
        interval: {
          start: period.interval.start?.toISO() ?? "",
          end: period.interval.end?.toISO() ?? "",
        },
      })),
    }];
  }

  return new NextResponse(JSON.stringify(scheduleData, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
