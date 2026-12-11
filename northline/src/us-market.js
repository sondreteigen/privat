(() => {
  'use strict';

  // NYSE's planned core equities calendar and the 2025 national day of mourning.
  // https://www.nyse.com/trade/hours-calendars
  // https://ir.theice.com/press/news-details/2024/NYSE-Group-Announces-2025-2026-and-2027-Holiday-and-Early-Closings-Calendar/default.aspx
  // https://ir.theice.com/press/news-details/2024/The-New-York-Stock-Exchange-Will-Close-Markets-on-January-9-to-Honor-the-Passing-of-Former-President-Jimmy-Carter-on-National-Day-of-Mourning/default.aspx
  const holidays = {
    '2025': {
      '01-01': 'New Year’s Day', '01-09': 'the national day of mourning', '01-20': 'Martin Luther King Jr. Day',
      '02-17': 'Washington’s Birthday', '04-18': 'Good Friday', '05-26': 'Memorial Day',
      '06-19': 'Juneteenth', '07-04': 'Independence Day', '09-01': 'Labor Day',
      '11-27': 'Thanksgiving Day', '12-25': 'Christmas Day',
    },
    '2026': {
      '01-01': 'New Year’s Day', '01-19': 'Martin Luther King Jr. Day',
      '02-16': 'Washington’s Birthday', '04-03': 'Good Friday', '05-25': 'Memorial Day',
      '06-19': 'Juneteenth', '07-03': 'Independence Day observed', '09-07': 'Labor Day',
      '11-26': 'Thanksgiving Day', '12-25': 'Christmas Day',
    },
    '2027': {
      '01-01': 'New Year’s Day', '01-18': 'Martin Luther King Jr. Day',
      '02-15': 'Washington’s Birthday', '03-26': 'Good Friday', '05-31': 'Memorial Day',
      '06-18': 'Juneteenth observed', '07-05': 'Independence Day observed', '09-06': 'Labor Day',
      '11-25': 'Thanksgiving Day', '12-24': 'Christmas Day observed',
    },
    '2028': {
      '01-17': 'Martin Luther King Jr. Day', '02-21': 'Washington’s Birthday', '04-14': 'Good Friday',
      '05-29': 'Memorial Day', '06-19': 'Juneteenth', '07-04': 'Independence Day',
      '09-04': 'Labor Day', '11-23': 'Thanksgiving Day', '12-25': 'Christmas Day',
    },
  };
  const earlyCloses = new Set([
    '2025-07-03', '2025-11-28', '2025-12-24',
    '2026-11-27', '2026-12-24',
    '2027-11-26',
    '2028-07-03', '2028-11-24',
  ]);
  const easternClock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const usualHours = 'Regular schedule · Weekdays 9:30 a.m.–4:00 p.m. ET';

  function status(input = new Date()) {
    const date = new Date(input);
    if (!Number.isFinite(date.getTime())) {
      return { label: usualHours, shortLabel: 'Schedule only', phase: 'schedule', includesCalendar: false };
    }
    const { year, month, day, weekday, hour, minute } = Object.fromEntries(
      easternClock.formatToParts(date).map(({type, value}) => [type, value])
    );
    const calendar = holidays[year];
    if (!calendar) {
      return { label: usualHours, shortLabel: 'Schedule only', phase: 'schedule', includesCalendar: false };
    }
    const holiday = calendar[`${month}-${day}`];
    if (holiday || weekday === 'Sat' || weekday === 'Sun') {
      return {
        label: holiday ? `NYSE schedule · Closed for ${holiday}` : 'NYSE schedule · Weekend closure',
        shortLabel: 'Closed', phase: 'closed', includesCalendar: true,
      };
    }
    const earlyClose = earlyCloses.has(`${year}-${month}-${day}`);
    const close = earlyClose ? '1:00 p.m. ET' : '4:00 p.m. ET';
    const time = Number(hour) * 60 + Number(minute);
    if (time < 9 * 60 + 30) {
      return {
        label: `NYSE schedule · Regular session 9:30 a.m.–${close}`,
        shortLabel: 'Before open', phase: 'closed', includesCalendar: true,
      };
    }
    const isOpen = time < (earlyClose ? 13 : 16) * 60;
    return {
      label: `NYSE schedule · ${earlyClose ? 'Early close' : 'Regular close'} at ${close}`,
      shortLabel: isOpen ? 'Regular session' : 'Closed', phase: isOpen ? 'open' : 'closed', includesCalendar: true,
    };
  }

  window.NorthlineUSMarket = { status };
})();
