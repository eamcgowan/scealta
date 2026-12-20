'use strict';
// iCalendar (.ics) output so meetings show up in Google/Apple/Outlook calendars.

const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function fold(line) {
  // RFC 5545: lines longer than 75 octets are folded.
  const out = [];
  let s = line;
  while (Buffer.byteLength(s) > 75) {
    let cut = 75;
    while (Buffer.byteLength(s.slice(0, cut)) > 75) cut--;
    out.push(s.slice(0, cut));
    s = ' ' + s.slice(cut);
  }
  out.push(s);
  return out.join('\r\n');
}

function calendar(name, meetings, baseUrl) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Scealta//Book Club//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(name)}`];
  for (const m of meetings) {
    const end = new Date(new Date(m.starts_at).getTime() + (m.duration_min || 90) * 60e3).toISOString();
    const desc = [m.book_title ? `Reading: ${m.book_title}` : '', m.video_url ? `Join online: ${m.video_url}` : '', m.notes || '',
      baseUrl ? `${baseUrl}/#/club/${m.club_id}/meetings` : ''].filter(Boolean).join('\n\n');
    lines.push('BEGIN:VEVENT',
      `UID:scealta-meeting-${m.id}@${esc((baseUrl || 'scealta').replace(/^https?:\/\//, ''))}`,
      `DTSTAMP:${stamp(new Date().toISOString())}`,
      `DTSTART:${stamp(m.starts_at)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${esc(`${m.club_name ? m.club_name + ': ' : ''}${m.title}`)}`,
      `DESCRIPTION:${esc(desc)}`);
    if (m.location) lines.push(`LOCATION:${esc(m.location)}`);
    if (m.video_url) lines.push(`URL:${esc(m.video_url)}`);
    lines.push('BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', `DESCRIPTION:${esc(m.title)}`, 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

module.exports = { calendar };
